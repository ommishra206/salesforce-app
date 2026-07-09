# Salesforce Org Demo — Headless Customer Health Agent (native)
### Setup, end-to-end speaker notes, and interviewer Q&A for the live in-org prototype
*Org: `jobsforommishra.ad82e50a29c2@agentforce.com` (00DgK00000SyJYm) · Agentforce Developer Edition*

> How to read this: **plain paragraphs are what you say**; *italic brackets are what you click/do*. This is the native Salesforce prototype — everything runs inside your org (Apex + LWC + Agentforce + native delivery), no local servers.

---

## Build journey — everything Salesforce-specific, in order

Nothing here is a mockup — every item below is deployed and verified live against `healthdev`. In the order it was actually built:

1. **Core scan + delivery** — ported the Python scoring engine to Apex (`HealthScanService`), exposed it as an `@InvocableMethod` (`HealthScanAction`) so both Agentforce and Flow can call the identical logic, and wired native delivery (`HealthAlertDispatcher`): Custom Notification (bell/mobile), Email, Slack (Queueable + Named Credential).
2. **Agentforce agent, built and activated** — a real Subagent ("Customer Health") wired to the invocable action, verified via Conversation Preview trace (prompt → subagent selected → action launched with real Apex I/O → correct reply).
3. **Actor-model fix + real automation** — resolved a design ambiguity (why did one admin's console show 3 unrelated example customers?) by splitting the console into **My Org** (single-tenant, what a real customer sees) vs **Portfolio** (the vendor's own internal cross-customer view). In the same pass, replaced manual-only scanning with real automation: `Health_Monitor_Config__mdt` (Custom Metadata) holds each org's own settings, and `HealthScanSchedule` (`System.schedule`) re-reads that config on every run — no redeploy needed to change cadence or channels.
4. **Full routing matrix** — `Health_Routing_Rule__c` (a List Custom Setting, not CMDT, because it needs live click-to-save writes) plus `HealthRoutingService`, so every (category × severity) finding routes to only the channels an admin actually wants, with 3 selectable presets.
5. **Slack delivery bug, found and fixed** — a permission set was missing External Credential Principal Access, so callouts threw but the async job still reported `Completed` (it silently swallows its own exceptions by design). Root-caused via a synchronous callout bypass; fixed via the correct (hyphenated) principal grant format.
6. **Real Approve/Reject guardrails** — `Health_Approval__c` (a Custom Object with a real audit trail) plus `HealthApprovalService`, embedded in My Org. Deliberately *not* Slack buttons — a blind one-click chat approval has no evidence or audit trail at decision time; this makes the approver open the system of record instead.
7. **Manual-scan dispatch bug, found and fixed** — "Run Scan Now" was scanning and syncing approvals but never actually dispatching to any channel (a leftover "preview only" design choice). Fixed so manual and scheduled runs share the identical pipeline.
8. **Generic webhook channel + full SLDS UX pass** — one config-driven `GenericWebhookNotifier` reaches any destination that takes a JSON POST (Teams, PagerDuty, ServiceNow, a SIEM) via a Named Credential; all three LWCs rebuilt with real SLDS/Lightning base components instead of ad-hoc CSS.
9. **UX critique fixes + self-service "Other Apps"** — added a Recent Decisions history so Approve/Reject has a visible "what happens next"; redesigned the routing matrix into a real permissions grid; fixed a labeling collision that made a config-level switch look like the automation schedule state; and shipped a genuinely self-service "Other Apps" channel manager (`Health_Channel__c` + `HealthChannelService` + `healthChannels` LWC) — an admin adds any webhook URL from the UI, no Setup trip, no Apex, no deploy.

Current state: **49/49 tests pass, 87% org-wide coverage**, all four consoles (My Org config, routing matrix, approvals, other apps) verified live in the org, not just in tests. The routing matrix gates **all three** channels (Slack, email, bell), not just email; with no rules seeded it falls back to sending everything, so a fresh install is never silently muted.

---

## The actor model (read this before you demo)

