# Salesforce Customer Health Agent

Autonomous, headless agent that continuously monitors a Salesforce org's health and pushes findings to where admins already are — no dashboard required.

## Quick Start (< 2 minutes)

```bash
# 1. Install dependencies
pip3 install -r requirements.txt

# 2. Run the full headless workflow (detect → Slack preview → action prompts)
python3 agent.py --run-now --persona high_risk

# 3. Compare all three org personas
python3 agent.py --compare-all

# 4. Start the REST API server
python3 agent.py --serve
# → http://localhost:5001/
```

No Salesforce credentials needed. Everything runs against mock org data by default.

## What It Does

| Layer | What happens |
|---|---|
| **Mock Data** | Generates realistic org metadata (users, permission sets, flows, Apex, API usage) for 3 personas |
| **Detectors** | 4 pluggable detectors score security, technical debt, performance, and unused resources |
| **Scoring** | Weighted 0–100 health score with letter grade and per-category breakdown |
| **Slack** | Severity-grouped digest posted to a webhook; immediate alerts for criticals |
| **REST API** | `GET /health-report`, `GET /findings`, `GET /metrics`, `GET /audit-log`, `POST /webhooks/subscribe` |
| **Actions** | Tiered guardrails: auto-execute (T1), propose+approve (T2), recommend-only (T3) |
| **Audit Log** | Immutable JSONL append of every action event; queryable via API |

## Org Personas

| Persona | Description | Expected Score |
|---|---|---|
| `healthy` | Well-maintained, MFA enforced, no debt | ~100 / Grade A |
| `high_risk` | Dormant admins, MFA gaps, near API limits, dangerous permission sets | ~10 / Grade F |
| `bloated_stable` | Operationally stable but significant unused resources and technical debt | ~40 / Grade D |

## Command Reference

```bash
# Scan a specific persona
python3 agent.py --run-now --persona healthy
python3 agent.py --run-now --persona high_risk
python3 agent.py --run-now --persona bloated_stable

# Skip action prompts (detect + report only)
python3 agent.py --run-now --persona high_risk --no-action

# Auto-approve all Tier 2 proposals (CI / demo mode)
python3 agent.py --run-now --persona high_risk --auto-approve

# Compare all three personas side-by-side
python3 agent.py --compare-all

# Start the REST API
python3 agent.py --serve [--port 8080]

# Generate mock org JSON files
python3 mock_org_generator.py --persona high_risk --output-dir data
python3 mock_org_generator.py --list-personas
```

## REST API Endpoints

```
GET  /                                        API index + endpoint list
GET  /health-report/:orgId                    Full health score + summary
GET  /findings/:orgId?severity=&category=     Findings list (filterable)
GET  /findings/:orgId/:findingId              Single finding detail
POST /findings/:orgId/:findingId/dismiss      Dismiss with reason (FP feedback)
POST /webhooks/subscribe                      Register push webhook
GET  /webhooks                                List registered webhooks
GET  /audit-log?status=                       Full action audit trail
GET  /metrics                                 Adoption + impact metrics
```

## Live Delivery — Slack, Email & Webhook

All three channels send for real when their env vars are set, and print a
terminal preview when they aren't. See [DEMO.md](DEMO.md) for the full runbook.

```bash
cp demo.env.example demo.env    # fill in your Slack / SMTP / webhook values
source demo.env
python3 agent.py --run-now --persona high_risk
```

| Channel | Env vars | Sends when set |
|---|---|---|
| **Slack** | `SLACK_WEBHOOK_URL` | Block Kit digest → channel |
| **Email** | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `EMAIL_FROM`, `EMAIL_TO` | HTML health report → inbox |
| **Webhook** | `WEBHOOK_URL` | `health_report.completed` + `finding.critical` events → any endpoint (SIEM/ITSM, webhook.site) |

Any channel left unconfigured falls back to a terminal preview — the demo never hard-fails.

## Swap in a Real Salesforce Org

`mock_org_generator.py` is the only file that produces org data. To connect to a real org:

1. Install `simple-salesforce`: `pip3 install simple-salesforce`
2. Create a `salesforce_client.py` that queries the Tooling API and returns the same dict schema as `generate_org()`
3. In `agent.py:scan_org()`, replace `generate_org(persona)` with your client call

No detector or output layer changes needed — the interface is a plain Python dict.

## Project Structure

```
.
├── agent.py                  # Main CLI entry point
├── mock_org_generator.py     # Mock Salesforce org data (3 personas)
├── scoring.py                # Weighted health score engine
├── requirements.txt
│
├── detectors/
│   ├── base.py               # Finding dataclass + BaseDetector
│   ├── security.py           # Dormant admins, MFA, permissions, sharing
│   ├── technical_debt.py     # Unused fields, orphaned flows, Apex debt
│   ├── performance.py        # API limits, storage, unindexed objects
│   └── unused_resources.py   # Stale reports, dashboards, permission sets
│
├── output/
│   ├── slack_formatter.py    # Block Kit digest + critical alert formatter + live POST
│   ├── email_formatter.py    # HTML/text digest + SMTP sender
│   ├── webhook_dispatcher.py # Structured event builder + outbound POST / subscriber fan-out
│   └── api_server.py         # Flask REST API (all endpoints)
│
├── action_layer/
│   ├── actions.py            # Tiered action engine (T1/T2/T3 dispatch)
│   └── audit_log.py          # Immutable append-only audit log
│
├── data/                     # Generated mock org JSON + audit log
│
├── ARCHITECTURE.md           # Mermaid system diagram + design rationale
├── TRUST_AND_SAFETY.md       # Graduated autonomy model + guardrails
└── WALKTHROUGH.md            # 10-minute talk track for the presentation
```

## Key Design Decisions

**Why headless over a dashboard?** Admins won't log in to check. Push to where they are (Slack, email, API) or the value never reaches them. A dashboard is a pull interface in a world where the problem is intermittent and non-urgent — until it suddenly is.

**Why a pluggable detector framework?** Different customer segments have different definitions of health. An ISV cares about managed package API version governance; an SMB cares about storage costs. Each detector is an independent module; detector profiles are configured per org segment.

**Why three tiers?** Autonomy must be proportional to blast radius. Tier 1 (auto-execute) has zero blast radius by design. Tier 2 (approve+approve) is reversible but requires human context. Tier 3 (never) is irreversible — the agent recommends, the human acts. The audit log proves every decision.
