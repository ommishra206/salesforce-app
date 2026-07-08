"""
Slack webhook formatter for health findings.

Produces a severity-grouped digest message. In production this would be
scheduled (e.g., daily 8am or on-finding for criticals). For the demo,
triggered via `agent.py --run-now`.

Real deployment: uncomment the cron comment below and set SLACK_WEBHOOK_URL.
# cron: 0 8 * * *   /usr/local/bin/python agent.py --run-now --no-action
"""

import json
import os
import requests
from detectors.base import Finding

SEVERITY_EMOJI = {"critical": ":red_circle:", "warning": ":large_yellow_circle:", "info": ":large_blue_circle:"}
SEVERITY_ORDER = {"critical": 0, "warning": 1, "info": 2}


def format_slack_digest(org_name: str, score_report: dict, findings: list[Finding]) -> dict:
    """Build the Slack Block Kit payload for a full digest."""
    overall = score_report["overall_score"]
    grade = score_report["grade"]
    status = score_report["status"]
    total = score_report["total_findings"]

    status_emoji = ":white_check_mark:" if overall >= 85 else ":warning:" if overall >= 65 else ":rotating_light:"

    header_text = f"{status_emoji} *Salesforce Health Report — {org_name}*"
    score_text = (
        f"Overall Score: *{overall}/100* (Grade {grade}) · Status: *{status}*\n"
        f"Findings: {score_report['critical_count']} critical · {score_report['warning_count']} warning · {score_report['info_count']} info"
    )

    blocks = [
        {"type": "header", "text": {"type": "plain_text", "text": f"Salesforce Health Report — {org_name}"}},
        {"type": "section", "text": {"type": "mrkdwn", "text": score_text}},
        {"type": "divider"},
    ]

    # Group by severity
    grouped: dict[str, list[Finding]] = {"critical": [], "warning": [], "info": []}
    for f in findings:
        if not f.dismissed:
            grouped[f.severity].append(f)

    for severity in ("critical", "warning", "info"):
        group = grouped[severity]
        if not group:
            continue

        emoji = SEVERITY_EMOJI[severity]
        blocks.append({
            "type": "section",
            "text": {"type": "mrkdwn", "text": f"{emoji} *{severity.upper()} — {len(group)} finding(s)*"},
        })

        for f in group[:5]:  # cap at 5 per severity to avoid huge messages
            action_hint = {1: "🤖 Auto-flagged", 2: "👤 Approval required", 3: "👁 Recommendation only"}.get(f.actionable_tier, "")
            blocks.append({
                "type": "section",
                "text": {
                    "type": "mrkdwn",
                    "text": (
                        f"*{f.title}*\n"
                        f"_{f.description[:200]}{'...' if len(f.description) > 200 else ''}_\n"
                        f"→ _{f.suggested_action[:150]}_\n"
                        f"`{action_hint}` · `{f.category}` · confidence {f.confidence:.0%}"
                    ),
                },
            })

        if len(group) > 5:
            blocks.append({
                "type": "context",
                "elements": [{"type": "mrkdwn", "text": f"_+ {len(group) - 5} more {severity} finding(s) — see /health-report API_"}],
            })

    blocks.append({"type": "divider"})
    blocks.append({
        "type": "context",
        "elements": [
            {"type": "mrkdwn", "text": "Salesforce Health Agent · headless · autonomous · GET /health-report/:orgId for full JSON"},
        ],
    })

    return {"blocks": blocks}


def format_slack_critical_alert(finding: Finding, org_name: str) -> dict:
    """Immediate alert for a single critical finding (real-time push)."""
    return {
        "blocks": [
            {
                "type": "header",
                "text": {"type": "plain_text", "text": f":rotating_light: Critical Finding — {org_name}"},
            },
            {
                "type": "section",
                "text": {
                    "type": "mrkdwn",
                    "text": (
                        f"*{finding.title}*\n\n"
                        f"{finding.description}\n\n"
                        f"*Suggested Action:* {finding.suggested_action}\n"
                        f"*Confidence:* {finding.confidence:.0%} · *Action Tier:* {finding.actionable_tier}"
                    ),
                },
            },
        ]
    }


def post_to_slack(payload: dict, webhook_url: str = None) -> bool:
    """POST the formatted payload to a Slack webhook URL. Returns True on success."""
    url = webhook_url or os.environ.get("SLACK_WEBHOOK_URL", "")
    if not url:
        return False  # No webhook configured — caller handles print fallback
    try:
        resp = requests.post(url, json=payload, timeout=10)
        return resp.status_code == 200
    except Exception:
        return False


def print_slack_preview(payload: dict) -> None:
    """Print a human-readable preview of what would be sent to Slack."""
    print("\n" + "═" * 70)
    print("  SLACK DIGEST PREVIEW (would post to #salesforce-health channel)")
    print("═" * 70)
    for block in payload.get("blocks", []):
        btype = block.get("type")
        if btype == "header":
            print(f"\n  ▶ {block['text']['text']}")
        elif btype == "section":
            text = block.get("text", {}).get("text", "")
            for line in text.split("\n"):
                print(f"  {line}")
        elif btype == "divider":
            print("  " + "─" * 60)
        elif btype == "context":
            for el in block.get("elements", []):
                print(f"  [dim] {el.get('text', '')}")
    print("═" * 70 + "\n")
