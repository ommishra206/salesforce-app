# Design Spec — Customer Health Agent: Admin Configuration

**Product:** Headless Customer Health Agent for Salesforce
**Deliverable:** Talk-track + build-ready spec for the one-time admin configuration surface
**Accuracy basis:** Verified Fact Sheet (feature names/paths marked HIGH/MED/LOW; corrections applied)

---

## PART 1 — THE ANSWER: "Where does the admin configure this?"

### The one-sentence answer

> There is **no single native Setup node** that does all of this, and Agentforce is **not a scheduler**. The honest, defensible home is a **hybrid**: a **managed-package Lightning app** (installed from AppExchange, launched from the App Launcher) is the *configuration home* where the admin sets scope, cadence, channels, and guardrails; that config drives **native platform primitives** (Scheduled Flow / Apex Scheduler for the clock, Named Credentials + Flow HTTP Callout for outbound push, Custom Notifications / Slack action for delivery); and an **Agentforce agent** is the reasoning/action brain, invoked headlessly by the schedule — it does not wake itself up.

### The three layers (say this in the interview)

| Layer | What it does | What it's built on |
|---|---|---|
| **Brain** | Reasons over signals, scores health, chooses tiered action | **Agentforce** agent (Topics + Actions), invoked headlessly |
| **Clock + rails** | Fires the loop on cadence; authenticates and pushes findings out | **Native primitives**: Scheduled Flow / Apex Scheduler; Named Credentials + External Credentials; Flow HTTP Callout; Custom Notifications; Slack action; Event Relay |
| **Settings home** | The one screen an admin configures once | **Managed-package** Lightning app + Custom Metadata Types (CMDT); auth stored in Named Credentials |

### The honest crux (the thing an interviewer will test you on)

**An Agentforce agent is *invoked*, not self-scheduling.** There is no "run every 6 hours" toggle inside Agent Builder. Salesforce's own developer blog confirms headless agents "can be called without a human trigger… such as being called by an Apex trigger or a scheduled job as part of a background process" (developer.salesforce.com, *Build Headless Agents with the Agent API* — HIGH). So the cadence lives in **Flow/Apex/Platform Events**, and Agentforce supplies the LLM reasoning + action catalog. "Proactive / ambient / autonomous" are documented **patterns you assemble**, not a single switch (architect.salesforce.com, agentic-patterns — HIGH).

### Enablement path (corrected — do not quote "Salesforce Go")

1. **Setup → Quick Find → "Einstein Setup" → turn on Einstein** (HIGH — developer.salesforce.com org-setup)
2. **Setup → Quick Find → "Agentforce Agents" → toggle Agentforce on** (enable the Default Agent) (HIGH)
3. Build the agent in **Agentforce Studio → (New) Agentforce Builder**, reached from the **App Launcher** (HIGH — help.salesforce.com agent_builder_studio)

> Correction flagged in the fact sheet: "Setup → Salesforce Go → Agentforce Studio → Turn On" is **not** the canonical path. Salesforce Go is a real feature-discovery hub but not the reliable enable path.

### Option comparison

| | **A. Pure Agentforce + native primitives** | **B. Pure managed package (no Agentforce)** | **C. Hybrid (RECOMMENDED)** |
|---|---|---|---|
| Config home | Agent Builder + scattered Setup nodes | Package's own Lightning app + CMDT | **Package app is the home; drives primitives + agent** |
| Reasoning | Agentforce LLM | Hand-rolled Apex rules | Agentforce LLM |
| Admin console for scope/cadence/channels | **None** — Agent Builder is not a settings screen | Yes | Yes |
| "AI agent" positioning | Yes | **No** — forfeits Agentforce + Trust Layer story | Yes |
| Honesty risk | Overstates that Agentforce "monitors continuously" | Reinvents reasoning; weak PM narrative | Low — each claim maps to a real primitive |
| Verdict | Brain without a cockpit | Cockpit without the brain | **Brain + cockpit + honest rails** |

**Why hybrid wins, precedent-backed:** ISVs **cannot inject a node into Salesforce's native Setup security tree** — the App Launcher app + `Installed Packages → Configure` link + CMDT storage is *the* real pattern. Salesforce's own **Backup** (managed package, configured in its own "Configure Policy Defaults" tab) and **Security Center** (its own Lightning app from App Launcher) ship exactly this way (help.salesforce.com — HIGH). That's your defense: "I'm proposing the same packaging Salesforce uses for its own security/backup products."

