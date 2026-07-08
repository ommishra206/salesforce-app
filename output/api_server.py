"""
REST API server (Flask).

Endpoints:
  GET  /health-report/:orgId           — full health report JSON
  GET  /findings/:orgId                — findings list (filterable by severity)
  GET  /findings/:orgId/:findingId     — single finding
  POST /findings/:orgId/:id/dismiss    — dismiss a finding with reason
  POST /webhooks/subscribe             — register a webhook for push notifications
  GET  /audit-log                      — full audit trail
  GET  /metrics                        — adoption & impact metrics

All consume the same underlying findings store — one source of truth,
multiple delivery surfaces (Slack + API).
"""

import json
from datetime import datetime, timezone
from flask import Flask, jsonify, request, abort
from action_layer.audit_log import AuditLog
from output.slack_formatter import post_to_slack
from output.email_formatter import send_email
from output.webhook_dispatcher import post_to_webhook

# In-memory state (would be a DB in production)
_ORG_STORE: dict[str, dict] = {}           # orgId → {findings, score, org}
_WEBHOOK_STORE: list[dict] = []
_DISMISS_LOG: dict[str, dict] = {}         # findingId → dismiss record
_METRICS: dict[str, int] = {
    "findings_detected": 0,
    "findings_acknowledged": 0,
    "findings_dismissed": 0,
    "auto_remediated": 0,
    "actions_proposed": 0,
    "actions_approved": 0,
    "actions_rejected": 0,
}

_audit = AuditLog()


def register_org_report(org_id: str, org: dict, findings: list, score: dict) -> None:
    """Called by agent.py after running detectors to populate the API store."""
    _ORG_STORE[org_id] = {
        "org": org,
        "findings": [f.to_dict() for f in findings],
        "score": score,
        "last_scanned": datetime.now(timezone.utc).isoformat(),
    }
    _METRICS["findings_detected"] += len(findings)


