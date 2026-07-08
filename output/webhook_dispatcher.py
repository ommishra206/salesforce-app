"""
Outbound webhook dispatcher for health findings.

This is the integration surface for a customer's SIEM / ITSM / security
dashboard. Each scan emits structured JSON events that downstream systems
ingest (create a Jira ticket, raise a PagerDuty incident, index in Splunk).

Two delivery paths:
  1. Env-driven (demo-friendly): set WEBHOOK_URL to a real endpoint
     (e.g. https://webhook.site/<uuid> or a RequestBin) and every scan POSTs
     its events there live.
  2. Registered subscribers: the REST API's POST /webhooks/subscribe store —
     dispatch_to_subscribers() fans out to everyone who subscribed to the
     event's severity.

Event schema (stable contract):
  {
    "eventType": "health_report.completed" | "finding.critical",
    "orgId": "...", "orgName": "...",
    "score": 10, "grade": "F", "status": "CRITICAL",
    "severity": "critical", "category": "security",
    "title": "...", "confidence": 0.96, "actionableTier": 2,
    "suggestedAction": "...", "evidence": {...},
    "emittedAt": "..."
  }
"""

import os
from datetime import datetime, timezone

import requests

from detectors.base import Finding

# Cap per-finding events so a noisy org doesn't flood the endpoint during a demo.
MAX_CRITICAL_EVENTS = 5


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def build_events(org_id: str, org_name: str, score_report: dict, findings: list[Finding]) -> list[dict]:
    """Build the ordered list of webhook events for one scan."""
    events: list[dict] = [{
        "eventType": "health_report.completed",
        "orgId": org_id,
        "orgName": org_name,
        "score": score_report["overall_score"],
        "grade": score_report["grade"],
        "status": score_report["status"],
        "criticalCount": score_report["critical_count"],
        "warningCount": score_report["warning_count"],
        "infoCount": score_report["info_count"],
        "totalFindings": score_report["total_findings"],
        "emittedAt": _now(),
    }]

    criticals = [f for f in findings if f.severity == "critical" and not f.dismissed]
    for f in criticals[:MAX_CRITICAL_EVENTS]:
        events.append({
            "eventType": "finding.critical",
            "orgId": org_id,
            "orgName": org_name,
            "findingId": f.id,
            "severity": f.severity,
            "category": f.category,
            "title": f.title,
            "confidence": round(f.confidence, 3),
            "actionableTier": f.actionable_tier,
            "suggestedAction": f.suggested_action,
            "evidence": f.evidence,
            "emittedAt": _now(),
        })
    return events


def post_to_webhook(events: list[dict], url: str = None) -> bool:
    """POST events to a single outbound webhook URL (env WEBHOOK_URL by default).

    Sends one HTTP request per event so each shows up distinctly on
    webhook.site / RequestBin. Returns True only if every POST succeeded.
    """
    target = url or os.environ.get("WEBHOOK_URL", "")
    if not target:
        return False  # No webhook configured — caller handles preview fallback

    ok = True
    for event in events:
        try:
            resp = requests.post(target, json=event, timeout=10)
            ok = ok and (200 <= resp.status_code < 300)
        except Exception:
            ok = False
    return ok


def dispatch_to_subscribers(events: list[dict], subscribers: list[dict]) -> int:
    """Fan events out to registered subscribers, filtered by their event prefs.

    A subscriber = {"url": ..., "events": ["critical", "weekly_digest", ...]}.
    Returns the number of successful deliveries.
    """
    delivered = 0
    for sub in subscribers:
        wants = set(sub.get("events", ["critical"]))
        for event in events:
            severity = event.get("severity")
            is_digest = event.get("eventType") == "health_report.completed"
            if (severity in wants) or (is_digest and "weekly_digest" in wants):
                try:
                    resp = requests.post(sub["url"], json=event, timeout=10)
                    if 200 <= resp.status_code < 300:
                        delivered += 1
                except Exception:
                    pass
    return delivered


def print_webhook_preview(events: list[dict]) -> None:
    """Print a human-readable preview of the events that would be POSTed."""
    import json
    print("\n" + "═" * 70)
    print(f"  WEBHOOK EVENTS PREVIEW ({len(events)} event(s) → $WEBHOOK_URL)")
    print("═" * 70)
    for e in events:
        print(f"  ▶ {e['eventType']}  ({e.get('title', e.get('status', ''))})")
        print("  " + json.dumps(e, indent=2).replace("\n", "\n  "))
        print("  " + "─" * 60)
    print("═" * 70 + "\n")
