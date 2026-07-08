#!/usr/bin/env python3
"""
Local webhook receiver + live viewer — a localhost stand-in for webhook.site.

Run this, point WEBHOOK_URL at it, then open the page in a browser to watch
events land in real time as the agent scans and pushes.

Usage:
    python3 local_webhook_viewer.py [--port 8787]

Then:
    export WEBHOOK_URL="http://localhost:8787/webhook"
    python3 agent.py --run-now --persona high_risk --no-action

Open http://localhost:8787 in a browser — it polls itself and shows each
event as it arrives, newest first.
"""

import argparse
import json
from datetime import datetime, timezone

from flask import Flask, request, jsonify

app = Flask(__name__)
_EVENTS: list[dict] = []

PAGE = """<!doctype html>
<html>
<head>
<meta charset="utf-8">
<title>Webhook Viewer — Salesforce Health Agent</title>
<style>
  body { font-family: -apple-system, Segoe UI, Roboto, sans-serif; background: #f3f3f3; margin: 0; padding: 24px; }
  h1 { font-size: 18px; color: #032d60; }
  .sub { color: #706e6b; font-size: 13px; margin-bottom: 20px; }
  .empty { color: #a0a0a0; padding: 40px; text-align: center; border: 2px dashed #ddd; border-radius: 8px; }
  .event { background: #fff; border: 1px solid #e5e5e5; border-left: 4px solid #0176d3; border-radius: 6px;
           padding: 14px 16px; margin-bottom: 12px; }
  .event.critical { border-left-color: #c23934; }
  .event-head { display: flex; justify-content: space-between; font-weight: 600; color: #181818; }
  .event-time { color: #a0a0a0; font-weight: 400; font-size: 12px; }
  pre { background: #f8f8f8; padding: 10px; border-radius: 4px; overflow-x: auto; font-size: 12px; margin-top: 8px; }
  .badge { display: inline-block; background: #eef4ff; color: #0176d3; border-radius: 4px; padding: 2px 8px;
           font-size: 11px; font-weight: 600; margin-right: 6px; }
</style>
</head>
<body>
<h1>Salesforce Health Agent — Webhook Viewer</h1>
<div class="sub">Listening on this server. Point <code>WEBHOOK_URL</code> here and run a scan — events appear below live.</div>
<div id="events"><div class="empty">Waiting for events…</div></div>
<script>
async function poll() {
  const res = await fetch('/events.json');
  const events = await res.json();
  const el = document.getElementById('events');
  if (events.length === 0) { el.innerHTML = '<div class="empty">Waiting for events…</div>'; return; }
  el.innerHTML = events.slice().reverse().map(e => `
    <div class="event ${e.severity === 'critical' ? 'critical' : ''}">
      <div class="event-head">
        <span><span class="badge">${e.eventType}</span>${e.title || e.orgName || ''}</span>
        <span class="event-time">${e.receivedAt}</span>
      </div>
      <pre>${JSON.stringify(e, null, 2)}</pre>
    </div>
  `).join('');
}
poll();
setInterval(poll, 1500);
</script>
</body>
</html>"""


@app.get("/")
def viewer():
    return PAGE


@app.get("/events.json")
def events_json():
    return jsonify(_EVENTS)


@app.post("/webhook")
def receive():
    payload = request.get_json(force=True, silent=True) or {}
    payload["receivedAt"] = datetime.now(timezone.utc).strftime("%H:%M:%S UTC")
    _EVENTS.append(payload)
    print(f"[webhook] received: {payload.get('eventType', '?')} — {payload.get('title', payload.get('orgName', ''))}")
    return jsonify({"status": "received"}), 200


@app.post("/webhooks/reset")
def reset():
    _EVENTS.clear()
    return jsonify({"status": "cleared"}), 200


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8787)
    args = parser.parse_args()
    print(f"\nWebhook viewer running at http://localhost:{args.port}")
    print(f"Set:  export WEBHOOK_URL=\"http://localhost:{args.port}/webhook\"\n")
    app.run(host="0.0.0.0", port=args.port, debug=False)