def create_app() -> Flask:
    app = Flask(__name__)
    app.config["JSON_SORT_KEYS"] = False

    # ------------------------------------------------------------------
    # CORS — the static UI (index.html) is served from a different origin
    # (file:// or http://localhost:4173) and calls this API directly from
    # the browser. Wide open here because this is a local demo server.
    # ------------------------------------------------------------------

    @app.after_request
    def add_cors_headers(response):
        response.headers["Access-Control-Allow-Origin"] = "*"
        response.headers["Access-Control-Allow-Headers"] = "Content-Type"
        response.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS"
        return response

    @app.route("/live/<path:_unused>", methods=["OPTIONS"])
    def live_preflight(_unused):
        return "", 204

    # ------------------------------------------------------------------
    # Live delivery — triggered directly from the UI's "Send Live" buttons.
    # Each call goes out over the real channel using the same env-driven
    # credentials as `agent.py --run-now` (SLACK_WEBHOOK_URL, SMTP_*, WEBHOOK_URL).
    # ------------------------------------------------------------------

    @app.post("/live/slack")
    def live_slack():
        body = request.get_json(force=True, silent=True) or {}
        message = body.get("message", "")
        if not message:
            abort(400, description="'message' field is required.")
        sent = post_to_slack({"text": message})
        if sent:
            return jsonify({"status": "sent", "channel": "slack"})
        return jsonify({"status": "not_configured", "channel": "slack",
                         "hint": "Set SLACK_WEBHOOK_URL before starting the server."}), 424

    @app.post("/live/email")
    def live_email():
        body = request.get_json(force=True, silent=True) or {}
        subject = body.get("subject", "Salesforce Health Alert")
        message = body.get("message", "")
        if not message:
            abort(400, description="'message' field is required.")
        html = "<pre style='font-family:monospace;white-space:pre-wrap'>" + \
               message.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;") + "</pre>"
        sent = send_email({"subject": subject, "text": message, "html": html})
        if sent:
            return jsonify({"status": "sent", "channel": "email"})
        return jsonify({"status": "not_configured", "channel": "email",
                         "hint": "Set SMTP_HOST/SMTP_USER/SMTP_PASSWORD/EMAIL_TO before starting the server."}), 424

    @app.post("/live/webhook")
    def live_webhook():
        body = request.get_json(force=True, silent=True) or {}
        event = body.get("event")
        if not event:
            abort(400, description="'event' field is required.")
        event.setdefault("emittedAt", datetime.now(timezone.utc).isoformat())
        sent = post_to_webhook([event])
        if sent:
            return jsonify({"status": "sent", "channel": "webhook"})
        return jsonify({"status": "not_configured", "channel": "webhook",
                         "hint": "Set WEBHOOK_URL before starting the server."}), 424

    # ------------------------------------------------------------------
    # Health report
    # ------------------------------------------------------------------

    @app.get("/health-report/<org_id>")
    def get_health_report(org_id: str):
        report = _ORG_STORE.get(org_id)
        if not report:
            abort(404, description=f"No report found for org '{org_id}'. Run the agent first.")
        return jsonify({
            "org_id": org_id,
            "org_name": report["org"]["org_name"],
            "score": report["score"],
            "last_scanned": report["last_scanned"],
            "finding_count": len(report["findings"]),
        })

    # ------------------------------------------------------------------
    # Findings
    # ------------------------------------------------------------------

    @app.get("/findings/<org_id>")
    def list_findings(org_id: str):
        report = _ORG_STORE.get(org_id)
        if not report:
            abort(404)

        findings = report["findings"]
        severity = request.args.get("severity")
        category = request.args.get("category")
        include_dismissed = request.args.get("include_dismissed", "false").lower() == "true"

        if severity:
            findings = [f for f in findings if f["severity"] == severity]
        if category:
            findings = [f for f in findings if f["category"] == category]
        if not include_dismissed:
            findings = [f for f in findings if not f.get("dismissed")]

        return jsonify({"org_id": org_id, "findings": findings, "count": len(findings)})

    @app.get("/findings/<org_id>/<finding_id>")
    def get_finding(org_id: str, finding_id: str):
        report = _ORG_STORE.get(org_id)
        if not report:
            abort(404)
        match = next((f for f in report["findings"] if f["id"] == finding_id), None)
        if not match:
            abort(404, description=f"Finding '{finding_id}' not found.")
        return jsonify(match)

    @app.post("/findings/<org_id>/<finding_id>/dismiss")
    def dismiss_finding(org_id: str, finding_id: str):
        report = _ORG_STORE.get(org_id)
        if not report:
            abort(404)
        body = request.get_json(force=True, silent=True) or {}
        reason = body.get("reason", "dismissed_no_reason")

        for f in report["findings"]:
            if f["id"] == finding_id:
                f["dismissed"] = True
                f["dismiss_reason"] = reason
                _DISMISS_LOG[finding_id] = {"reason": reason, "dismissed_at": datetime.now(timezone.utc).isoformat()}
                _METRICS["findings_dismissed"] += 1
                return jsonify({"status": "dismissed", "finding_id": finding_id, "reason": reason})

        abort(404, description="Finding not found.")

    # ------------------------------------------------------------------
    # Webhooks
    # ------------------------------------------------------------------

    @app.post("/webhooks/subscribe")
    def subscribe_webhook():
        body = request.get_json(force=True, silent=True) or {}
        url = body.get("url")
        events = body.get("events", ["critical"])  # e.g., ["critical", "warning", "weekly_digest"]
        if not url:
            abort(400, description="'url' field is required.")
        entry = {"url": url, "events": events, "subscribed_at": datetime.now(timezone.utc).isoformat()}
        _WEBHOOK_STORE.append(entry)
        return jsonify({"status": "subscribed", "webhook": entry}), 201

    @app.get("/webhooks")
    def list_webhooks():
        return jsonify({"webhooks": _WEBHOOK_STORE})

    # ------------------------------------------------------------------
    # Audit log
    # ------------------------------------------------------------------

    @app.get("/audit-log")
    def get_audit_log():
        status_filter = request.args.get("status")
        entries = _audit.read_all()
        if status_filter:
            entries = [e for e in entries if e.get("status") == status_filter]
        return jsonify({"audit_log": entries, "count": len(entries)})

    # ------------------------------------------------------------------
    # Metrics
    # ------------------------------------------------------------------

    @app.get("/metrics")
    def get_metrics():
        all_entries = _audit.read_all()
        auto_executed = sum(1 for e in all_entries if e.get("status") == "executed" and e.get("tier") == 1)
        human_approved = sum(1 for e in all_entries if e.get("status") == "executed" and e.get("tier") == 2)
        human_rejected = sum(1 for e in all_entries if e.get("status") == "rejected")
        total_proposed = sum(1 for e in all_entries if e.get("status") in ("executed", "rejected") and e.get("tier") == 2)

        auto_remediation_rate = round(auto_executed / max(_METRICS["findings_detected"], 1) * 100, 1)
        approval_rate = round(human_approved / max(total_proposed, 1) * 100, 1)
        false_positive_rate = round(_METRICS["findings_dismissed"] / max(_METRICS["findings_detected"], 1) * 100, 1)

        return jsonify({
            "findings_detected": _METRICS["findings_detected"],
            "findings_dismissed_as_false_positive": _METRICS["findings_dismissed"],
            "false_positive_rate_pct": false_positive_rate,
            "auto_remediation_rate_pct": auto_remediation_rate,
            "actions": {
                "tier1_auto_executed": auto_executed,
                "tier2_proposed": total_proposed,
                "tier2_approved": human_approved,
                "tier2_rejected": human_rejected,
                "approval_rate_pct": approval_rate,
            },
            "note": "Mean time to action would be derived from audit_log timestamps in production",
        })

    # ------------------------------------------------------------------
    # Health check
    # ------------------------------------------------------------------

    @app.get("/")
    def index():
        return jsonify({
            "service": "Salesforce Customer Health Agent",
            "version": "1.0.0",
            "endpoints": [
                "GET  /health-report/:orgId",
                "GET  /findings/:orgId?severity=&category=",
                "GET  /findings/:orgId/:findingId",
                "POST /findings/:orgId/:findingId/dismiss",
                "POST /webhooks/subscribe",
                "GET  /webhooks",
                "GET  /audit-log?status=",
                "GET  /metrics",
                "POST /live/slack    { message }",
                "POST /live/email    { subject, message }",
                "POST /live/webhook  { event }",
            ],
        })

    return app