This package is built the way real Salesforce security/health vendors ship (AppOmni, Own Company, Odaseva, Salesforce's own Security Center): **installed once inside each customer's own org**, watching *that org only*. There is no cross-customer visibility inside an install — that would be a data-isolation violation. The console reflects this with **two tabs, not a dropdown pretending to be one screen**:

| Tab | Audience | What it shows |
|---|---|---|
| **My Org** | The customer's own admin, after installing this package in their org | Only their own org — no other customer, ever. Config + automation live here. |
| **Portfolio — Internal (Customer Success)** | The *vendor's* own internal CS/ops team, in the vendor's *own* separate system | Cross-customer comparison (GreenField / RedAlert / BigCo) — a customer never sees this. |

## What's deployed (already live in your org)

| Component | What it is |
|---|---|
| **Customer Health** app + tab (`customerHealthConsole` LWC, two tabs) | **My Org** (`healthMyOrg`) — single-tenant, config + automation. **Portfolio** (`healthAdmin`, unchanged) — the vendor's internal cross-customer view. |
| **Customer Health Setup** page (`customerHealthAgentSetup` LWC, its own tab) | The admin-friendly front end over the config metadata — a product-style hero (Status · Last Scan · Health Score · Monitoring Mode · Channels · Automation, with Run Scan Now / Save) over seven sections: Monitoring, Health Profile, Detection Categories, Notification Channels, Routing, Guardrails. **Save writes `Health_Monitor_Config__mdt` for real, via the Metadata API** — admins never open Custom Metadata Types by hand. |
| **Health_Monitor_Config\_\_mdt** (Custom Metadata Type) | This org's own settings: monitoring on/off, scan mode, cadence, health profile, per-category detection, which channels fire, alert email, guardrail tier. Edited from the Setup page above; the scheduled job + Agentforce action read it unchanged. |
| **HealthMonitoringAdmin** (Apex) | My Org's backend: read config, run a manual scan (which now dispatches to every enabled channel, not just previews), turn automation on/off (real `System.schedule`) |
| **HealthOrgScanService** (Apex) | **The real live scan of THIS org** — `scanThisOrg()` runs live SOQL + OrgLimits (never-logged/dormant users, standalone Modify-All permission sets, API/storage headroom). Powers My Org + the scheduled job. This is why Run Scan Now shows your real org name + real findings. |
| **HealthScanService** (Apex) | Your Python scoring engine, ported. 4 weighted categories + the deterministic **Portfolio** personas (RedAlert/BigCo/GreenField) |
| **HealthScanAction** (`@InvocableMethod`) | The single action an **Agentforce agent** and a **Flow** both call |
| **HealthAlertDispatcher** | Native delivery: Custom Notification + Email + Slack + **generic Webhook** — gated by config, only fires the channels the admin enabled |
| **GenericWebhookNotifier** (Apex) | The org-wide "other apps" channel driven by config — points at whichever Named Credential `Webhook_Credential_Name__c` names. Same code path as Slack. |
| **Health_Channel__c** (Custom Object) + **HealthChannelService** (Apex) + **healthChannels** (LWC) | **Self-service "Other Apps."** An admin adds Teams/PagerDuty/ServiceNow/a SIEM/webhook.site from a real UI in My Org — no Setup trip, no Apex, no deploy. Save inserts a row; Test fires a real synchronous callout and shows the actual HTTP result; every enabled row gets every scan report via `CustomChannelNotifier`. The one honest platform limit: a brand-new domain needs a one-time Remote Site Setting (or Named Credential) — every outbound Apex callout target must be pre-authorized, that's a hard Salesforce security boundary, not a design choice. `webhook.site` and PagerDuty's API domain ship pre-authorized for zero-setup demos; Test surfaces the exact fix if a domain isn't authorized yet instead of failing silently. |
| **HealthScanSchedule** (Schedulable) | **The real automation.** Re-reads the config on every run — flip monitoring off, or change channels, and it takes effect on the next run with no redeploy. This is also the scale answer: you deliberately DON'T centralize (one vendor org orchestrating every customer would blow the 100-scheduled-job-per-org cap immediately). Instead each install runs one lightweight config-driven job in its own org — it scales as N independent, isolated installs, not one orchestrator fighting a platform limit. |
| **Health_Routing_Rule\_\_c** (List Custom Setting, not CMDT) | The routing matrix — category x severity -> which channels a finding reaches. Deliberately a *Custom Setting*, not Custom Metadata: the matrix needs live click-to-save writes from My Org, and CMDT can't take runtime DML. |
| **HealthRoutingService** (Apex) | Matrix CRUD (`getMatrix`/`saveRule`) + 3 presets (`sensible`/`security-first`/`minimal`). `HealthAlertDispatcher` now asks it, per finding, "does this route to Slack/Email/Notification?" instead of one global severity floor. |
| **Health_Approval__c** (Custom Object) | **The real Tier-2 guardrail.** A finding that's reversible-but-consequential (e.g. "deactivate this dormant admin") never executes and never approves via a Slack button — it becomes a record here, sitting in My Org until a named human decides. Has a real audit trail: `Decided_By__c`, `Decided_Date__c`. |
| **HealthApprovalService** (Apex) | `syncApprovals()` (called by every scan, manual or scheduled — creates one approval per Tier-2 finding, deduped), `decide()` (Approve/Reject, records who and when), and `getRecentDecisions()` — the "what happened next" half of the journey: the last 10 decided approvals (who, what, when), shown right below Pending Approvals in the same component. |
| **Customer_Health_Alert** Custom Notification Type | The in-app/mobile bell channel |

**My Org — a REAL live scan of this org (verified live):** `HealthOrgScanService.scanThisOrg()` runs live SOQL + OrgLimits against **Customer Health Platform ORG (00DgK00000SyJYm)** → **98/A · HEALTHY**, one real finding: *"6 active users have never logged in."* This is the actual org, not a mock — the proof the scan really ran here. (A healthy org scores high; the dramatic story lives in the Portfolio segments below.)

**Portfolio segments (illustrative mock personas — Portfolio tab + the Agentforce agent):**

| Segment | Score | Grade | Status | Findings |
|---|---|---|---|---|
| GreenField Industries | **100.0** | A | HEALTHY | 0 |
| **RedAlert Corp** | **12.5** | **F** | **CRITICAL** | 7 crit · 12 warn · 2 info |
| BigCo Enterprises | **47.9** | D | CRITICAL | 3 crit · 6 warn · 2 info |

Tests: **60/60 pass, 89% org-wide coverage.**

---

## One-time setup BEFORE you demo (≈15 min)

### A. Email deliverability (30 sec — required for email to actually arrive)
Setup → Quick Find → **Deliverability** → **Access to Send Email = All email** → Save. (New DE often defaults to "System email only," which silently drops Apex email.)

### B. Slack (optional, ≈3 min — only if you want live Slack in-org)
You already have your webhook URL. Store it so the secret lives in the org, not code:
1. Setup → **Named Credentials** → **External Credentials** → New: Label `Slack Webhook Ext Cred`, Auth Protocol **No Authentication** → Save → add a **Principal** named `SlackWebhook`.
2. Setup → **Named Credentials** → New: Label **Slack_Webhook**, URL = your **full** Slack incoming-webhook URL (the `https://hooks.slack.com/services/…` one from your `../ui/demo.env`), link the External Credential, **uncheck "Generate Authorization Header"** → Save.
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

### Beat 1 · Setup — *App Launcher → Customer Health → "Customer Health Setup" tab* — configure it like a product
*[Open the Customer Health Setup tab. Let the hero header land first.]*
> "Before the agent does anything, someone configures it — and I wanted that to feel like a product, not a settings dump. Up top is a live status hero: the agent's active, this org last scored 98/A, it's monitoring on a schedule *plus* events, these channels are wired, and here's the automation posture — Tier 1 automatic, Tier 2 needs a human."
*[Scroll the seven sections: Monitoring, Health Profile, Detection Categories, Notification Channels, Routing, Guardrails.]*
> "Everything an admin would tune, in plain language: enable monitoring, scheduled vs event-driven, how often, which detection categories even run, where alerts land, the minimum severity, and how much autonomy the agent gets. Toggle a channel and the hero updates instantly."
*[Toggle a Detection Category off (or change the frequency), then click Save.]*
> "Here's the part I'm proud of. Save doesn't write to some shadow table — it writes the actual Custom Metadata record, `Health_Monitor_Config__mdt`, through the **Metadata API**. Custom Metadata can't take normal DML at runtime, so the platform-correct way is an async metadata deploy — which is exactly what this does, in a `@future` so it doesn't collide with the setting writes. The admin never opens Setup → Custom Metadata Types by hand. And nothing downstream changed: the scheduled job and the Agentforce action still read that same metadata — this page just became the friendly way to edit it."
*[Optional proof: Setup → Custom Metadata Types → Health Monitor Config → the value changed a few seconds after Save.]*

### Beat 2 · My Org — *switch to the "Customer Health" console tab → "My Org"* — the automation answer
*[Open the console tab. Land on "My Org" — no dropdown, deliberately.]*
> "This is what ships when a customer installs the package in their own org. No dropdown, no other customer visible — just this org. Policy lives in the Setup page I just showed; this tab is the operational cockpit — run a scan, see findings, manage the live schedule and channels."
*[Click "Run Scan Now" — a REAL live scan of THIS org. Header shows "Customer Health Platform ORG", ~98/A/HEALTHY, and the real finding "6 active users have never logged in."]*
> "And to be clear — this isn't a canned demo number. Run Scan Now just ran live SOQL against *this* org: it's the real org name, the real Org ID, and a real finding — six active users who've never logged in, holding licenses. My org's healthy, so it scores an A; the dramatic at-risk examples are the Portfolio segments I'll show next. 'Manual' also doesn't mean 'preview only' — it runs the exact same pipeline the automation does. Check your Slack, your inbox —"
*[Switch to the Slack tab / Gmail — a fresh message just landed.]*
> "— that just fired for real, because I clicked a button. The whole point of headless is I shouldn't *need* to click it."
*[Point at the two status badges: "Config: Monitoring Allowed/Blocked" and the automation badge below it.]*
> "Two different switches, deliberately labeled apart, because conflating them was the single most confusing thing about an earlier version of this screen. The top one is whether a schedule *exists* — right now it doesn't. The one below is a config-level kill switch that gates whatever *does* run. They're independent on purpose: you can have monitoring allowed but nothing scheduled, or a schedule that's currently blocked."
*[Pick a frequency (Hourly / Every 6h / Every 12h / Daily / Weekly), then click "Enable Automated Monitoring."]*
> "I pick the cadence — hourly, every six hours, daily, weekly — and one click calls `System.schedule` for real; the status updates immediately to show the frequency and next fire time. Change the frequency later and it reschedules the same job — no duplicates. And this exact control also lives on the Portfolio tab: there's one org-level scheduled job, so setting the frequency in either place is consistent everywhere."
*[Scroll down to Event Routing.]*
> "Not every finding should go everywhere. This is the routing matrix, redesigned as a real permissions grid: one card per category, one row per severity, one labeled toggle column per channel — and a live 'N of 9 routed' badge on each category so you can answer 'what's enabled for Security' by reading three rows, not decoding icon states."
*[Click a toggle, e.g. Performance/Warning → Email.]*
> "— that's a live write, straight to a Custom Setting, no page refresh. This is deliberately *not* the same storage as the rest of my config — Custom Metadata can't take runtime writes, so this piece uses a List Custom Setting instead. Same platform, right tool for each job."
*[Scroll to Other Apps at the bottom.]*
> "And the config surface itself is self-service. Slack, Email, and Notification live in Custom Metadata — native Setup, no code. But 'what if I want Teams, or PagerDuty, or our own SIEM?' — that's this: click Add Channel, paste a webhook URL, click Test, get a real HTTP result back. No Apex, no deploy, no Setup trip for a customer's own admin."
*[Switch to Setup → Scheduled Jobs (or Apex Classes → Scheduled Jobs) — show "Health Monitor - Automated," State: Waiting, next fire time tomorrow 6 AM.]*
> "That's a real, native Salesforce scheduled job, reading this org's own config every single time it runs. If I flip monitoring off in Setup right now, the next run just skips — no redeploy, no code change. This is genuinely headless from this point forward."

### Beat 3 · Portfolio — *click the "Portfolio — Internal (Customer Success)" tab*
*[Click the second tab. Explicitly name the audience shift.]*
> "Switching audiences — this tab is *not* something a customer ever sees. This is our own internal Customer Success view, across every customer we monitor."
*[Point at the dropdown: GreenField 100/A, RedAlert 12.5/F, BigCo 47.9/D.]*
> "Same detection engine, three different customers, three different verdicts — because health means something different per segment. A retailer's 94 would get someone at a bank fired."
*[Click "Push findings now."]*
> "And I can still trigger a push manually from here — say, ahead of a renewal call."
*[Point to the bell 🔔 in the top nav — a Custom Notification appears. Then show your inbox — the email digest arrives.]*
> "A native Salesforce notification just hit the bell and mobile. An email digest landed in the inbox. That's the whole thesis — the value arrived without anyone logging in to look for it. The difference from Beat 2: that push was manual, from an internal ops view. What I just showed you in My Org happens **automatically**, forever, for the customer, without either of us touching it again."

### Beat 4 · The agent — *Agentforce* — ✅ verified live
*[Open Agent Builder → Customer Health Agent → Conversation Preview. The left "This Subagent's Actions" trace panel shows the reasoning if you expand it — a great visual: Subagent Selected → Reasoning: Action Selection → Action Launched → Input/Output JSON.]*
> "Now the reasoning layer. This is a real Agentforce agent. I'll just ask it —"
*[Type: **"Run a health scan for RedAlert Corp."**]*
> "— and watch the trace: it selects the Customer Health subagent, decides to call my action, launches it with `{orgPersona: RedAlert}`, and gets back real JSON from my Apex — score 12.5, status CRITICAL. Then it reports: twelve and a half, an F, seven critical findings, and it tells me an alert was sent — because I told it to say that when status is CRITICAL. The agent is the brain; the action is the hands; and notice the honest architecture — Agentforce doesn't wake itself up, it's *invoked*. The cadence lives in a scheduled Apex job."
*[Then ask: **"Scan my org."**]*
> "And it isn't limited to the sample segments — ask it about *this* org and the same action runs a real live scan: Customer Health Platform ORG, ninety-eight, an A, healthy. Same invocable action, two modes — a live scan of the installed org, or any Portfolio segment."

> **Agentforce Builder note:** the action's input now says *leave the org blank for "scan my org"*. If the Conversation Preview still asks "which org?", the action's cached snapshot is stale — either **refresh / remove+re-add** the *Run Customer Health Scan* action on the subagent, or add a Subagent **instruction**: *"When the user asks to scan 'my org' or 'this org', call Run Customer Health Scan with the org left blank — do not ask which org."* Until then, just answer **"my org"** and it runs the real scan.

### Beat 5 · Trust + cadence — *scroll My Org back up to Pending Approvals*
> "Every action is scoped to blast radius. And I'll be precise about what 'action' means today: the prototype's action is **notify + record a governed decision** — the state-changing remediation is the deliberate next layer, not something I'd fake against synthetic data. Tier 1 — zero risk, like flagging a finding — recorded and pushed, no human needed. Tier 2 — reversible but needs context, like deactivating a dormant admin —"
*[Point at the Pending Approvals section — these are THIS org's real Tier-2 findings from the live scan, e.g. "6 active users have never logged in." (Only this org's approvals show here — Portfolio/agent persona scans never leak in.)]*
> "— it proposes and waits for a human. Deliberately not a Slack button — Slack can't verify who clicked it or show full evidence first. This is a real Salesforce record; approving or rejecting is recorded with my name and the exact timestamp. And note these are *my* org's real findings — a healthy org has few, which is the honest picture; the dramatic at-risk examples live in the Portfolio segments."
*[Click Approve on one. It disappears from Pending, and immediately reappears in Recent Decisions below with your name and timestamp.]*
> "That's the other half of the journey people usually don't show: it's not just 'click approve and it vanishes' — the decision is recorded, and Recent Decisions is exactly that audit trail, right in the same view. Tier 3 — irreversible, like an org-wide sharing change — it only recommends, no record at all, just a message to a human with full context. And the cadence — that 'Health Monitor - Automated' job in Setup — runs every morning before the admin's first coffee, whether anyone's watching or not, re-checking its own config and creating fresh approvals every time so nothing depends on someone remembering to click a button first."

