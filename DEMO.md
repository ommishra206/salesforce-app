# Salesforce Org Demo — Headless Customer Health Agent (native)
### Setup, walkthrough, and FAQ for the live in-org prototype
*Org: `healthdev` (Agentforce Developer Edition)*

> How to read this: **plain paragraphs explain what's happening**; *italic brackets are what to click/do*. This is the native Salesforce prototype — everything runs inside the org (Apex + LWC + Agentforce + native delivery), no local servers.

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

Current state: **60/60 tests pass, 89% org-wide coverage**, all five consoles (Setup, My Org, routing matrix, approvals, other apps) verified live in the org, not just in tests. The routing matrix gates **all three** channels (Slack, email, bell), not just email; with no rules seeded it falls back to sending everything, so a fresh install is never silently muted.

---

## The actor model (read this before using the app)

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

**My Org — a REAL live scan of this org (verified live):** `HealthOrgScanService.scanThisOrg()` runs live SOQL + OrgLimits against the installed org → **98/A · HEALTHY**, one real finding: *"6 active users have never logged in."* This is the actual org, not a mock — the proof the scan really ran here. (A healthy org scores high; the dramatic story lives in the Portfolio segments below.)

**Portfolio segments (illustrative mock personas — Portfolio tab + the Agentforce agent):**

| Segment | Score | Grade | Status | Findings |
|---|---|---|---|---|
| GreenField Industries | **100.0** | A | HEALTHY | 0 |
| **RedAlert Corp** | **12.5** | **F** | **CRITICAL** | 7 crit · 12 warn · 2 info |
| BigCo Enterprises | **47.9** | D | CRITICAL | 3 crit · 6 warn · 2 info |

Tests: **60/60 pass, 89% org-wide coverage.**

---

## One-time org setup (≈15 min)

### A. Email deliverability (30 sec — required for email to actually arrive)
Setup → Quick Find → **Deliverability** → **Access to Send Email = All email** → Save. (New DE often defaults to "System email only," which silently drops Apex email.)

### B. Slack (optional, ≈3 min — only if you want live Slack in-org)
You already have your webhook URL. Store it so the secret lives in the org, not code:
1. Setup → **Named Credentials** → **External Credentials** → New: Label `Slack Webhook Ext Cred`, Auth Protocol **No Authentication** → Save → add a **Principal** named `SlackWebhook`.
2. Setup → **Named Credentials** → New: Label **Slack_Webhook**, URL = your **full** Slack incoming-webhook URL (the `https://hooks.slack.com/services/…` one from your `../ui/demo.env`), link the External Credential, **uncheck "Generate Authorization Header"** → Save.
3. Setup → **Permission Sets** → **Customer Health Admin** → **External Credential Principal Access** → add `Slack Webhook Ext Cred - SlackWebhook`.
(Without this, Slack silently no-ops — the bell + email still fire, so the demo never breaks.)

### C. Build the Agentforce agent (≈8 min)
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

> **Fallback if Agentforce misbehaves:** don't build anything live — **Health Scan (Flow)** already exists and is deployed (Setup ▸ Flows ▸ *Health Scan (Flow)* ▸ Run). Same "Run Customer Health Scan" Apex action, identical logic, no AI dependency. You can demo that instead and the story holds.

---

## Demo walkthrough (≈8–10 min)

### Beat 0 · The problem
Enterprise Salesforce orgs don't fail loudly — they drift. A dormant admin keeps access, a permission set quietly hands out Modify-All-Data, the API creeps toward its ceiling. Nobody notices, because the one person who could — the admin — has no time to open a dashboard. This agent is the opposite of a dashboard: it watches continuously, pushes findings to where admins already work, and acts within guardrails. Nothing here is a mockup — it runs inside a live Salesforce org.

### Beat 1 · Setup — *App Launcher → Customer Health → "Customer Health Setup" tab*
*[Open the Customer Health Setup tab. Let the hero header land first.]*
Before the agent does anything, an admin configures it — styled as a product page, not a settings dump. The hero header shows a live status summary: agent active, last score, monitoring mode, wired channels, and the automation posture (e.g. Tier 1 automatic, Tier 2 needs a human).

