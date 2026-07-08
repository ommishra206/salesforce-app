#!/usr/bin/env python3
"""
Salesforce Customer Health Agent — headless entry point.

Usage:
  python agent.py --run-now                          # scan all mock orgs, push findings
  python agent.py --run-now --persona high_risk      # scan one persona
  python agent.py --run-now --no-action              # detect only, no action prompts
  python agent.py --run-now --auto-approve           # approve all tier-2 proposals (CI mode)
  python agent.py --run-now --slack-preview          # show Slack digest without posting
  python agent.py --serve                            # start the REST API server
  python agent.py --serve --port 8080
  python agent.py --compare-all                      # run all 3 personas, show comparison table
"""

import os
import re
import sys
import json
import threading
import click
from pathlib import Path
from rich.console import Console
from rich.table import Table
from rich.panel import Panel
from rich import box

from mock_org_generator import generate_org, PERSONAS
from scoring import run_all_detectors
from output.slack_formatter import format_slack_digest, post_to_slack, print_slack_preview
from output.email_formatter import format_email_digest, send_email, print_email_preview
from output.webhook_dispatcher import build_events, post_to_webhook, print_webhook_preview
from output.api_server import create_app, register_org_report
from action_layer.actions import ActionEngine
from action_layer.audit_log import AuditLog

console = Console()


# ---------------------------------------------------------------------------
# Core scan + report pipeline
# ---------------------------------------------------------------------------

def scan_org(persona: str, no_action: bool = False, auto_approve: bool = False,
             slack_preview: bool = True, channel_preview: bool = True) -> dict:
    org = generate_org(persona)
    org_id = org["org_id"]
    org_name = org["org_name"]

    console.print(f"\n[bold]Scanning org:[/bold] [cyan]{org_name}[/cyan]  ({persona} persona)")

    findings, score = run_all_detectors(org)

    # Print summary panel
    overall = score["overall_score"]
    grade = score["grade"]
    status = score["status"]
    status_color = {"HEALTHY": "green", "NEEDS_ATTENTION": "yellow", "AT_RISK": "red", "CRITICAL": "bright_red"}.get(status, "white")

    console.print(Panel(
        f"[bold]Health Score:[/bold] {overall}/100  (Grade [bold]{grade}[/bold])\n"
        f"[bold]Status:[/bold]  [{status_color}]{status}[/{status_color}]\n"
        f"[bold]Findings:[/bold] "
        f"[bright_red]{score['critical_count']} critical[/bright_red]  "
        f"[yellow]{score['warning_count']} warning[/yellow]  "
        f"[blue]{score['info_count']} info[/blue]  "
        f"(total: {score['total_findings']})\n\n"
        "[bold]Category Breakdown:[/bold]\n" +
        "\n".join(
            f"  {cat:20s} score={data['score']:5.1f}  "
            f"crit={data['critical_count']} warn={data['warning_count']} info={data['info_count']}"
            for cat, data in score["category_scores"].items()
        ),
        title=f"[bold]{org_name}[/bold]",
        border_style=status_color,
    ))

    # Print findings list
    if findings:
        t = Table(title="Findings", box=box.SIMPLE, show_lines=False)
        t.add_column("Sev", style="bold", width=8)
        t.add_column("Category", width=16)
        t.add_column("Title", width=50)
        t.add_column("Tier", justify="center", width=5)
        t.add_column("Confidence", justify="right", width=10)

        sev_style = {"critical": "bright_red", "warning": "yellow", "info": "blue"}
        for f in sorted(findings, key=lambda x: {"critical": 0, "warning": 1, "info": 2}.get(x.severity, 3)):
            t.add_row(
                f"[{sev_style.get(f.severity, 'white')}]{f.severity.upper()}[/]",
                f.category,
                f.title[:48],
                str(f.actionable_tier),
                f"{f.confidence:.0%}",
            )
        console.print(t)

    # Register with API store
    register_org_report(org_id, org, findings, score)

    # ---- Channel delivery: Slack + Email + Webhook (headless push) ----
    console.print("\n[bold]Delivery channels:[/bold]")

    # Slack
    slack_payload = format_slack_digest(org_name, score, findings)
    if slack_preview:
        print_slack_preview(slack_payload)
    if post_to_slack(slack_payload):
        console.print("[green]  ✓ Slack[/green]    digest posted to webhook.")
    else:
        console.print("[dim]  • Slack    SLACK_WEBHOOK_URL not set — preview only.[/dim]")

    # Email
    email_payload = format_email_digest(org_name, score, findings)
    if channel_preview:
        print_email_preview(email_payload)
    if send_email(email_payload):
        console.print("[green]  ✓ Email[/green]    digest sent via SMTP to $EMAIL_TO.")
    else:
        console.print("[dim]  • Email    SMTP_HOST/EMAIL_TO not set — preview only.[/dim]")

    # Webhook
    events = build_events(org_id, org_name, score, findings)
    if channel_preview:
        print_webhook_preview(events)
    if post_to_webhook(events):
        console.print(f"[green]  ✓ Webhook[/green]  {len(events)} event(s) POSTed to $WEBHOOK_URL.")
    else:
        console.print("[dim]  • Webhook  WEBHOOK_URL not set — preview only.[/dim]")

    # Action layer
    if not no_action:
        engine = ActionEngine(auto_approve=auto_approve)
        engine.process_findings(findings)
    else:
        console.print("[dim]  Action layer skipped (--no-action)[/dim]")

    return {"org_id": org_id, "org_name": org_name, "score": score, "finding_count": len(findings)}


