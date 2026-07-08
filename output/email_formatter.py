"""
Email digest formatter + SMTP sender for health findings.

Produces a severity-grouped HTML + plain-text digest suitable for a CSM,
platform owner, or security owner inbox. In production this is the daily/weekly
"pull-free" summary; criticals also go to Slack in real time.

Live sending is env-driven (mirrors the Slack webhook pattern):
    SMTP_HOST      e.g. smtp.gmail.com
    SMTP_PORT      e.g. 587 (STARTTLS) or 465 (SSL)
    SMTP_USER      login / sending mailbox
    SMTP_PASSWORD  app password (NOT your normal password for Gmail)
    EMAIL_FROM     defaults to SMTP_USER
    EMAIL_TO       comma-separated recipient list

Without SMTP_HOST set, the caller falls back to a terminal preview.
"""

import os
import smtplib
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText

from detectors.base import Finding

SEVERITY_ORDER = ("critical", "warning", "info")
TIER_HINT = {1: "Auto-flagged", 2: "Approval required", 3: "Recommendation only"}
SEV_COLOR = {"critical": "#c23934", "warning": "#dd7a01", "info": "#0176d3"}


def format_email_digest(org_name: str, score_report: dict, findings: list[Finding]) -> dict:
    """Return {subject, text, html} for the org's health digest."""
    overall = score_report["overall_score"]
    grade = score_report["grade"]
    status = score_report["status"]

    subject = f"[Salesforce Health] {org_name} — score {overall}/100 (Grade {grade}, {status})"

    grouped: dict[str, list[Finding]] = {"critical": [], "warning": [], "info": []}
    for f in findings:
        if not f.dismissed:
            grouped[f.severity].append(f)

    # ---- plain text ----
    lines = [
        f"Salesforce Health Report — {org_name}",
        f"Overall score: {overall}/100 (Grade {grade}) · Status: {status}",
        f"Findings: {score_report['critical_count']} critical · "
        f"{score_report['warning_count']} warning · {score_report['info_count']} info",
        "",
    ]
    for sev in SEVERITY_ORDER:
        group = grouped[sev]
        if not group:
            continue
        lines.append(f"{sev.upper()} — {len(group)} finding(s)")
        for f in group:
            lines.append(f"  • {f.title}")
            lines.append(f"      {f.description}")
            lines.append(f"      → {f.suggested_action}")
            lines.append(f"      [{TIER_HINT.get(f.actionable_tier, '')}] "
                         f"{f.category} · confidence {f.confidence:.0%}")
        lines.append("")
    lines.append("Full JSON: GET /health-report/:orgId · Headless Salesforce Health Agent")
    text = "\n".join(lines)

    # ---- html ----
    rows = []
    for sev in SEVERITY_ORDER:
        group = grouped[sev]
        if not group:
            continue
        rows.append(
            f'<tr><td colspan="2" style="padding:14px 0 6px;font-weight:700;'
            f'color:{SEV_COLOR[sev]};text-transform:uppercase;font-size:12px;'
            f'letter-spacing:.5px">{sev} — {len(group)} finding(s)</td></tr>'
        )
        for f in group:
            rows.append(
                '<tr>'
                f'<td style="width:6px;background:{SEV_COLOR[sev]};border-radius:3px"></td>'
                '<td style="padding:8px 12px;border-bottom:1px solid #eee">'
                f'<div style="font-weight:600;color:#181818">{f.title}</div>'
                f'<div style="color:#444;font-size:13px;margin:3px 0">{f.description}</div>'
                f'<div style="color:#0176d3;font-size:13px">&rarr; {f.suggested_action}</div>'
                f'<div style="color:#706e6b;font-size:12px;margin-top:4px">'
                f'{TIER_HINT.get(f.actionable_tier, "")} · {f.category} · '
                f'confidence {f.confidence:.0%}</div>'
                '</td></tr>'
            )

    html = f"""\
<div style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;
            max-width:640px;margin:0 auto;color:#181818">
  <div style="background:#032d60;color:#fff;padding:20px 24px;border-radius:8px 8px 0 0">
    <div style="font-size:13px;opacity:.8;letter-spacing:.5px">SALESFORCE HEALTH AGENT</div>
    <div style="font-size:20px;font-weight:700;margin-top:4px">{org_name}</div>
  </div>
  <div style="background:#f3f3f3;padding:16px 24px;border-left:1px solid #e5e5e5;border-right:1px solid #e5e5e5">
    <span style="font-size:28px;font-weight:800">{overall}<span style="font-size:15px;color:#706e6b">/100</span></span>
    <span style="font-size:15px;margin-left:8px">Grade <b>{grade}</b> · Status <b>{status}</b></span>
    <div style="color:#706e6b;font-size:13px;margin-top:6px">
      {score_report['critical_count']} critical · {score_report['warning_count']} warning · {score_report['info_count']} info
    </div>
  </div>
  <table style="width:100%;border-collapse:collapse;background:#fff;
                border:1px solid #e5e5e5;border-top:0;border-radius:0 0 8px 8px;
                padding:0 12px">
    {''.join(rows)}
  </table>
  <div style="color:#a0a0a0;font-size:11px;margin-top:12px;text-align:center">
    Headless · autonomous · no dashboard login required · GET /health-report/:orgId for full JSON
  </div>
</div>"""

    return {"subject": subject, "text": text, "html": html}


def send_email(payload: dict) -> bool:
    """Send the digest via SMTP using env config. Returns True on success."""
    host = os.environ.get("SMTP_HOST", "")
    if not host:
        return False  # No SMTP configured — caller handles preview fallback

    port = int(os.environ.get("SMTP_PORT", "587"))
    user = os.environ.get("SMTP_USER", "")
    password = os.environ.get("SMTP_PASSWORD", "")
    sender = os.environ.get("EMAIL_FROM", user)
    recipients = [r.strip() for r in os.environ.get("EMAIL_TO", "").split(",") if r.strip()]
    if not recipients:
        return False

    msg = MIMEMultipart("alternative")
    msg["Subject"] = payload["subject"]
    msg["From"] = sender
    msg["To"] = ", ".join(recipients)
    msg.attach(MIMEText(payload["text"], "plain"))
    msg.attach(MIMEText(payload["html"], "html"))

    try:
        if port == 465:
            with smtplib.SMTP_SSL(host, port, timeout=15) as server:
                if user:
                    server.login(user, password)
                server.sendmail(sender, recipients, msg.as_string())
        else:
            with smtplib.SMTP(host, port, timeout=15) as server:
                server.starttls()
                if user:
                    server.login(user, password)
                server.sendmail(sender, recipients, msg.as_string())
        return True
    except Exception:
        return False


def print_email_preview(payload: dict) -> None:
    """Print a human-readable preview of the email that would be sent."""
    print("\n" + "═" * 70)
    print("  EMAIL DIGEST PREVIEW (would send to $EMAIL_TO)")
    print("═" * 70)
    print(f"  Subject: {payload['subject']}\n")
    for line in payload["text"].split("\n"):
        print(f"  {line}")
    print("═" * 70 + "\n")
