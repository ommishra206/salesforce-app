# 10-Minute Walkthrough — Salesforce Customer Health Agent

---

## Segment 1 — Problem Framing (0:00–0:30)

**[Spoken]**

"Enterprise Salesforce orgs silently degrade. Technical debt accumulates. Dormant admin accounts sit open. Permission sets created for a migration project three years ago still grant ModifyAllData to twelve people. API limits creep toward saturation. Nobody notices until there's an outage, an audit, or a new AI initiative surfaces the mess.

The problem isn't that admins don't care — it's that they don't have time to check dashboards. They need a system that works *for* them, not one they have to work for. That's the premise: a headless agent that monitors continuously, pushes findings to where admins already are, and can act — safely, reversibly, with guardrails — without requiring a login."

---

## Segment 2 — Live Demo: Detection → Slack Push → Approval Flow (0:30–5:30)

### Step 1 — Show the three org personas (0:30–1:00)

```bash
python3 agent.py --compare-all
```

**[Narrate while the comparison table renders:]**

"Three org personas. GreenField is healthy — score 100, grade A, zero findings. RedAlert Corp is our high-risk org — score 10, grade F, 15 critical findings. BigCo is bloated but operationally stable — grade D, 5 criticals. The contrast makes the value proposition visible: in a dashboard world, an admin has to log in to see this. In our world, it arrives in Slack before they've had their morning coffee."

### Step 2 — Run the full headless scan on the high-risk org (1:00–2:30)

```bash
python3 agent.py --run-now --persona high_risk --no-action --slack-preview
```

**[Walk through the Slack digest preview:]**

"Here's what gets posted to the #salesforce-health Slack channel. The digest is severity-grouped — criticals at the top, then warnings, then info. Each finding includes a description, the evidence that drove it, and a suggested action. The tier label tells the admin whether this was auto-handled, needs their approval, or requires their direct action.

Notice: no dashboard. No login required. This message arrives in their existing workflow."

**[Point out key findings:]**

- *Dormant admin accounts* — Charlie and Dana haven't logged in for 210 and 365 days. Critical, because dormant privileged accounts are a top attack vector.
- *MFA disabled for 2 admins* — this violates Salesforce's own security baseline. Auto-flagged (Tier 1) — no approval needed because flagging has zero blast radius.
- *TempDevAccess_2021 permission set* — grants ModifyAllData and ManageUsers to 12 users, hasn't been used in 195 days. This was almost certainly created for a migration project that shipped two years ago.
- *Daily API limit at 87%* — we're 13% away from every API call in the org failing. That's not a warning, that's an emergency.

### Step 3 — Action layer with tiered guardrails (2:30–4:30)

```bash
python3 agent.py --run-now --persona high_risk
# (use y/n at the prompts to show Tier 2 approval flow)
```

**[Walk through the three tiers:]**

"The agent doesn't just report — it acts. But *how* it acts is the whole story.

**Tier 1 — auto-execute.** The MFA finding: the agent flags it immediately, logs it to the audit trail, and moves on. No human approval needed because flagging has zero blast radius — it changes nothing in the org itself.

**Tier 2 — propose and approve.** The dormant admin finding: the agent surfaces a proposal. It shows the finding, the evidence, the exact action it intends to take — *deactivate this user* — and confirms it's reversible. I press Y. The action executes and is logged with my identity as approver. If I press N, it's logged as rejected, and the agent won't re-propose this for 30 days.

**Tier 3 — recommendation only.** The overly broad sharing rule: this is an org-wide change that touches every Opportunity record. The agent cannot safely make this decision. It surfaces the finding with specific guidance and stops there. A human with full business context has to act."

### Step 4 — Query the API (4:30–5:30)

```bash
# In a second terminal, with the server running:
python3 agent.py --serve

# Query the API:
curl http://localhost:5001/health-report/<org_id>
curl "http://localhost:5001/findings/<org_id>?severity=critical"
curl http://localhost:5001/audit-log
curl http://localhost:5001/metrics
```

**[Narrate:]**

"The same findings that drove the Slack message are available as JSON via REST. `GET /health-report` gives the score. `GET /findings?severity=critical` returns only the criticals. `GET /audit-log` shows the immutable action history. `GET /metrics` shows adoption signals — false-positive rate, auto-remediation rate, approval rate.

This is the integration surface: a customer's SIEM can subscribe to criticals via webhook, their Jira integration can create tickets from the findings JSON, their security dashboard can pull the health score. The agent becomes a headless data layer, not just a Slack bot."