### Beat 6 · Scale + close — *talk*
> "This is one org. Here's the part that isn't obvious: the tempting design — one central vendor org orchestrating every customer's scan — dies immediately on Salesforce's 100-scheduled-job-per-org cap. So the architecture is the opposite: install in each customer's own org, where one lightweight job reads its own config and acts only if it's due. It scales as fifty thousand independent, isolated installs — not one orchestrator fighting a limit. Each scans on a jittered schedule inside its own API budget, so we never burn a customer's quota. The per-segment weights become profiles applied at onboarding. And the close is the whole point: we didn't build a better dashboard for a problem nobody had. We built the thing that means you never needed one — and it already ran, in this org, while we were talking about it."

---

## If it fights back
- **Email didn't arrive** → Deliverability isn't "All email" (setup step A). The bell notification still fired — lead with that.
- **Slack silent** → Named Credential not set (step B). Bell + email still work; say "Slack's a Named-Credential config step" and move on.
- **Agent errors / Agentforce unavailable** → switch to the Flow that calls the same action, or just run the scan from the console (Beat 2). The action is identical.
- **LWC slow to load** → refresh; it calls Apex live.
- **"Enable Automated Monitoring" seems to do nothing visible** → it's idempotent and silent-success by design; the proof is in Setup → Scheduled Jobs, not the button itself. Always have that tab pre-opened in a second browser tab before the demo.
- **Automation was already ON from a prior run** → that's fine, even better — say "it's already running, see the next-fire time" instead of re-clicking Enable.