### What we consume, not rebuild (positioning)

The agent reads existing native surfaces rather than re-deriving them, and **degrades gracefully** when licenses are absent: **Security Health Check** (0–100 score, `Setup → Security → Health Check`, free, on-demand only — HIGH), **Optimizer** (tech-debt/unused-resource analysis, monthly auto-run, free — HIGH), **EventLogFile / Real-Time Event Monitoring** (Shield-gated — HIGH), **Metadata/Tooling API**. Scoring rubric rationale = **Well-Architected** pillars *Trusted / Easy / Adaptable* (guidance framework, not a product — HIGH). The wedge these leave open — *continuous cross-signal scoring + push-to-where-admins-work + tiered action* — is exactly this agent.

---

## PART 2 — THE ADMIN CONFIG MODEL

The exact settings, grouped into six sections. Control type and one-line help text for each. Storage: CMDT-backed unless noted; secrets in Named/External Credentials.

### Section 1 — Agent Enablement & Identity

| Setting | Control | Help text |
|---|---|---|
| Agent status | Toggle (Off / Active) | Turns the headless monitoring loop on or off org-wide. |
| Agent (Agentforce) | Select (picks an active Agentforce agent by API name) | The Agentforce agent that reasons over findings and selects actions. |
| Run-as user | User lookup | Dedicated integration user the headless loop runs as; its permission set defines what the agent can see. |
| Environment | Select (Production / Sandbox) | Sandbox runs in dry-run mode: findings are logged, never delivered. |

### Section 2 — Monitoring Scope

| Setting | Control | Help text |
|---|---|---|
| Monitored domains | Multiselect (Security, Config Hygiene, Performance & Tech Debt, Unused Resources) | Which health categories the agent scans each run. |
| Signal sources | Multiselect w/ license badges (Health Check, Optimizer, Event Monitoring [Shield], Metadata API) | Data the agent reads; greyed out and skipped if the org lacks the license. |
| Segments | Multiselect (by business unit, profile, object, or record type) | Score health per segment instead of one org-wide number. |
| Baseline | Select (Salesforce Standard / Custom Health Check baseline) | Benchmark the security score is measured against. |
| Minimum severity to act | Select (Info / Low / Medium / High / Critical) | Findings below this threshold are recorded but never routed. |

### Section 3 — Cadence & Subscription

| Setting | Control | Help text |
|---|---|---|
| Cadence engine | Radio (Scheduled Flow / Apex Scheduler) | Scheduled Flow = no-code, Daily/Weekly only. Apex Scheduler = hourly/cron. |
| Frequency | Select (Once / Daily / Weekly) — Flow; or Cron expression — Apex | How often the loop runs. Sub-daily requires Apex Scheduler. |
| Run time | Time picker | Local start time, e.g. 6:00 AM for a morning digest. |
| Event-driven triggers | Toggle + multiselect (CDC / Platform Event objects) | Also run when watched records change, not just on schedule. |
| Digest vs. real-time | Radio (Batch digest / Per-finding) | Bundle findings into one message or send each as it's found. |

> Honest caveat surfaced in UI microcopy: Scheduled-Triggered Flow supports **Once / Daily / Weekly only**; there is **no native sub-daily option or always-on daemon** — hourly/cron needs Apex Scheduler (floored at ~hourly in the UI). (HIGH)

### Section 4 — Delivery Channels

Per-channel enable + destination config (full catalog in Part 3). Common controls:

| Setting | Control | Help text |
|---|---|---|
| Channel enabled | Toggle per channel | Turn each delivery channel on independently. |
| Destination | Channel-specific (webhook URL, channel ID, recipient list, routing key) | Where findings for this channel are sent. |
| Outbound credential | Credential picker (Named Credential lookup) | Stored auth for this endpoint; no secrets entered in plain text. |
| Test delivery | Button | Sends a sample finding to verify the connection before activating. |

### Section 5 — Action Guardrails (tiered actions)