# ---------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------

@click.group(invoke_without_command=True)
@click.pass_context
def cli(ctx):
    if ctx.invoked_subcommand is None:
        click.echo(ctx.get_help())


@cli.command("run")
@click.option("--persona", type=click.Choice(list(PERSONAS.keys()) + ["all"]), default="high_risk", show_default=True,
              help="Which org persona to scan")
@click.option("--no-action", is_flag=True, help="Skip the action layer (detect + report only)")
@click.option("--auto-approve", is_flag=True, help="Auto-approve all tier-2 proposals (CI mode)")
@click.option("--slack-preview", is_flag=True, default=True, help="Print Slack message preview to terminal")
@click.option("--serve-after", is_flag=True, help="Start API server after scan")
@click.option("--port", default=5001, show_default=True, help="API server port")
def run_cmd(persona, no_action, auto_approve, slack_preview, serve_after, port):
    """Scan org(s) and push findings. Core headless workflow."""
    console.print("\n[bold magenta]Salesforce Customer Health Agent[/bold magenta] — headless scan\n")

    personas_to_run = list(PERSONAS.keys()) if persona == "all" else [persona]

    results = []
    for p in personas_to_run:
        result = scan_org(p, no_action=no_action, auto_approve=auto_approve, slack_preview=slack_preview)
        results.append(result)

    if len(results) > 1:
        _print_comparison(results)

    if serve_after:
        _start_server(port)


@cli.command("serve")
@click.option("--port", default=5001, show_default=True)
def serve_cmd(port):
    """Start the REST API server (run after a scan to have data)."""
    console.print(f"\n[bold]Starting API server on http://localhost:{port}[/bold]")
    console.print("  Tip: run a scan first to populate the data store.\n")
    _start_server(port)


@cli.command("compare")
def compare_cmd():
    """Scan all three personas and display a comparison table."""
    console.print("\n[bold magenta]Scanning all org personas for comparison...[/bold magenta]\n")
    results = [scan_org(p, no_action=True, slack_preview=False, channel_preview=False) for p in PERSONAS.keys()]
    _print_comparison(results)


# ---------------------------------------------------------------------------
# Support for `python agent.py --run-now` (legacy flat flags)
# ---------------------------------------------------------------------------

