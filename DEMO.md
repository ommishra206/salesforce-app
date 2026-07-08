# Live Demo Runbook — Slack + Email + Webhook

Everything below runs against mock org data. No Salesforce credentials needed.
Each channel sends **for real** when its env var is set, and falls back to a
terminal preview when it isn't — so you can rehearse offline and go live in the room.

## One-time setup (5 min before the interview)

1. **Slack** — create an Incoming Webhook: https://api.slack.com/messaging/webhooks → copy the `https://hooks.slack.com/...` URL.
2. **Webhook** — open https://webhook.site → copy your unique URL (leave the tab open; events appear live).
3. **Email** — for Gmail, enable 2FA then create an **App Password** (Google Account → Security → App Passwords). Use that as `SMTP_PASSWORD`.
4. Fill them into an env file:

   ```bash
   cd claude_code_salesforce_customer_health
   cp demo.env.example demo.env      # then edit demo.env with your values
   pip3 install -r requirements.txt
   ```

## The demo (2 commands)

```bash
source demo.env

# Healthy org first — sets the contrast (score ~100, grade A, nothing to send)
python3 agent.py --run-now --persona healthy --no-action

# The money shot — high-risk org, all three channels fire live
python3 agent.py --run-now --persona high_risk
```

**What the interviewer sees, live and simultaneously:**
- **Slack** — a severity-grouped Block Kit digest lands in your channel.
- **Email** — a formatted HTML health report lands in the inbox.
- **Webhook** — the webhook.site tab lights up with `health_report.completed` + one `finding.critical` event per critical (the SIEM/ITSM integration surface).
- **Terminal** — the tiered **action layer** prompts you (Y/N) to approve a Tier-2 remediation (deactivate a dormant admin). Approve one, reject one — both hit the audit log.

Then show the REST API as the "headless data layer":

```bash
python3 agent.py --serve            # http://localhost:5001
# new terminal:
curl http://localhost:5001/metrics
curl http://localhost:5001/audit-log
```

## Talk track (one line per beat)

1. "Orgs degrade silently; admins don't have time to check dashboards."
2. "So it's headless — it pushes to where they already are." *(run the scan)*
3. "Same findings, three channels: Slack for triage, email for the CSM, webhook for their SIEM."
4. "It doesn't just report — it acts, but autonomy is proportional to blast radius." *(approve a Tier-2)*
5. "Every decision is in an immutable audit log; I measure success by FP-rate, approval-rate, and MTTR — not logins."

## Fallback if wifi/webhook fails

Drop `--no-action` off or leave any env var unset — that channel shows a full
terminal preview instead of sending. The demo never hard-fails on a missing channel.
