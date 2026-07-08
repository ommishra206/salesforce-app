# Salesforce Org Demo — Headless Customer Health Agent (native)
### End-to-end speaker notes for the live in-org prototype
*Org: `jobsforommishra.ad82e50a29c2@agentforce.com` (00DgK00000SyJYm) · Agentforce Developer Edition*

> How to read this: **plain paragraphs are what you say**; *italic brackets are what you click/do*. This is the native Salesforce prototype — everything runs inside your org (Apex + LWC + Agentforce + native delivery), no local servers.

---

## What's deployed (already live in your org)

| Component | What it is |
|---|---|
| **Customer Health** app + tab (`healthAdmin` LWC) | The admin console — pick an org, run a scan, see score/findings, push alerts |
| **HealthScanService** (Apex) | Your Python scoring engine, ported. 4 weighted categories, deterministic personas |
| **HealthScanAction** (`@InvocableMethod`) | The single action an **Agentforce agent** and a **Flow** both call |
| **HealthAlertDispatcher** | Native delivery: Custom Notification + Email + Slack |
| **HealthScanSchedule** (Schedulable) | The cadence (daily 6 AM) |
| **Customer_Health_Alert** Custom Notification Type | The in-app/mobile bell channel |

**Your org's real numbers (verified live):**

| Org | Score | Grade | Status | Findings |
|---|---|---|---|---|
| GreenField Industries | **100.0** | A | HEALTHY | 0 |
| **RedAlert Corp** | **12.5** | **F** | **CRITICAL** | 7 crit · 12 warn · 2 info |
| BigCo Enterprises | **47.9** | D | CRITICAL | 3 crit · 6 warn · 2 info |

Tests: **9/9 pass, 87% org-wide coverage.**

---

## One-time setup BEFORE you demo (≈15 min)

### A. Email deliverability (30 sec — required for email to actually arrive)
Setup → Quick Find → **Deliverability** → **Access to Send Email = All email** → Save. (New DE often defaults to "System email only," which silently drops Apex email.)

### B. Slack (optional, ≈3 min — only if you want live Slack in-org)
You already have your webhook URL. Store it so the secret lives in the org, not code:
1. Setup → **Named Credentials** → **External Credentials** → New: Label `Slack Webhook Ext Cred`, Auth Protocol **No Authentication** → Save → add a **Principal** named `SlackWebhook`.
2. Setup → **Named Credentials** → New: Label **Slack_Webhook**, URL = your **full** Slack incoming-webhook URL (the `https://hooks.slack.com/services/…` one from your `ui/demo.env`), link the External Credential, **uncheck "Generate Authorization Header"** → Save.
3. Setup → **Permission Sets** → **Customer Health Admin** → **External Credential Principal Access** → add `Slack Webhook Ext Cred - SlackWebhook`.
(Without this, Slack silently no-ops — the bell + email still fire, so the demo never breaks.)