def _legacy_cli():
    """Backwards-compatible flat-flag invocation."""
    import argparse
    p = argparse.ArgumentParser(add_help=False)
    p.add_argument("--run-now", action="store_true")
    p.add_argument("--serve", action="store_true")
    p.add_argument("--compare-all", action="store_true")
    p.add_argument("--persona", default="high_risk")
    p.add_argument("--no-action", action="store_true")
    p.add_argument("--auto-approve", action="store_true")
    p.add_argument("--slack-preview", action="store_true", default=True)
    p.add_argument("--port", type=int, default=5001)
    args, _ = p.parse_known_args()

    if args.compare_all:
        console.print("\n[bold magenta]Scanning all org personas...[/bold magenta]\n")
        results = [scan_org(pers, no_action=True, slack_preview=False, channel_preview=False) for pers in PERSONAS.keys()]
        _print_comparison(results)
    elif args.run_now:
        console.print("\n[bold magenta]Salesforce Customer Health Agent[/bold magenta] — headless scan\n")
        personas = list(PERSONAS.keys()) if args.persona == "all" else [args.persona]
        results = [
            scan_org(p, no_action=args.no_action, auto_approve=args.auto_approve, slack_preview=args.slack_preview)
            for p in personas
        ]
        if len(results) > 1:
            _print_comparison(results)
    elif args.serve:
        _start_server(args.port)
    else:
        console.print("[dim]No flag given. Try --run-now, --serve, or --compare-all. Use --help for full docs.[/dim]")


def _print_comparison(results: list[dict]) -> None:
    t = Table(title="Org Health Comparison", box=box.ROUNDED)
    t.add_column("Org", style="bold")
    t.add_column("Score", justify="right")
    t.add_column("Grade", justify="center")
    t.add_column("Status")
    t.add_column("Critical", justify="right", style="bright_red")
    t.add_column("Warning", justify="right", style="yellow")
    t.add_column("Findings", justify="right")

    for r in results:
        s = r["score"]
        status_color = {"HEALTHY": "green", "NEEDS_ATTENTION": "yellow", "AT_RISK": "red", "CRITICAL": "bright_red"}.get(s["status"], "white")
        t.add_row(
            r["org_name"],
            str(s["overall_score"]),
            s["grade"],
            f"[{status_color}]{s['status']}[/]",
            str(s["critical_count"]),
            str(s["warning_count"]),
            str(s["total_findings"]),
        )
    console.print(t)


def _load_demo_env() -> list[str]:
    """Auto-load demo.env (export KEY="VALUE" lines) into os.environ if present.

    Lets the UI's live-send buttons work against a server started without
    remembering to `source demo.env` first. Never overrides a var already
    set in the real shell environment.
    """
    env_path = Path(__file__).parent / "demo.env"
    if not env_path.exists():
        return []
    loaded = []
    pattern = re.compile(r'^export\s+([A-Z_][A-Z0-9_]*)=["\']?([^"\'\n]*)["\']?\s*$')
    for line in env_path.read_text().splitlines():
        match = pattern.match(line.strip())
        if match:
            key, value = match.groups()
            if key not in os.environ and value and "your-" not in value and "XXX" not in value:
                os.environ[key] = value
                loaded.append(key)
    return loaded


def _start_server(port: int) -> None:
    loaded = _load_demo_env()
    if loaded:
        console.print(f"[dim]  Loaded from demo.env: {', '.join(loaded)}[/dim]")
    app = create_app()
    console.print(f"  API server running at [link]http://localhost:{port}[/link]")
    console.print("  Endpoints: GET /health-report/:orgId  GET /findings/:orgId  GET /metrics  GET /audit-log")
    console.print("  Live send: POST /live/slack  POST /live/email  POST /live/webhook\n")
    app.run(host="0.0.0.0", port=port, debug=False)


# ---------------------------------------------------------------------------
# Entry point
# ---------------------------------------------------------------------------

if __name__ == "__main__":
    # Detect legacy flat-flag style vs Click subcommand style
    legacy_flags = {"--run-now", "--serve", "--compare-all"}
    if any(arg in legacy_flags for arg in sys.argv[1:]):
        _legacy_cli()
    else:
        cli()