---

## Segment 3 — Scaling from 1 Org to 50,000 (5:30–7:30)

**[Draw the multi-tenant architecture verbally or point to ARCHITECTURE.md]**

"At one org, this runs as a cron job on a single machine. At 50,000 orgs, three things have to be true:

**Isolation.** Each org scan runs in its own execution context — a Lambda function, a k8s pod. A failure in one org cannot affect another. The in-memory dict in this prototype maps directly to a DynamoDB table partitioned by `org_id`.

**Scheduling without thundering herd.** We don't scan 50,000 orgs simultaneously. We spread scans across a time window with per-org jitter. Criticals get near-real-time scanning (triggered by event streams where possible). Non-critical runs are daily. The scheduler enforces per-org API rate budgets so we never consume more than our provisioned quota in a customer's org.

**Per-segment health definitions.** 'Health' means different things to an SMB with one admin vs. an enterprise with a dedicated COE vs. an ISV building a managed package. An SMB doesn't care about ISV-specific API version governance. An enterprise wants SOQL density tracked against their custom governor limits. The detector framework supports per-org threshold overrides stored in a config layer. When we onboard an org, we apply the segment-appropriate detector profile.

Noisy-neighbor protection: no org's scan can monopolize shared infrastructure. Queue-depth limits per org, back-pressure on the action layer, and circuit breakers on the Salesforce API client handle this."

---

## Segment 4 — Measuring Success Without a UI (7:30–9:00)

**[Pull up `GET /metrics` output]**

"Without a dashboard, how do we know this is working? Three categories of metrics:

**Detection quality:** False-positive rate (admins who dismiss findings as not-real). We track dismiss reasons. A detector above 20% FP rate gets reviewed before it can drive Tier 2 actions. Confidence scores in the findings are recalibrated quarterly against dismiss data.

**Adoption signals:** Slack engagement rate (reactions/replies on finding messages), mean time from detection to admin action (derived from audit log timestamps), webhook subscription growth. If nobody is reacting to our Slack messages, we're either boring (low severity findings) or wrong (high FP rate).

**Outcome metrics — the ones that matter to a VP:** Reduction in security incidents attributable to findings we surfaced, MTTR (mean time to remediate) for critical findings, percentage of orgs moving from 'CRITICAL' status to 'NEEDS_ATTENTION' within 30 days. These are lagging indicators but they're what the customer actually bought.

Phase 1 metric: are admins acting on Tier 2 proposals? If approval rate is above 70%, our findings are relevant. Below 50%, we're noisy. We tune the detectors. That feedback loop is built in from day one."

---

## Segment 5 — What I'd Build Next (9:00–10:00)

**[Crisp and opinionated — show PM thinking]**

"Three things, in priority order:

**1. Event-driven scanning for criticals.** Today we scan on a schedule. A dormant admin who gets their credentials compromised at 2pm won't be caught until the next scheduled run. Salesforce Platform Events and Change Data Capture let us trigger scans on specific signals — a new login from an unknown IP, a permission set assignment that crosses a threshold. That closes the detection window from hours to minutes.

**2. Natural language remediation in Slack.** Right now Tier 2 is approve/reject. The next evolution is *explain and edit*: 'Why is this critical? → [agent explains] → Run it, but exclude user X → [agent adjusts scope, re-proposes].' This turns the agent from a yes/no gate into a collaborative remediation partner. It's the interface that converts skeptical admins into daily users.

**3. Org-to-org benchmarking.** We'll be running this across tens of thousands of orgs. We can tell an Enterprise Financial Services customer: 'Your security score is in the bottom 15th percentile for orgs your size and industry.' That's a very different conversation than 'you have 5 critical findings.' Cohort benchmarking is a retention and expansion driver — it makes health improvement a competitive motivation, not just compliance."

---

## Quick-Start Command Reference

```bash
# Generate mock org data
python3 mock_org_generator.py --persona high_risk

# Scan and push (no UI, no login)
python3 agent.py --run-now --persona high_risk

# Detect only, no action prompts
python3 agent.py --run-now --persona high_risk --no-action

# Compare all three personas
python3 agent.py --compare-all

# Start REST API server
python3 agent.py --serve

# Query the API
curl http://localhost:5001/
curl http://localhost:5001/health-report/<org_id>
curl "http://localhost:5001/findings/<org_id>?severity=critical"
curl http://localhost:5001/metrics
curl http://localhost:5001/audit-log
```