| Setting | Control | Help text |
|---|---|---|
| Default action tier | Radio (Recommend-only / Approve-then-act / Auto-remediate) | How much autonomy the agent has when it finds an issue. |
| Per-category overrides | Matrix (domain × tier) | e.g. auto-fix unused resources, but only recommend on security changes. |
| Approval routing | Flow/Approval-Process lookup | Where "Approve-then-act" findings go for human sign-off. |
| Auto-remediation allowlist | Multiselect (permitted action types) | The only changes the agent may make without approval. |
| Change window | Time range | Auto-remediations run only inside this window. |

> Honest caveat: Agentforce has **no single "approval mode" dial**. Tiers are implemented by **action design** — recommend-only = notify-only action; approve = route through a Flow **Approval Process**; auto = action executes directly. (MED — composition of documented primitives.)

### Section 6 — Trust & Permissions

| Setting | Control | Help text |
|---|---|---|
| Einstein Trust Layer | Read-only status | Confirms prompt defense, data masking, and audit logging are active. (HIGH) |
| Agent permission set | Permission-set lookup | Least-privilege set granted to the run-as user; caps what the agent can read/change. |
| Audit log destination | Select (Salesforce object / Event Monitoring / external SIEM) | Where every run, finding, and action is recorded. |
| Data residency for callouts | Read-only (from Named Credential) | Region the outbound endpoints resolve to. |

---

## PART 3 — THE CHANNEL CATALOG (ranked)

Ranked by enterprise demand × fit for a health/security agent × implementation defensibility. Each tagged with delivery mechanism and the native Setup primitive that backs it.

| # | Channel | Delivery type | Backed by (Setup primitive) | Notes / confidence |
|---|---|---|---|---|
| 1 | **Slack** | Native | Flow **Send Slack Message** action; `Setup → Slack Apps` + permission set; Message Destination ID | Salesforce owns Slack; no middleware. Runs in the async flow path. (HIGH) |
| 2 | **Email** | Native | **Email Alert** (`Setup → Email Alerts`); Org-Wide Address; `Email → Deliverability = All email` | Reaches up to 5 external addresses + users/roles. Watch spam-folder risk on high volume. (HIGH) |
| 3 | **Salesforce in-app + mobile push (Custom Notifications)** | Native (internal) | **Notification Builder → Custom Notifications**; Flow **Send Custom Notification** | Recipients must be SF users. 10,000 actions/org/hour, 10,000 recipients each. Zero-dependency default. (HIGH) |
| 4 | **Generic webhook (REST/JSON)** | Named Credential webhook | Flow **HTTP Callout** action (POST GA'd Winter '24) + **Named/External Credentials** | The no-code JSON webhook. Custom-header/API-key or OAuth auth. Supersedes Remote Site Settings. (HIGH) |
| 5 | **Microsoft Teams** | Named Credential webhook **or** AppExchange | Flow HTTP Callout to incoming webhook/Graph; or a managed package | No first-party Salesforce Teams notifier. Mandatory parity for MS shops. (MED) |
| 6 | **PagerDuty** | Native connector **+** AppExchange **+** webhook | Flow **PagerDuty Connector** action; certified AppExchange package; Events API v2 via HTTP Callout | Reachable three ways — lead with the native Flow connector. Page on-call for critical findings. (HIGH) |
| 7 | **ServiceNow (ITSM incident)** | AppExchange **or** MuleSoft/webhook | ISV connector; IntegrationHub spoke; MuleSoft; or REST callout via Named Credential | No native connector. Auto-open remediation incidents. (MED) |
| 8 | **Jira (ticket)** | AppExchange **+** webhook | Appfire "Connector for Salesforce & Jira" (passed Security Review); or REST callout | Route tech-debt/misconfig to eng backlog. (HIGH) |
| 9 | **SIEM (Splunk / Datadog)** | Pull-based (not push) | **Real-Time Event Monitoring / EventLogFile** (Shield-gated); SIEM ingests via API | Agent does **not** push; SIEM pulls. Position as "feed your SIEM." (HIGH) |
| 10 | **AWS EventBridge (Event Relay)** | Native event relay | **Platform Event channel** + **Named Credential** (AWS account/region) | GA Oct 2022, no middleware. The escape hatch: one native stream fans out to anything (Lambda, Opsgenie, Twilio). (HIGH) |
| 11 | **Outbound Message (SOAP)** | Native (legacy) | `Setup → Outbound Messages`; fireable from Record-Triggered Flow | SOAP/XML, not REST. Retries back off to **max 2h between attempts, 24h total queue life**. Offer for legacy listeners only. (HIGH) |
| 12 | **SMS / WhatsApp** | Native (licensed) | Service Cloud **Digital Engagement / Messaging** | Exec-critical paging. Licensed add-on. (MED) |
| 13 | **Platform Event (raw bus)** | Native event | `Setup → Platform Events`; publish via Flow **Create Records** | For customers building their own subscriber (Pub/Sub API gRPC client). (HIGH) |

