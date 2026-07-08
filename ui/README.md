# Headless Customer Health Agent

Salesforce-native working product prototype for an autonomous agent that continuously monitors a customer's Salesforce environment, pushes prioritized findings to the right owner, and takes only tightly guarded actions without requiring admins to check a dashboard.

## Run The Product On Localhost

```bash
npm start
```

Open `http://127.0.0.1:4173`.

The localhost server enables the live-demo CTAs: mock Slack post, Gmail draft, task creation, approval updates, and follow/unfollow. Opening `index.html` directly still works for viewing, but localhost is better for presenting.

## Generate Headless Output Artifacts

```bash
npm run demo
```

This writes pushed-output artifacts to `out/`:

- `out/slack-alerts.md`
- `out/email-digest.md`
- `out/webhook-events.jsonl`
- `out/action-ledger.json`
- `out/run-summary.json`

Open [index.html](/Users/omprakash.mishra/workspace/salesforce-customer-health/index.html) for the Salesforce Customer Health Agent workspace.

## Slack And Gmail Demo Mode

The workspace is configured for:

- Slack workspace: `personal-olf6398`
- Slack channel: `#salesforce-health`
- Slack channel ID: `C0BFW4D38HY`
- Gmail recipient: `om.mishra206@gmail.com`

By default, Slack and Gmail run in mock-safe demo mode. Slack posts are written to `out/live-demo-events.jsonl`; Gmail opens a prefilled Gmail compose draft.

Slack and Gmail messages include `Approve` and `Reject` CTAs. In localhost mode, those CTAs open `/approval?...` links, update the mock approval ledger, and show a Salesforce-style confirmation page.

For real Slack posting, run the localhost server with a Slack bot token that has `chat:write` access and is installed in `#salesforce-health`:

```bash
SLACK_BOT_TOKEN=xoxb-your-token SLACK_CHANNEL_ID=C0BFW4D38HY npm start
```

Gmail automatic sending requires Google OAuth or an SMTP/app-password flow. This prototype intentionally opens a Gmail draft instead of sending email silently.

## Product Answer

**What the agent detects**

- Security gaps: MFA drift, dormant admins, over-scoped connected apps, missing event monitoring.
- Performance risks: Apex latency regressions, Flow failure spikes, API/integration error drift.
- Misconfiguration: stale backups, debug logs left on, ownerless automation.
- Technical debt: unused profiles, permission sets, and fields that slow audits, migrations, and AI readiness.
- Adoption/resource waste: inactive licenses and segment-specific health signals.

**How findings surface**

The agent pushes findings where work already happens: Slack for urgent triage, email for digest and CSM/customer owner visibility, webhook/API events for ITSM/SIEM ingestion, and an action ledger for auditability.

**Actions and guardrails**

The agent executes reversible, low-risk actions automatically, such as disabling expired debug logs or opening owner-routed tickets. It requires approval for security controls, permission changes, data retention, and integration-throttling actions. Every action includes evidence, confidence, dry-run context, blast radius, approvers, and rollback notes.

**Who it is for**

Primary users are Salesforce admins, platform owners, security/compliance owners, CSMs, and enterprise architects. The buyer value is fewer surprises before audits, launches, migrations, renewals, and AI initiatives.

**Success without a UI**

- Time to detection and time to owner acknowledgment.
- Percentage of critical findings pushed before incident/audit discovery.
- Auto-remediation success rate for approved low-risk actions.
- False-positive and appeal rate by segment.
- Admin hours saved and reduction in stale technical debt.
- Renewal and expansion health lift for monitored accounts.

## Why Headless

Dashboards require someone to remember, interpret, prioritize, and act. This agent works continuously, prioritizes findings against the customer's segment definition of health, and pushes an actionable workflow to the right owner. A UI can exist for administration and audit, but the customer value should not depend on logins.

## Key Files

- [src/healthAgent.js](/Users/omprakash.mishra/workspace/salesforce-customer-health/src/healthAgent.js): Headless detection, prioritization, notification, and guardrail logic.
- [src/agent.js](/Users/omprakash.mishra/workspace/salesforce-customer-health/src/agent.js): CLI runner that writes the pushed artifacts.
- [index.html](/Users/omprakash.mishra/workspace/salesforce-customer-health/index.html): Salesforce Customer Health Agent workspace.
- [docs/walkthrough.md](/Users/omprakash.mishra/workspace/salesforce-customer-health/docs/walkthrough.md): 10-minute walkthrough script.
- [docs/headless-vs-dashboard.md](/Users/omprakash.mishra/workspace/salesforce-customer-health/docs/headless-vs-dashboard.md): Plain-language explanation for presentation.
- [docs/interview-demo-guide.md](/Users/omprakash.mishra/workspace/salesforce-customer-health/docs/interview-demo-guide.md): What to demo and how to answer UI ownership questions.
- [docs/architecture.md](/Users/omprakash.mishra/workspace/salesforce-customer-health/docs/architecture.md): Architecture, scale, and trust model.