### C. Build the Agentforce agent (≈8 min — the headline)
1. **Enable** (if not already): Setup → **Einstein Setup** → turn on; Setup → **Agentforce Agents** → toggle on.
2. Setup → **Agentforce Agents** → **New Agent** → **Agentforce (Employee) Agent** template → name it "Customer Health Agent" → Save. This lands you on the **Agent Details** page (Details / System Messages / … tabs). **Topics are NOT here.**
3. Click **Open in Builder** (top-right). Agent Builder opens — a canvas on the left, a **Conversation Preview** on the right. Keep the agent **Inactive** while editing (the Active toggle is off by default).
4. **NOTE — UI naming:** in the newer Builder, **"Topics" are called "Subagents."** Click **Go to Subagents** (or the **# Subagents** icon in the left rail). Create a new subagent (or open one) named **Customer Health**:
   - Classification Description / Scope: *"Route here when the user wants to run an org/customer health scan, check a health score or grade, or find at-risk orgs."*
   - Instructions: *"When asked to check health, call the Run Customer Health Scan action, then report the score, grade, status, and critical count. If status is CRITICAL, note that an alert was sent."*
5. Inside the subagent → **Actions** → **Add** → reference the Apex invocable **Run Customer Health Scan** (`HealthScanAction`). If it doesn't appear, pre-register it: Setup → **Agentforce Asset Library** (a.k.a. "Agent Actions") → **New Agent Action** → Reference Action Type **Apex**, Category **Invocable Methods**, select `HealthScanAction.run` → Save → then add it to the subagent.
6. Click **Activate** (top-right of Builder). Test in the **Conversation Preview** (right panel): *"Run a health scan for RedAlert."* → it plans, calls your Apex, and replies 12.5 / F / CRITICAL, 7 criticals.
5. **Activate** the agent.
6. Sanity-check headless invocation from the CLI: `sf agent preview --target-org healthdev` (or use the Builder's Conversation Preview).

> **Fallback if Agentforce misbehaves:** build a 2-step **Autolaunched Flow** that calls the same "Run Customer Health Scan" Apex action — identical action, no AI dependency. You can demo that instead and the story holds.

---

## The demo (≈8–10 min)

### Beat 0 · Problem — *talk only*
> "Enterprise Salesforce orgs don't fail loudly — they drift. A dormant admin keeps access, a permission set quietly hands out Modify-All-Data, the API creeps toward its ceiling. Nobody notices, because the one person who could — the admin — has no time to open a dashboard. So I built the opposite of a dashboard: a headless agent that watches continuously, pushes findings to where admins already work, and acts within guardrails. And it's not a mockup — it's running in this Salesforce org right now."

### Beat 1 · The console — *App Launcher → Customer Health*
*[Open App Launcher → "Customer Health". The LWC loads with RedAlert selected.]*
> "This is the one screen an admin ever needs — and even this is optional. Here's RedAlert Corp: **twelve and a half out of a hundred. An F. Critical.** Seven critical findings — dormant admins, a permission set granting Modify-All-Data to twelve people unused for 195 days, the API at 87%. Same engine scores GreenField a clean 100, and BigCo a 48 — a D. Same detectors, different verdicts, because health means something different per segment."
*[Switch the picker to GreenField (100/A) and back to RedAlert to show the contrast.]*

### Beat 2 · Push — *click "Push findings now"*
*[Click "Push findings now."]*
> "Watch what happens with one click — no dashboard, the findings go to where people already are."
*[Point to the bell 🔔 in the top nav — a Custom Notification appears. Then show your inbox — the email digest arrives.]*
> "A native Salesforce notification just hit the bell and mobile. An email digest landed in the inbox. If Slack's wired, it posted there too. That's the whole thesis — the value arrived without anyone logging in to look for it."

### Beat 3 · The agent — *Agentforce*
*[Open the agent's Conversation Preview (Agent Builder) or the deployed agent.]*
> "Now the reasoning layer. This is a real Agentforce agent. I'll just ask it —"
*[Type: **"Run a health scan for RedAlert and tell me how bad it is."**]*
> "— and it plans, calls my Apex action, and comes back: twelve and a half, an F, seven criticals. Same engine the console uses. The agent is the brain; the action is the hands; and notice the honest architecture — Agentforce doesn't wake itself up, it's *invoked*. The cadence lives in a scheduled Apex job."

### Beat 4 · Trust + cadence — *talk, optionally show Scheduled Jobs*
> "Every action is scoped to blast radius. Tier 1 — zero risk, like flagging a finding — it just does it and logs it. Tier 2 — reversible but needs context, like deactivating a dormant admin — it proposes and waits for a human. Tier 3 — irreversible, like an org-wide sharing change — it only recommends. And the cadence is a scheduled Apex job —"
*[Setup → Scheduled Jobs → show "Daily Health Scan" if you ran the schedule script.]*
> "— so this runs every morning before the admin's first coffee, whether anyone's watching or not."

### Beat 5 · Scale + close — *talk*
> "This is one org. At fifty thousand, each scans in isolation, on a jittered schedule, inside its own API budget so we never burn a customer's quota. The per-segment weights become profiles applied at onboarding. And the close is the whole point: we didn't build a better dashboard for a problem nobody had. We built the thing that means you never needed one — and it already ran, in this org, while we were talking about it."

---

## If it fights back
- **Email didn't arrive** → Deliverability isn't "All email" (setup step A). The bell notification still fired — lead with that.
- **Slack silent** → Named Credential not set (step B). Bell + email still work; say "Slack's a Named-Credential config step" and move on.
- **Agent errors / Agentforce unavailable** → switch to the Flow that calls the same action, or just run the scan from the console (Beat 1–2). The action is identical.
- **LWC slow to load** → refresh; it calls Apex live.

## Command reference (from `salesforce-app/`)
```bash
sf org open --target-org healthdev --path lightning/app/Customer_Health   # open the app
sf apex run --file scripts/run-scan.apex --target-org healthdev           # scan + dispatch (RedAlert)
sf apex run --file scripts/schedule-scan.apex --target-org healthdev       # schedule daily 6 AM
sf apex run test --class-names HealthScanServiceTest --code-coverage --synchronous --target-org healthdev
sf project deploy start --source-dir force-app --target-org healthdev      # redeploy after edits
```

## Q&A you'll get
- **"Is this scanning a real org?"** — "The scoring, delivery, scheduling, agent, and UI are all real Salesforce mechanics running in this org. The scanned *dataset* is deterministic mock personas modeled on real metadata shapes — swapping that for live Tooling/Metadata API queries is the productionization step, not the prototype."
- **"Why Agentforce and not just Apex?"** — "Apex is the deterministic engine. Agentforce adds the natural-language layer and the planner that decides when to act — and it's governed by the Einstein Trust Layer. But I kept the action reusable, so a Flow drives the exact same logic if a customer isn't on Agentforce."
- **"Where does an admin configure this?"** — "A managed-package app — the same pattern Salesforce ships Backup and Security Center with — driving native primitives (Scheduled Flow/Apex, Named Credentials, Custom Notifications) with Agentforce as the brain. No single native Setup node owns cross-signal, push-first, action-taking health monitoring — that's the wedge."