**UI design implication:** offer ~6 first-class guided connectors (Slack, Email, Custom Notifications, Teams, PagerDuty, ServiceNow/Jira) **plus** one **generic signed webhook** and one **EventBridge Event Relay** primitive that technically cover every remaining vendor. Keeps the catalog honest instead of faking 15 native integrations.

---

## PART 4 — THE UI SPEC (build-ready)

A Salesforce Lightning-styled admin config page inside the managed-package app. Written so a front-end engineer can build it against **SLDS (Salesforce Lightning Design System)** without further research.

### Framing

- **App / launch:** App Launcher → **"Customer Health Agent"** (namespaced Lightning app). Deep-link also from `Setup → Installed Packages → Customer Health Agent → Configure`.
- **Page title:** `Customer Health Agent — Setup`
- **Breadcrumb:** `Customer Health Agent  ›  Setup  ›  Configuration`
- **Container:** SLDS page — `slds-page-header` (title + status pill + primary buttons) over a two-column body: left rail `slds-nav-vertical` (section jump-links), right content = stacked `slds-card` sections.
- **Global status pill (top-right):** `Inactive` (neutral), `Active` (green `slds-badge_success`), `Dry-run / Sandbox` (blue). Reflects Section 1 status.

### Page header

- Left: title `Customer Health Agent`, subtitle "Configure the headless monitoring loop once. It runs on your cadence and pushes findings to where your team works."
- Right: buttons — **Test run** (neutral, runs one dry-run cycle), **Save** (neutral), **Save & Activate Agent** (brand). Activate is disabled until required fields validate (agent selected, run-as user set, ≥1 domain, ≥1 active channel, cadence set).

### Section layout (six `slds-card`s, matching Part 2)

Each card: header with icon + title + a short helptext line + a right-aligned completion check (grey ring → green check when the section validates). Fields use SLDS `slds-form-element` in a responsive `slds-grid slds-wrap slds-gutters` (2-up on desktop, 1-up on mobile).

**Card 1 — Agent Enablement & Identity**
- Status toggle (`slds-checkbox_toggle`).
- Agent select (`lightning-combobox`, options = active Agentforce agents).
- Run-as user (`lightning-input` record picker).
- Environment select. Inline `slds-scoped-notification` when Sandbox: "Dry-run mode — findings are logged, never delivered."

**Card 2 — Monitoring Scope**
- Monitored domains: `lightning-checkbox-group` (4 domains).
- Signal sources: checkbox group; each row shows a `slds-badge` license tag (`Free`, `Shield required`). Unlicensed rows disabled with tooltip.
- Segments: `lightning-dual-listbox` (multiselect).
- Baseline select; Minimum-severity select.

**Card 3 — Cadence & Subscription**
- Cadence engine: `slds-radio_button-group` (Scheduled Flow | Apex Scheduler).
- Conditional field: if Flow → Frequency combobox (Once/Daily/Weekly) + time picker; if Apex → cron text input with inline validator + human-readable preview ("Runs daily at 6:00 AM").
- Persistent `slds-text-body_small` caveat under the control: "Scheduled Flow supports Daily/Weekly only. For hourly runs, choose Apex Scheduler."
- Event-driven triggers toggle → reveals CDC/Platform-Event object multiselect.
- Digest vs. real-time radio.

