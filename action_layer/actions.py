"""
Action engine with graduated autonomy.

Tier 1 — auto-execute:  fully reversible, zero blast radius (flagging, tagging, reporting)
Tier 2 — propose+approve: reversible but has blast radius — agent proposes, human approves
Tier 3 — never automate: irreversible or high blast radius — agent recommends only

All actions are logged to an immutable audit trail.
"""

import click
from typing import Optional
from rich.console import Console
from rich.panel import Panel
from rich.table import Table
from rich import box
from detectors.base import Finding
from .audit_log import AuditLog

console = Console()
_audit = AuditLog()


# ---------------------------------------------------------------------------
# Simulated org state (in-memory mock for the demo)
# ---------------------------------------------------------------------------

_FLAG_STORE: dict[str, dict] = {}      # finding_id → flag record
_DISABLED_STORE: dict[str, dict] = {}  # resource_id → disable record


def _flag_resource(finding: Finding) -> dict:
    """Tier 1: tag a finding as flagged — zero blast radius."""
    record = {
        "finding_id": finding.id,
        "title": finding.title,
        "category": finding.category,
        "severity": finding.severity,
        "flagged": True,
        "flag_note": "Agent-flagged for admin review",
    }
    _FLAG_STORE[finding.id] = record
    return record


def _disable_permission_set(finding: Finding, ps_name: str) -> dict:
    """Tier 2: disable a stale permission set — reversible but has blast radius."""
    record = {
        "action": "disable_permission_set",
        "permission_set": ps_name,
        "finding_id": finding.id,
        "reversible": True,
        "reverse_action": f"Re-enable permission set '{ps_name}' via Setup > Permission Sets",
    }
    _DISABLED_STORE[ps_name] = record
    return record


# ---------------------------------------------------------------------------
# Tier dispatch
# ---------------------------------------------------------------------------

class ActionEngine:
    """
    Evaluate each finding and dispatch to the appropriate tier.
    Tier 1: execute automatically.
    Tier 2: prompt the human and execute only on approval.
    Tier 3: surface recommendation only — no automation.
    """

    def __init__(self, auto_approve: bool = False, audit: AuditLog = None):
        self.auto_approve = auto_approve  # bypass prompts in --ci mode
        self.audit = audit or _audit

    def process_findings(self, findings: list[Finding]) -> list[dict]:
        """Process all actionable findings. Returns list of action records."""
        results = []
        actionable = [f for f in findings if not f.dismissed and f.severity in ("warning", "critical")]

        if not actionable:
            console.print("[dim]No actionable findings to process.[/dim]")
            return results

        console.print(f"\n[bold cyan]ACTION ENGINE[/bold cyan] — processing {len(actionable)} actionable finding(s)\n")

        for finding in actionable:
            result = self._dispatch(finding)
            if result:
                results.append(result)

        return results

    def _dispatch(self, finding: Finding) -> Optional[dict]:
        tier = finding.actionable_tier

        if tier == 1:
            return self._execute_tier1(finding)
        elif tier == 2:
            return self._execute_tier2(finding)
        elif tier == 3:
            self._recommend_tier3(finding)
            return None
        return None

    # ------------------------------------------------------------------
    # Tier 1 — auto-execute
    # ------------------------------------------------------------------

    def _execute_tier1(self, finding: Finding) -> Optional[dict]:
        self.audit.record(
            action_type="auto_flag",
            finding_id=finding.id,
            finding_title=finding.title,
            tier=1,
            status="attempted",
            actor="agent",
        )

        record = _flag_resource(finding)

        self.audit.record(
            action_type="auto_flag",
            finding_id=finding.id,
            finding_title=finding.title,
            tier=1,
            status="executed",
            actor="agent",
            metadata={"flag_record": record},
        )

        console.print(
            f"[green]✓ TIER 1 AUTO-EXECUTED[/green]  [dim]{finding.severity.upper()}[/dim]  {finding.title}"
        )
        return {"tier": 1, "status": "executed", "finding_id": finding.id, "action": "flagged"}

    # ------------------------------------------------------------------
    # Tier 2 — propose + human approval
    # ------------------------------------------------------------------

    def _execute_tier2(self, finding: Finding) -> Optional[dict]:
        ps_name = finding.evidence.get("permission_set") if finding.category in ("security", "unused_resources") else None

        self.audit.record(
            action_type="propose_action",
            finding_id=finding.id,
            finding_title=finding.title,
            tier=2,
            status="attempted",
            actor="agent",
            metadata={"proposed_action": finding.suggested_action},
        )

        console.print()
        console.print(Panel(
            f"[bold yellow]TIER 2 — AGENT PROPOSAL (requires approval)[/bold yellow]\n\n"
            f"[bold]Finding:[/bold]  {finding.title}\n"
            f"[bold]Severity:[/bold] {finding.severity.upper()}\n"
            f"[bold]Category:[/bold] {finding.category}\n\n"
            f"[bold]Evidence:[/bold]\n" +
            "\n".join(f"  • {k}: {v}" for k, v in finding.evidence.items()) +
            f"\n\n[bold]Proposed Action:[/bold] {finding.suggested_action}\n"
            f"[bold]Reversible:[/bold] Yes — this action can be undone.",
            border_style="yellow",
            expand=False,
        ))

        if self.auto_approve:
            approved = True
            console.print("[dim]  --auto-approve: skipping prompt[/dim]")
        else:
            approved = click.confirm("  Approve this action?", default=False)

        if approved:
            action_data = {}
            if ps_name:
                action_data = _disable_permission_set(finding, ps_name)

            self.audit.record(
                action_type="proposed_action",
                finding_id=finding.id,
                finding_title=finding.title,
                tier=2,
                status="executed",
                actor="human",
                metadata={"action_data": action_data or {"note": "action acknowledged by admin"}},
            )
            console.print("[green]  ✓ Action approved and executed.[/green]")
            return {"tier": 2, "status": "executed", "finding_id": finding.id, "action": finding.suggested_action}
        else:
            self.audit.record(
                action_type="proposed_action",
                finding_id=finding.id,
                finding_title=finding.title,
                tier=2,
                status="rejected",
                actor="human",
                reason="Admin declined",
            )
            console.print("[red]  ✗ Action rejected by admin.[/red]")
            return {"tier": 2, "status": "rejected", "finding_id": finding.id}

    # ------------------------------------------------------------------
    # Tier 3 — recommend only, no automation
    # ------------------------------------------------------------------

    def _recommend_tier3(self, finding: Finding) -> None:
        self.audit.record(
            action_type="recommendation_only",
            finding_id=finding.id,
            finding_title=finding.title,
            tier=3,
            status="skipped",
            actor="agent",
            reason="Tier 3: irreversible or high blast radius — human must act",
            metadata={"suggestion": finding.suggested_action},
        )
        console.print(
            f"[blue]ℹ TIER 3 RECOMMENDATION ONLY[/blue]  {finding.title}\n"
            f"  [dim]{finding.suggested_action}[/dim]"
        )
