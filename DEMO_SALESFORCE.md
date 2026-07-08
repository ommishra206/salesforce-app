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

### C. Build the Agentforce agent (≈8 min — the headline) — ✅ CONFIRMED WORKING
This exact flow was walked end-to-end in the target org and verified live. Follow it as-is.

1. **Enable** (if not already): Setup → **Einstein Setup** → turn on; Setup → **Agentforce Agents** → toggle on.
2. Setup → **Agentforce Agents** → **New Agent** → **Agentforce (Employee) Agent** template → name it "Customer Health Agent" → Save. This lands you on the **Agent Details** page (Details / System Messages / … tabs). **Subagents are NOT configured here** — this page is just metadata (Name, Role, Company, etc.).
3. Click **Open in Builder** (top-right). Agent Builder opens: left rail (Subagents / Data / Connections / Context / Language / Events), a center canvas, and a **Conversation Preview** on the right. Keep the agent **Inactive** while editing.
4. **UI naming note:** "Topics" in the docs = **"Subagents"** in this Builder. Left rail → **# Subagents** → **Create a Subagent**:
   - Name: `Customer Health`
   - Classification Description: *"Route here when the user wants to run an organization or customer health scan, check a health score or grade, or find at-risk organizations."*
   - Scope: *"Your job is only to assist with running health scans, reporting health scores, grades, statuses, and identifying critical counts. Do not address unrelated inquiries or perform actions outside this scope."*
   - Instructions (3 separate entries): *"When asked to check health, call the Run Customer Health Scan action."* / *"Report the score, grade, status, and critical count after running the health scan."* / *"If the status is CRITICAL, note that an alert was sent to the relevant parties."*
   - Example User Input: `Run a health scan for RedAlert Corp`
   - Click **Next**.
5. **Actions step of the wizard** — this is where it's easy to go sideways. Two paths:
   - **If "Run Customer Health Scan" already appears** in the action list, just select it and **Finish**.
   - **If not**, the wizard offers "Create an Agent Action" — this builds a *new* `GenAiFunction` from your Apex. If you take this path, **every Input and Output needs a Description filled in, plus a Loading Text**, or Finish stays disabled ("We hit a snag — complete all required fields"):
     - Loading Text: `Running the customer health scan…`
     - Output **Score**: `Overall health score from 0 to 100.`
     - Output **Grade**: `Letter grade: A, B, C, D, or F.`
     - Output **Status**: `Overall status: HEALTHY, NEEDS_ATTENTION, AT_RISK, or CRITICAL.`
     - Output **Critical count**: `Number of critical findings detected.`
     - Output **Summary**: `One-sentence summary of the scan result.`
     - (The `HealthScanAction.cls` in this repo already ships these descriptions on the `@InvocableVariable` outputs, so a fresh action created from the deployed Apex should prefill them.)
6. **If the subagent wizard didn't fully save** (you end up with the action created but the subagent's Actions tab shows "0 items"), that's a known wizard hiccup — go to **Subagents → Customer Health → "This Subagent's Actions"** tab → **New ▾** → **Add Available Actions** → search **"Health"**. If a just-created action doesn't show up, click the **↻ refresh icon** next to the search box (the list can be stale) — then select **Run Customer Health Scan** → **Finish**.
7. Click **Activate** (top-right). A **"Configuration Issues Detected"** dialog may appear listing *Data Cloud isn't enabled / No assigned Permission Set / No connected channels* — these only matter for production rollout to real users/channels, not for testing in the built-in preview. Click **Ignore & Activate**.
8. Test in the **Conversation Preview** (right panel): type **"Run a health scan for RedAlert Corp."** The trace shows: Subagent Selected → Reasoning: Action Selection → Action Launched (Input `{"orgPersona":"RedAlert"}`) → Output `{"score":12.5,"status":"CRITICAL",...}` → the agent's chat reply: *"The health scan for RedAlert Corp is complete: Score 12.5/100, Grade F, Status CRITICAL, Critical Findings 7. An alert has been sent to the relevant parties due to the critical status."* **This is the exact confirmed output.**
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

### Beat 3 · The agent — *Agentforce* — ✅ verified live
*[Open Agent Builder → Customer Health Agent → Conversation Preview. The left "This Subagent's Actions" trace panel shows the reasoning if you expand it — a great visual: Subagent Selected → Reasoning: Action Selection → Action Launched → Input/Output JSON.]*
> "Now the reasoning layer. This is a real Agentforce agent. I'll just ask it —"
*[Type: **"Run a health scan for RedAlert Corp."**]*
> "— and watch the trace: it selects the Customer Health subagent, decides to call my action, launches it with `{orgPersona: RedAlert}`, and gets back real JSON from my Apex — score 12.5, status CRITICAL. Then it reports: twelve and a half, an F, seven critical findings, and it tells me an alert was sent — because I told it to say that when status is CRITICAL. The agent is the brain; the action is the hands; and notice the honest architecture — Agentforce doesn't wake itself up, it's *invoked*. The cadence lives in a scheduled Apex job."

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