**Card 4 — Delivery Channels** (the centerpiece — channel cards)
- Responsive grid of **channel cards** (`slds-grid slds-wrap`, 3-up desktop / 1-up mobile). Each card = `slds-card` with:
  - Channel icon + name + a **delivery-type chip** (`Native` green / `Named Credential` blue / `AppExchange` purple / `Event Relay` teal / `Pull-based` grey).
  - Enable toggle in the card header.
  - When enabled, the card expands to reveal channel-specific config:
    - **Slack:** channel/Message Destination ID input + Named Credential picker.
    - **Email:** recipient list (pill input) + Org-Wide Address select.
    - **Custom Notifications:** notification type select + recipient (user/role/group) picker.
    - **Generic webhook:** URL input + Named Credential picker + method (POST default).
    - **Teams:** webhook URL + Named Credential picker.
    - **PagerDuty:** routing/integration key + severity mapping.
    - **ServiceNow / Jira:** instance URL + Named Credential + target project/table.
    - **SIEM:** read-only note "Pull-based — configure ingestion in your SIEM; requires Shield Event Monitoring." with a **Copy Event Monitoring endpoint** button.
    - **EventBridge Event Relay:** AWS account ID + region + Named Credential picker + platform-event channel select.
  - **Test delivery** button per card → toast on result (success: "Test finding delivered to #ops-alerts"; failure: "Couldn't reach endpoint — check the Named Credential and try again.").
- A **"+ Add channel"** affordance reveals the full catalog (Part 3), grouped: *Guided connectors* vs. *Primitives (webhook / Event Relay)*.

**Card 5 — Subscription / Event Routing Matrix** (its own card, the routing brain)
- A grid: **rows = finding categories** (Security, Config Hygiene, Performance & Tech Debt, Unused Resources), **columns = severities** (Info → Critical), and **cell = channel chips** the admin assigns.
- Interaction: click a cell → popover multiselect of *enabled* channels → selected channels render as removable chips in the cell. Empty cell = "not routed" (muted).
- Above the matrix: a preset selector — "Sensible defaults" (e.g. Critical Security → PagerDuty + Slack + Email; Medium Config → Slack digest; Low Unused → weekly email digest).
- `font-variant-numeric: tabular-nums`; horizontal `overflow-x: auto` wrapper so the matrix scrolls on narrow screens without breaking page layout.

**Card 6 — Action Guardrails & Trust**
- Default action tier: `slds-radio_button-group` (Recommend-only | Approve-then-act | Auto-remediate) with a one-line consequence caption per option.
- Per-category override matrix (domain × tier).
- Approval routing: Flow/Approval-Process lookup (shown only when any tier = Approve).
- Auto-remediation allowlist: dual-listbox (shown only when any tier = Auto).
- Change-window time range.
- Trust sub-panel: Einstein Trust Layer status (read-only green check), Agent permission-set lookup, Audit-log destination select.

### Footer / activation

- Sticky footer bar (`slds-docked-form-footer`): left = last-saved timestamp + "Next run: Tomorrow 6:00 AM"; right = **Save** and **Save & Activate Agent**.
- On Activate: validation summary if incomplete (`slds-scoped-notification` error listing missing required fields with anchor links to each). On success: toast "Customer Health Agent activated — first run scheduled for [time]" and status pill flips to green `Active`.
- Activation writes CMDT config, provisions/updates the Scheduled Flow or Apex Scheduler job (visible afterward at `Setup → Scheduled Jobs`), and confirms the run-as user holds the agent permission set.

### States to build

- **Empty / first-run:** guided setup checklist replacing cards until enablement completes.
- **Validation errors:** inline `slds-has-error` per field; blocking on Activate only.
- **Licensing-gated:** Shield/Event-Monitoring/Digital-Engagement channels shown but disabled with a "Requires [license]" badge — never hidden (so the admin knows the capability exists).
- **Dry-run banner** persistent when Environment = Sandbox.

---

### Accuracy flags carried from the fact sheet (state these if pressed)

- Enable path is **Einstein Setup → Agentforce Agents**, not "Salesforce Go." (corrected)
- Flow HTTP Callout POST is **GA (Winter '24)** — state confidently, not Beta. (corrected)
- Outbound Message retry = **2h between retries / 24h queue life** — don't say "exponential up to 24h." (corrected)
- PagerDuty has a **native Flow connector** in addition to AppExchange. (addition)
- Schedule-Triggered Flow = **Daily/Weekly/Once only**; sub-daily needs Apex Scheduler; no always-on daemon. (honest caveat)
- **UNVERIFIABLE / MED:** exact new Agent Builder sub-object names (Subagents / Agent Script); Teams/ServiceNow/Jira specific AppExchange listings; whether Salesforce docs *scheduled Apex* agent invocation by name (supported composition, confirmed conceptually).