## Command reference (from `salesforce-app/`)
```bash
sf org open --target-org healthdev --path lightning/app/Customer_Health   # open the app
sf apex run --file scripts/run-scan.apex --target-org healthdev           # scan + dispatch (RedAlert)
sf apex run test --test-level RunLocalTests --code-coverage --wait 5 --target-org healthdev
sf data query --query "SELECT CronJobDetail.Name, NextFireTime, State FROM CronTrigger WHERE CronJobDetail.Name = 'Health Monitor - Automated'" --target-org healthdev
sf project deploy start --source-dir force-app --target-org healthdev      # redeploy after edits
```

## Q&A you'll get
- **"Is this scanning a real org?"** — "The scoring, delivery, scheduling, agent, and UI are all real Salesforce mechanics running in this org. The scanned *dataset* is deterministic mock personas modeled on real metadata shapes — swapping that for live Tooling/Metadata API queries is the productionization step, not the prototype."
- **"Why Agentforce and not just Apex?"** — "Apex is the deterministic engine. Agentforce adds the natural-language layer and the planner that decides when to act — and it's governed by the Einstein Trust Layer. But I kept the action reusable, so a Flow drives the exact same logic if a customer isn't on Agentforce."
- **"Wait — is RedAlert Corp a customer, or is it your own org with a weird name?"** — "It's a hypothetical *customer* of ours — a company that installed this package in their own org. GreenField and BigCo are two other, completely separate customers. RedAlert's admin never sees BigCo's data — that's why there are two tabs: My Org, which is single-tenant and is what actually ships; and Portfolio, our own internal Customer Success view across customers, which a customer never sees."
- **"How does an admin turn this on without knowing Apex?"** — "Two ways, both native. For settings — cadence, channels, thresholds — Setup's own Custom Metadata Types editor, zero code. For automation, one button in the My Org console that calls `System.schedule` under the hood — I can show you the real job it creates in Setup → Scheduled Jobs. No anonymous Apex, no developer required, ever."
- **"You said this scales to 50,000 orgs — how, mechanically?"** — "By NOT centralizing. If one vendor org tried to orchestrate every customer's scan, you'd hit Salesforce's 100-scheduled-job-per-org cap at customer 101. So the package installs into each customer's own org, where a single lightweight job reads its own config and acts only if it's due. It scales as N independent, isolated installs — each in its own API budget, on a jittered schedule — not one orchestrator fighting a platform limit."
- **"How do you measure success when there's no UI to instrument?"** — "You can't count logins or time-on-screen — that's the point — so I'd split it. Outcome metrics: is the org's health score trending up, time-to-acknowledge a critical, % of criticals resolved in SLA, repeat-finding rate. Adoption metrics: % of orgs that leave automation enabled (the real trust signal), click-through on the deep links we push, ratio of actions approved vs. only recommended, and retention/expansion of monitored orgs. I already capture the raw material for the decision metrics for free — `Health_Approval__c` records who decided what and when, so decision throughput and time-to-decision fall straight out. And the anti-fatigue guardrail is a metric too: mute/unsubscribe rate. There's a live **Metrics tab** in the console showing all of this — but I'm clear it's a reference view; the next answer is how I'd instrument it for real."
- **"And how would you actually instrument that — what analytics tooling?"** — "Event-based, and I'd dogfood Salesforce's own stack. Every meaningful moment already has a hook in the Apex — a completed scan, a detected/resolved finding, a dispatched alert, a CTA click, an approval decision, automation toggled on/off. Each emits a **Platform Event** (`Health_Telemetry__e`) that streams into **Data Cloud**, visualized in **CRM Analytics** — the native analytics, formerly Tableau CRM / Einstein Analytics — and **Tableau**, which Salesforce owns. Platform-level signals like API-limit usage come from **Shield Event Monitoring**. If a team prefers product analytics, the identical events POST to **Mixpanel, Amplitude, or Segment** through the same webhook + Named Credential channel we already built — no new integration surface. So MTTA, decision rate, and score-trend aren't computed on the fly in production; they're aggregations over that event stream. The full event catalog with each code hook is in PROJECT_GUIDE.md."
- **"But how does the *customer* measure success — not you, the vendor?"** — "Different audience, and the answer has to stay headless: the customer admin never opens a metrics dashboard, or I've rebuilt the thing I set out to kill. Their metric is *their* org's health trend and risk reduction — score climbing 47→68 over a quarter, criticals down, MFA at 100%, issues caught before they became incidents, licenses reclaimed — and it's **pushed** to them, same as the findings. Every scan delivers the top-line score; the email now leads with a `YOUR HEALTH SCORECARD` block; and the trend form — score delta, resolved/new/recurring, '0 incidents this month' — is the productionization step once I persist scan history. My Org is there if they want to dig in, but they never have to. The internal Metrics tab is *my* fleet view; the customer's scorecard is theirs, delivered."
- **"Why is the routing matrix a Custom Setting and not Custom Metadata like the rest of your config?"** — "Custom Metadata is deploy-time-ish — you edit it via Setup's own page, but Apex can't write to it at runtime, only read it. The routing matrix needs the opposite: a click-to-save grid, live, from the console. Custom Settings support normal DML `upsert`, so that's the one piece of config that's genuinely interactive. Same platform, I picked the storage type that matches how each piece actually gets edited."
- **"Why don't your Slack messages have Approve/Reject buttons?"** — "A plain Incoming Webhook is one-way — Salesforce to Slack, no callback. Real interactive buttons need a whole different integration: a Slack App with Interactivity enabled, a public HTTPS endpoint Slack calls back to, signature verification. That's a bigger build than an incoming webhook, and honestly I don't think it's the *better* design here — approving 'deactivate this admin' with one blind click in a chat message has no evidence, no context, no audit trail at the moment of decision. I made the approver open the system of record instead. Slack tells you something needs attention; Salesforce is where you actually decide, with full findings in front of you and your name attached to the outcome. And I bridged the gap the honest way: every Slack message and email now carries a one-click **CTA deep link** straight into the Customer Health console, so it's one tap from 'something needs attention' to the approval screen — the notification pushes you there, the decision happens where it should."
- **"Where does an admin configure this?"** — "A managed-package app — the same pattern Salesforce ships Backup and Security Center with — driving native primitives (Scheduled Flow/Apex, Named Credentials, Custom Notifications) with Agentforce as the brain. No single native Setup node owns cross-signal, push-first, action-taking health monitoring — that's the wedge."
- **"You've got Slack and Email — what about Teams, PagerDuty, ServiceNow, a SIEM?"** — "Other Apps, in My Org — a real self-service UI. Every one of those tools accepts a plain JSON POST to a URL, so there's one shape and one Apex path (`HealthChannelService` / `CustomChannelNotifier`) regardless of destination. An admin clicks Add Channel, pastes the URL, clicks Test, and gets a real result back — no Apex, no Setup trip, no deploy." *(To demo live: Add Channel with a webhook.site URL — that domain ships pre-authorized — click Test, and watch a real 2xx come back.)*
- **"So the admin gets the same 7-critical email every morning forever — isn't that fatigue?"** — "Correct call-out, and it's the next thing I'd build. Today the approval queue dedupes (a decided finding never re-nags), but the digest itself doesn't diff yet. The fix is state-diffing: alert only on new/changed/resolved findings, send a full digest weekly, and give each finding snooze / acknowledge / accept-risk. Notification restraint is what earns a push-first product the right to keep pushing — so it's a P1, not a nice-to-have."
- **"Who gets alerted — what if it's one admin who then leaves?"** — "Right now it targets the enabling user's bell and one configured email — fine for the prototype, wrong for an enterprise. Production: the recipient is a group/queue or on-call rotation, optionally a per-category owner (security findings to the security team). Alerting a single human — possibly the dormant admin you're flagging — is exactly the fragility the product exists to catch."
- **"To actually remediate, doesn't the agent need god-mode — isn't that its own risk?"** — "Yes, and that's the sharpest trust question. The answer is least privilege + human-in-the-loop: the agent runs with a scoped permission set, not Modify-All-Data; consequential actions don't execute on the agent's authority — they're proposed and a named human's context executes them; and every command is audit-logged. A permanent super-privileged automation account would be the anti-pattern the product is meant to detect."
- **"Does approving actually deactivate the user today?"** — "No — and I want to be exact about that. Approve records the governed decision with a name and timestamp; it does not mutate the org. Wiring 'Approved' to a scoped remediation action (with before-state captured for rollback) is the deliberate next layer. I didn't fire destructive changes against synthetic findings — drawing that line on purpose is the point, not a gap."
- **"Why can't an admin just paste any URL and have it work immediately?"** — "Hard Salesforce platform boundary, not a design gap: Apex can't call out to a domain unless it's pre-authorized via a Remote Site Setting or Named Credential — otherwise any compromised Apex could exfiltrate data to an arbitrary attacker URL. This package pre-authorizes the common, verifiable demo destinations — webhook.site, PagerDuty's API domain. A genuinely new domain — a specific customer's Teams tenant or ServiceNow instance — needs exactly one admin step, Setup → Remote Site Settings → New, and the Test button tells the admin precisely that if it's missing, instead of failing silently. Creating that Remote Site Setting *programmatically* at runtime is technically possible via the async Metadata API, but that's real complexity for a marginal UX win over one Setup click."