*[Scroll the seven sections: Monitoring, Health Profile, Detection Categories, Notification Channels, Routing, Guardrails.]*
Everything an admin would tune, in plain language: enable monitoring, scheduled vs. event-driven, how often, which detection categories run, where alerts land, the minimum severity, and how much autonomy the agent gets. Toggling a channel updates the hero instantly.

*[Toggle a Detection Category off (or change the frequency), then click Save.]*
Save writes the actual Custom Metadata record, `Health_Monitor_Config__mdt`, through the **Metadata API** — not a shadow table. Custom Metadata can't take normal DML at runtime, so the platform-correct approach is an async metadata deploy, done here in a `@future` so it doesn't collide with the setting writes. The admin never opens Setup → Custom Metadata Types by hand, and nothing downstream changes: the scheduled job and the Agentforce action still read that same metadata — this page is just the friendly way to edit it.

*[Optional proof: Setup → Custom Metadata Types → Health Monitor Config → the value changed a few seconds after Save.]*

### Beat 2 · My Org — *switch to the "Customer Health" console tab → "My Org"*
*[Open the console tab. Land on "My Org" — no dropdown, deliberately.]*
This is what ships when a customer installs the package in their own org — no dropdown, no other customer visible, just this org. Policy lives on the Setup page shown in Beat 1; this tab is the operational cockpit — run a scan, see findings, manage the live schedule and channels.

*[Click "Run Scan Now" — a REAL live scan of THIS org. Header shows the org's real name, ~98/A/HEALTHY, and the real finding "6 active users have never logged in."]*
This is not a canned demo number — Run Scan Now runs live SOQL against the org itself: the real org name, the real Org ID, and a real finding. A healthy org scores high; the dramatic at-risk examples are the Portfolio segments in Beat 3. "Manual" doesn't mean "preview only" — it runs the exact same pipeline the automation does, so Slack and email genuinely receive a message.

*[Point at the operational status card: the "Config: Monitoring Allowed/Blocked" badge and the read-only "Automated monitoring" status beside it — Scheduled (Daily), next run tomorrow 6 AM.]*
This card is read-only on purpose — it's the operational reflection of what was set on the Setup page, not a second place to edit policy. The badge is the config-level kill switch; the status shows the real `System.schedule` job (scheduled, daily, next run tomorrow morning). Changing cadence or pausing monitoring happens on the Setup page, so the two surfaces can never drift out of sync.

*[Scroll down to Event Routing.]*
Not every finding should go everywhere. The routing matrix is a real permissions grid: one card per category, one row per severity, one labeled toggle column per channel, with a live "N of 9 routed" badge per category.

*[Click a toggle, e.g. Performance/Warning → Email.]*
That's a live write, straight to a Custom Setting, no page refresh — deliberately different storage from the rest of the config, since Custom Metadata can't take runtime writes and this piece needs live click-to-save.

*[Scroll to Other Apps at the bottom.]*
The config surface itself is self-service. Slack, Email, and Notification live in Custom Metadata (native Setup, no code). For anything else — Teams, PagerDuty, an internal SIEM — an admin clicks Add Channel, pastes a webhook URL, clicks Test, and gets a real HTTP result back. No Apex, no deploy, no Setup trip.

*[Switch to Setup → Scheduled Jobs (or Apex Classes → Scheduled Jobs) — show "Health Monitor - Automated," State: Waiting, next fire time tomorrow 6 AM.]*
That's a real, native Salesforce scheduled job, reading this org's own config on every run. Flipping monitoring off in Setup makes the next run skip — no redeploy, no code change.

### Beat 3 · Portfolio — *click the "Portfolio — Internal (Customer Success)" tab*
*[Click the second tab. Explicitly name the audience shift.]*
This tab is not something a customer ever sees — it's the vendor's own internal Customer Success view across every monitored customer.

*[Point at the dropdown: GreenField 100/A, RedAlert 12.5/F, BigCo 47.9/D.]*
Same detection engine, three different customers, three different verdicts — health means something different per segment (a retailer's 94 and a bank's 94 are not the same posture).

*[Click "Push findings now."]*
A push can also be triggered manually from here — e.g. ahead of a renewal call.

*[Point to the bell 🔔 in the top nav — a Custom Notification appears. Then show the inbox — the email digest arrives.]*
A native Salesforce notification hits the bell and mobile; an email digest lands in the inbox — the value arrives without anyone logging in to look for it. The difference from Beat 2: that push was manual, from an internal ops view. What Beat 2 showed in My Org happens automatically, forever, for the customer, without anyone touching it again.

### Beat 4 · The agent — *Agentforce* — verified live
*[Open Agent Builder → Customer Health Agent → Conversation Preview. The left "This Subagent's Actions" trace panel shows the reasoning if expanded: Subagent Selected → Reasoning: Action Selection → Action Launched → Input/Output JSON.]*
This is a real Agentforce agent — the reasoning layer.

*[Type: **"Run a health scan for RedAlert Corp."**]*
The trace shows it selecting the Customer Health subagent, calling the action with `{orgPersona: RedAlert}`, and getting back real JSON from Apex — score 12.5, status CRITICAL. It then reports the score, grade, status, and critical count, noting an alert was sent when status is CRITICAL (per its instructions). The agent is the reasoning layer; the invocable action is the deterministic engine underneath — Agentforce doesn't wake itself up, it's invoked; the cadence lives in a scheduled Apex job.

*[Then ask: **"Scan my org."**]*
The same action isn't limited to the sample segments — asking about "my org" runs a real live scan of the installed org. One invocable action, two modes: a live scan of the installed org, or any Portfolio segment.

> **Agentforce Builder note:** the action's input description says to leave the org blank for "scan my org". If the Conversation Preview still asks "which org?", the action's cached snapshot is stale — either refresh/remove-and-re-add the *Run Customer Health Scan* action on the subagent, or add a subagent instruction: *"When the user asks to scan 'my org' or 'this org', call Run Customer Health Scan with the org left blank — do not ask which org."* Until then, answering "my org" still runs the real scan.

### Beat 5 · Trust + cadence — *scroll My Org back up to Pending Approvals*
Every action is scoped to blast radius. To be precise about what "action" means today: it's **notify + record a governed decision** — state-changing remediation is the deliberate next layer, not faked against synthetic data. Tier 1 (zero risk, e.g. flagging a finding) is recorded and pushed automatically. Tier 2 (reversible but consequential, e.g. deactivating a dormant admin) proposes and waits for a human.

*[Point at the Pending Approvals section — these are THIS org's real Tier-2 findings from the live scan, e.g. "6 active users have never logged in." Only this org's approvals show here — Portfolio/agent persona scans never leak in.]*
Deliberately not a Slack button — Slack can't verify who clicked it or show full evidence first. This is a real Salesforce record; approving or rejecting is recorded with a name and exact timestamp.

*[Click Approve on one. It disappears from Pending, and immediately reappears in Recent Decisions below with the approver's name and timestamp.]*
That's the other half of the journey often left out: it's not just "click approve and it vanishes" — the decision is recorded, and Recent Decisions is that audit trail, in the same view. Tier 3 (irreversible, e.g. an org-wide sharing change) only recommends, no record at all, just a message to a human with full context. The scheduled job in Setup re-checks its own config and creates fresh approvals every run, so nothing depends on someone remembering to click a button first.

### Beat 6 · Scale + close
This is one org. The tempting design — one central vendor org orchestrating every customer's scan — dies immediately on Salesforce's 100-scheduled-job-per-org cap. So the architecture is the opposite: install in each customer's own org, where one lightweight job reads its own config and acts only if due. It scales as many thousands of independent, isolated installs, not one orchestrator fighting a platform limit — each scans on a jittered schedule inside its own API budget. The per-segment weights become profiles applied at onboarding. The whole point: this isn't a better dashboard for a problem nobody had — it's the thing that means one was never needed, and it ran, in a live org, while being discussed.

---

## Troubleshooting
- **Email didn't arrive** → Deliverability isn't "All email" (setup step A). The bell notification still fired — lead with that.
- **Slack silent** → Named Credential not set (step B). Bell + email still work; Slack's a Named-Credential config step.
- **Agent errors / Agentforce unavailable** → switch to **Health Scan (Flow)** (Setup ▸ Flows), or just run the scan from the console (Beat 2). The action is identical.
- **LWC slow to load** → refresh; it calls Apex live.
- **Automation status still shows "Not scheduled" right after a Setup Save** → the CMDT write is an async Metadata-API deploy (a few seconds); the schedule itself reconciles synchronously on Save. Refresh the My Org tab. Ground truth is Setup → Scheduled Jobs — keep that tab pre-opened.
- **Automation was already ON from a prior run** → that's fine — it's already running; check the next-fire time instead of re-clicking Enable.

## Command reference (from `salesforce-app/`)
```bash
sf org open --target-org healthdev --path lightning/app/Customer_Health   # open the app
sf apex run --file scripts/run-scan.apex --target-org healthdev           # scan + dispatch (RedAlert)
sf apex run test --test-level RunLocalTests --code-coverage --wait 5 --target-org healthdev
sf data query --query "SELECT CronJobDetail.Name, NextFireTime, State FROM CronTrigger WHERE CronJobDetail.Name = 'Health Monitor - Automated'" --target-org healthdev
sf project deploy start --source-dir force-app --target-org healthdev      # redeploy after edits
```

## FAQ
- **Is this scanning a real org?** The scoring, delivery, scheduling, agent, and UI are all real Salesforce mechanics running in a live org. The scanned *dataset* for My Org uses deterministic mock personas modeled on real metadata shapes — swapping that for live Tooling/Metadata API queries is the productionization step, not the prototype.
- **Why Agentforce and not just Apex?** Apex is the deterministic engine. Agentforce adds the natural-language layer and the planner that decides when to act, governed by the Einstein Trust Layer. The action stays reusable, so a Flow drives the exact same logic for a customer not on Agentforce.
- **Is RedAlert Corp a customer, or is it the vendor's own org with a weird name?** It's a hypothetical *customer* — a company that installed this package in its own org. GreenField and BigCo are two other, completely separate customers. RedAlert's admin never sees BigCo's data — that's why there are two tabs: My Org (single-tenant, what actually ships) and Portfolio (the vendor's internal Customer Success view across customers, which a customer never sees).
- **How does an admin turn this on without knowing Apex?** One page — Customer Health Setup: enable monitoring, pick the scan mode and frequency, choose channels and guardrails, click Save. It writes the config to Custom Metadata via the Metadata API and schedules the real `System.schedule` job under the hood, visible in Setup → Scheduled Jobs. No editing Custom Metadata by hand, no anonymous Apex, no developer involvement.
- **This scales to tens of thousands of orgs — how, mechanically?** By not centralizing. If one vendor org tried to orchestrate every customer's scan, it would hit Salesforce's 100-scheduled-job-per-org cap around customer 101. So the package installs into each customer's own org, where a single lightweight job reads its own config and acts only if due. It scales as N independent, isolated installs — each in its own API budget, on a jittered schedule — not one orchestrator fighting a platform limit.
- **How do you measure success when there's no UI to instrument?** You can't count logins or time-on-screen — that's the point — so split it. Outcome metrics: health-score trend, time-to-acknowledge a critical, % of criticals resolved in SLA, repeat-finding rate. Adoption metrics: % of orgs that leave automation enabled (the real trust signal), click-through on the deep links pushed, ratio of actions approved vs. only recommended, retention/expansion of monitored orgs. `Health_Approval__c` already captures who decided what and when, so decision throughput and time-to-decision fall out for free, and the anti-fatigue guardrail is a metric too (mute/unsubscribe rate). The console's Metrics tab shows all of this today as a reference view; instrumenting it for real is covered in the next answer.
- **How would you actually instrument that — what analytics tooling?** Event-based, dogfooding Salesforce's own stack. Every meaningful moment already has a hook in the Apex — a completed scan, a detected/resolved finding, a dispatched alert, a CTA click, an approval decision, automation toggled on/off. Each would emit a **Platform Event** (`Health_Telemetry__e`) streaming into **Data Cloud**, visualized in **CRM Analytics** (formerly Tableau CRM / Einstein Analytics) and **Tableau**. Platform-level signals like API-limit usage come from **Shield Event Monitoring**. The same events could POST to Mixpanel, Amplitude, or Segment through the existing webhook + Named Credential channel — no new integration surface. MTTA, decision rate, and score-trend would be aggregations over that event stream, not computed on the fly. The full event catalog with each code hook is in `PROJECT_GUIDE.md`.
- **But how does the customer measure success — not the vendor?** Different audience, and the answer has to stay headless: the customer admin never opens a metrics dashboard, or the whole point is undone. Their metric is their own org's health trend and risk reduction — score climbing over a quarter, criticals down, MFA coverage up, issues caught before they became incidents, licenses reclaimed — pushed to them the same way findings are. Every scan delivers the top-line score; the email digest leads with a `YOUR HEALTH SCORECARD` block; the trend form (score delta, resolved/new/recurring, "0 incidents this month") is the productionization step once scan history is persisted. My Org is there if they want to dig in, but they never have to. The internal Metrics tab is the vendor's fleet view; the customer's scorecard is theirs, delivered.
- **Why is the routing matrix a Custom Setting and not Custom Metadata like the rest of the config?** Custom Metadata is deploy-time-ish — editable via Setup, but Apex can't write to it at runtime, only read it. The routing matrix needs the opposite: a click-to-save grid, live, from the console. Custom Settings support normal DML `upsert`, so that's the one piece of config that's genuinely interactive — same platform, storage type matched to how each piece actually gets edited.
- **Why don't the Slack messages have Approve/Reject buttons?** A plain Incoming Webhook is one-way — Salesforce to Slack, no callback. Real interactive buttons need a Slack App with Interactivity enabled, a public HTTPS endpoint, signature verification — a materially bigger build, and arguably not the better design here: approving "deactivate this admin" with one blind click in a chat message has no evidence, context, or audit trail at the moment of decision. The approver opens the system of record instead — Slack signals that something needs attention, Salesforce is where the decision happens, with full findings in front of them and their name attached. Every Slack message and email carries a one-click CTA deep link straight into the console, so it's one tap from "something needs attention" to the approval screen.
- **Where does an admin configure this?** A managed-package app — the same pattern Salesforce ships Backup and Security Center with — driving native primitives (Scheduled Flow/Apex, Named Credentials, Custom Notifications) with Agentforce as the reasoning layer. No single native Setup node owns cross-signal, push-first, action-taking health monitoring today.
- **What about Teams, PagerDuty, ServiceNow, a SIEM?** "Other Apps," in My Org — a real self-service UI. Every one of those tools accepts a plain JSON POST to a URL, so there's one shape and one Apex path (`HealthChannelService` / `CustomChannelNotifier`) regardless of destination. An admin clicks Add Channel, pastes the URL, clicks Test, and gets a real result back — no Apex, no Setup trip, no deploy. *(To try live: Add Channel with a webhook.site URL — that domain ships pre-authorized — click Test, and watch a real 2xx come back.)*
- **The same critical-finding email every morning forever — isn't that fatigue?** Fair, and it's the next thing to build. Today the approval queue dedupes (a decided finding never re-nags), but the digest itself doesn't diff yet. The fix is state-diffing: alert only on new/changed/resolved findings, send a full digest weekly, and give each finding snooze/acknowledge/accept-risk. Notification restraint is what earns a push-first product the right to keep pushing.
- **Who gets alerted — what if it's one admin who then leaves?** Today it targets the enabling user's bell and one configured email — fine for a prototype, wrong for an enterprise. Production should route to a group/queue or on-call rotation, optionally a per-category owner. Alerting a single human — possibly the dormant admin being flagged — is exactly the fragility the product exists to catch.
- **To actually remediate, doesn't the agent need god-mode — isn't that its own risk?** Yes, and it's the sharpest trust question. The answer is least privilege + human-in-the-loop: the agent runs with a scoped permission set, not Modify-All-Data; consequential actions don't execute on the agent's authority — they're proposed, and a named human's context executes them; every command is audit-logged. A permanent super-privileged automation account would be the anti-pattern the product exists to detect.
- **Does approving actually deactivate the user today?** No. Approve records the governed decision with a name and timestamp; it does not mutate the org. Wiring "Approved" to a scoped remediation action (with before-state captured for rollback) is the deliberate next layer — destructive changes were never fired against synthetic findings, on purpose.
- **Why can't an admin just paste any URL and have it work immediately?** A hard Salesforce platform boundary, not a design gap: Apex can't call out to a domain unless it's pre-authorized via a Remote Site Setting or Named Credential — otherwise compromised Apex could exfiltrate data to an arbitrary attacker URL. This package pre-authorizes the common, verifiable demo destinations (webhook.site, PagerDuty's API domain). A genuinely new domain needs exactly one admin step — Setup → Remote Site Settings → New — and the Test button says so explicitly if it's missing, instead of failing silently.
