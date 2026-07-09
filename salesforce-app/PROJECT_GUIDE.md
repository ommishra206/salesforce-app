# Headless Customer Health Agent — End-to-End Project Guide
*The single source of truth for the native Salesforce prototype. Everything you need to understand, run, demo, and defend the project lives here. For the minute-by-minute demo script and speaker notes, see [`DEMO.md`](DEMO.md); for the component quick-reference, [`README.md`](README.md).*

**Org:** `jobsforommishra.ad82e50a29c2@agentforce.com` · org id `00DgK00000SyJYm` · CLI alias `healthdev` · Agentforce Developer Edition
**Status:** 60/60 Apex tests pass, 89% org-wide coverage. Everything below is deployed and verified live.

---

## Table of contents
1. [What this is (TL;DR)](#1-what-this-is-tldr)
2. [The case study and how we answer it](#2-the-case-study-and-how-we-answer-it)
3. [The actor model — who sees what](#3-the-actor-model--who-sees-what)
4. [End-to-end architecture & data flow](#4-end-to-end-architecture--data-flow)
5. [Complete component inventory](#5-complete-component-inventory)
6. [Data model & configuration reference](#6-data-model--configuration-reference)
7. [The headless pipeline, step by step](#7-the-headless-pipeline-step-by-step)
8. [Channels & the "Other Apps" story](#8-channels--the-other-apps-story)
9. [Trust & safety](#9-trust--safety)
10. [Segments · Scale · Metrics](#10-segments--scale--metrics)
11. [What's real vs. productionization](#11-whats-real-vs-productionization)
12. [Testing](#12-testing)
13. [Setup & deploy runbook](#13-setup--deploy-runbook)
14. [Demo run of show](#14-demo-run-of-show)
15. [Interviewer Q&A](#15-interviewer-qa)
16. [Glossary](#16-glossary)
17. [Known limitations & follow-ups](#17-known-limitations--follow-ups)

---

## 1. What this is (TL;DR)

A **Headless Customer Health Agent**: an autonomous system that continuously monitors a customer's Salesforce org, scores its health across four risk categories, and **pushes** findings to where admins already work (Slack, email, in-app/mobile, and any webhook app) — with a one-click CTA back into Salesforce to act on them under tiered guardrails. It is **headless** because the value arrives without anyone logging into a dashboard.

It is built **entirely on native Salesforce primitives** — Apex, Lightning Web Components, Custom Metadata/Settings/Objects, Scheduled Apex, Named Credentials/Remote Site Settings, Custom Notifications, and an **Agentforce agent** — deployed as an AppExchange-style managed package that installs inside each customer's own org.

**The one honest framing:** every *mechanism* is real (scoring, delivery, scheduling, the agent, the UI, approvals). **My Org runs a real live scan of the installed org** (live SOQL + OrgLimits — real org name, real findings). The **Portfolio segments** (GreenField / RedAlert / BigCo) are deterministic mock personas — illustrative, internal-only. The clearly-scoped productionization steps: *deeper* detection (unused fields, orphaned flows, deprecated API versions via the Tooling/Metadata API) and *executing* the Tier-2 remediation — not hidden gaps.

---

## 2. The case study and how we answer it

> *Design and prototype a Headless Customer Health Agent that continuously monitors a customer's Salesforce environment and delivers value without a UI.*

| The brief asks… | Our answer | Where it lives |
|---|---|---|
| **What does it detect?** | 4 weighted categories — Security (40%), Performance (25%), Technical Debt (20%), Unused Resources (15%) → a 0–100 score, letter grade, and status. Each finding has a severity, confidence, suggested action, and risk **tier**. | `HealthScanService` |
| **How does it surface findings?** | Push, not pull: Custom Notification (bell + mobile), Email, Slack, a generic Webhook, and self-service "Other Apps". A routing matrix decides which findings reach which channel; every message carries a deep-link CTA back into the console. | `HealthAlertDispatcher`, `HealthRoutingService`, channel notifiers |
| **Can it take action? Under what guardrails?** | Tiered by blast radius: **Tier 1** auto (record + notify), **Tier 2** approve (a named human decides in the system of record, with an audit trail), **Tier 3** recommend-only. *Execution of the remediation is the deliberate next layer.* | `HealthApprovalService`, `Health_Approval__c` |
| **Who is it for + how measure success without a UI?** | The customer's own admin (single-tenant "My Org"); success = outcome metrics (score trend, time-to-acknowledge, % criticals resolved) + adoption metrics (% orgs with automation left on, CTA click-through, approve-vs-recommend ratio, retention). | Actor model + metrics section |

**Key considerations the brief flags:**
- *Why headless over a dashboard?* → The scarce resource is admin **attention**, not information. A dashboard adds a thing to check; a headless agent removes the need to check.
- *Trust when acting autonomously?* → Authority scales with reversibility (the tiers); consequential actions require a named human in the system of record; everything is audited; the AI runs inside the Einstein Trust Layer.
- *Segments define health differently?* → One universal engine, per-segment **weight profiles** + routing presets applied at onboarding. Parameterize, don't fork.
- *Scale 1 → 50,000?* → **Don't centralize** (one vendor org orchestrating everyone dies on the 100-scheduled-job-per-org cap). Install per org; each runs one lightweight config-driven job in its own API budget on a jittered schedule.

---

## 3. The actor model — who sees what

The console (`customerHealthConsole`) is a three-tab Lightning component, deliberately **not** a dropdown pretending to be one screen. Only the first tab ships to a customer; the other two are the vendor's internal surfaces:

| Tab | Component | Audience | Shows |
|---|---|---|---|
| **My Org** | `healthMyOrg` | The customer's own admin, after installing the package in their org | Only their org — config, automation, latest scan, approvals, routing matrix, connected channels. **This is what ships.** |
| **Portfolio — Internal (Customer Success)** | `healthAdmin` | The *vendor's* own CS/ops team, in the vendor's separate system | Cross-customer triage, worst-first (GreenField / RedAlert / BigCo): score/grade/status/counts at a glance, drill-in to findings, manual push. A customer never sees this. |
| **Metrics — Internal** | `healthMetrics` | The vendor's product/CS team | Success instrumentation for a headless product — outcome + adoption/trust metrics from real telemetry. Not shipped to the customer admin. |

**Distribution model:** an AppExchange-style **managed package** installed once inside each customer's own org — the same pattern as AppOmni, Own Company, and Salesforce Security Center. Data isolation is enforced by the org boundary, not by our code being careful.

---

## 4. End-to-end architecture & data flow

> This renders as a diagram on GitHub (and in the VS Code / any Mermaid-aware viewer). If you're reading raw text, the numbered walkthrough right below explains the same flow.

```mermaid
flowchart TB
  subgraph TRIG["① Triggers — any of these starts a scan"]
    SCHED["Scheduled Apex<br/>HealthScanSchedule<br/>(headless cadence)"]
    AGENT["Agentforce Agent / Flow<br/>HealthScanAction @InvocableMethod"]
    RUNNOW["'Run Scan Now'<br/>HealthMonitoringAdmin.scanMyOrg"]
    PORT["Portfolio 'Push findings now'<br/>HealthAlertDispatcher.sendAlerts"]
  end

  subgraph CFG["② Config — admin-editable, read live at runtime"]
    MDT[("Health_Monitor_Config__mdt<br/>Custom Metadata")]
    RULES[("Health_Routing_Rule__c<br/>routing matrix")]
    OVR[("Health_Overrides__c<br/>email / Slack URL")]
  end

  SCAN["③ HealthScanService.scan<br/>→ Report: score · grade · status · findings"]
  APPR["HealthApprovalService.syncApprovals"]
  APPQ[("Health_Approval__c<br/>Tier-2 queue + audit")]
  DISP{"④ HealthAlertDispatcher.dispatchWithConfig<br/>gated by config toggles + routing matrix"}

  subgraph CH["⑤ Delivery channels — push"]
    NOTIF["Custom Notification<br/>bell + mobile"]
    EMAIL["Email digest"]
    SLACK["SlackNotifier<br/>Named Cred or override URL"]
    WEBHOOK["GenericWebhookNotifier<br/>config Named Cred"]
    OTHER["HealthChannelService.dispatchToAll<br/>→ CustomChannelNotifier<br/>each Health_Channel__c"]
  end

  CONSOLE[["⑥ Customer Health Console<br/>My Org — approve / act"]]

  SCHED --> SCAN
  AGENT --> SCAN
  RUNNOW --> SCAN
  PORT --> DISP
  MDT -. reads .-> SCHED
  SCAN --> APPR --> APPQ
  SCAN --> DISP
  MDT -. gates .-> DISP
  RULES -. routes .-> DISP
  OVR -. overrides .-> DISP
  DISP --> NOTIF & EMAIL & SLACK & WEBHOOK & OTHER
  EMAIL -. "deep-link CTA" .-> CONSOLE
  SLACK -. "deep-link CTA" .-> CONSOLE
  APPQ --> CONSOLE

  classDef trig fill:#e8f0fe,stroke:#1a73e8,color:#0b3d91;
  classDef store fill:#fff4e5,stroke:#e8a33d,color:#7a4b00;
  classDef chan fill:#e6f4ea,stroke:#2e9e5b,color:#0d652d;
  classDef disp fill:#fce8e6,stroke:#d64550,color:#7a1c1c;
  class SCHED,AGENT,RUNNOW,PORT trig;
  class MDT,RULES,OVR,APPQ store;
  class NOTIF,EMAIL,SLACK,WEBHOOK,OTHER chan;
  class DISP disp;
```

**Reading it:** ① any trigger starts a scan → ② config (Custom Metadata + routing matrix + overrides) is read live → ③ `HealthScanService` produces a scored Report → Tier-2 findings become `Health_Approval__c` records → ④ `HealthAlertDispatcher` fans out to ⑤ the channels, gated by the config toggles and the routing matrix → every Slack/email message carries a ⑥ deep-link CTA back into the console where a human approves/acts.

**The keystone:** the scan is exposed as a single `@InvocableMethod` (`HealthScanAction`) called by the Agentforce agent, a Flow, the scheduled job, and the UI. The AI is the brain; the invocable is the hands; the AI layer is swappable, not load-bearing.

---

## 5. Complete component inventory

Everything under `salesforce-app/` (SFDX project; `sourceApiVersion` 62.0, package dir `force-app`).

### 5.1 Apex classes (`force-app/main/default/classes/`)

**Engine & orchestration**
- **`HealthOrgScanService`** — the **real live scan of THIS org** (`scanThisOrg()`): live SOQL + OrgLimits (never-logged/dormant users, standalone Modify-All-Data permission sets, API + storage headroom) → real org name + real findings, scored by the same engine. Powers My Org + the scheduled job.
- **`HealthScanService`** — the scoring engine. Ported from the original Python model. 4 weighted categories; the deterministic **Portfolio personas**; inner `Finding` (category, severity, title, description, suggestedAction, confidence, tier) and `Report` (orgName, score, grade, status, counts, findings, summary). Entry: `scan(persona)`, `scanAll()`. **Detection-category aware**: `buildReport(..., enabledCategories)` + `enabledCategoriesFromConfig(cfg)` — a category switched off on the Setup page is dropped from the findings AND excluded from the weighted score, which **renormalizes** over the remaining categories (all four on ⇒ identical to before).
- **`HealthScanAction`** — the `@InvocableMethod` (`Run Customer Health Scan`) both Agentforce and Flow call. Scans, **creates Tier-2 approvals**, and **dispatches** to configured channels. Load-bearing `@InvocableVariable` descriptions (the planner reads them).
- **`flows/Health_Scan_Flow.flow-meta.xml`** — a real, deployed **Screen Flow** (not just an architectural claim): input screen (org to scan — blank for a real My Org scan, or a Portfolio segment) → an Action element calling `HealthScanAction` → a result screen (score/grade/status/critical count/summary). This is the literal zero-AI-dependency fallback: run it from Setup ▸ Flows ▸ *Health Scan (Flow)* ▸ Run, with no Agentforce and no anonymous Apex required. Screen Flows can't be started headlessly from Apex (`Flow.Interview.start()` throws `"Start can't be called on a flow with the process type Screen Flow"` by platform design) — that's the correct behavior, and why this can only be exercised from Setup or a Lightning page, not from a script.
- **`HealthScanSchedule`** — `Schedulable`. The real headless automation. Re-reads `Health_Monitor_Config__mdt` every run; scans, syncs approvals, dispatches. Skips if monitoring is disabled.
- **`HealthMonitoringAdmin`** — the "My Org" backend. `getConfigForUI()`, `scanMyOrg()` (scan + sync + dispatch, returns `ScanAndDispatchResult`), `getAutomationStatus()`, `enableAutomatedMonitoring()` / `disableAutomatedMonitoring()` (real, idempotent `System.schedule`), `cronForCadence()`.

**Delivery**
- **`HealthAlertDispatcher`** — central dispatch. `dispatch()` (Portfolio, all channels, no gating), `dispatchWithConfig(rpt, cfg)` (automated/manual — gated by config + routing matrix). Routing matrix now gates **all three** channels (email, Slack, bell); falls back to sending everything when no rules are seeded. Builds email/Slack bodies from the routed subset, adds the **deep-link CTA** (`consoleUrl()`). `DispatchResult` reports what fired.
- **`SlackNotifier`** — Queueable callout. Prefers a console-set override URL (`Health_Overrides__c.Slack_Webhook_URL__c`), else the `Slack_Webhook` Named Credential.
- **`GenericWebhookNotifier`** — Queueable. Config-driven "other apps" via a Named Credential named in `Webhook_Credential_Name__c`. Same JSON payload, zero new Apex per destination.
- **`HealthChannelService`** — self-service channel manager over `Health_Channel__c`: `getChannels`, `saveChannel`, `updateChannel`, `deleteChannel`, `setEnabled`, `testChannel` (synchronous callout for instant pass/fail), `dispatchToAll`. Also owns the runtime overrides: `getBuiltInChannels`, `getAlertEmail`/`updateAlertEmail`, `getSlackWebhookInfo`/`updateSlackWebhook`/`clearSlackWebhook`, `effectiveAlertEmail`/`effectiveSlackWebhookUrl`.
- **`CustomChannelNotifier`** — Queueable. Delivers to one admin-added `Health_Channel__c` by its raw stored URL.

**Config & guardrails**
- **`CustomerHealthAgentSetupController`** — the backend for the **Customer Health Setup** page (the admin-friendly front end over `Health_Monitor_Config__mdt`, so admins never edit Custom Metadata by hand). `getConfiguration()` reads every setting from the CMDT (nothing hardcoded); `getHealthSnapshot()` / `runScanNow()` feed the read-only header via the existing scan pipeline; `saveConfiguration(json)` **writes the CMDT back via the Metadata API** — the only supported way to persist a `__mdt` record at runtime (no DML on Custom Metadata). The deploy is deferred to a `@future` to avoid `MIXED_DML_OPERATION` (enqueuing a deploy is DML on the setup `DeployRequest` object; the same request also writes the `Health_Overrides__c` custom setting). Then it reconciles the one org-level scheduled job to match — applying config, not running a scan; all logic stays in Apex.
- **`HealthConfigDeployCallback`** — `Metadata.DeployCallback`; logs the async CMDT deploy outcome (visible in Setup ▸ Deployment Status). Fire-and-forget.
- **`HealthRoutingService`** — the routing matrix over `Health_Routing_Rule__c`. `getMatrix()` (12-cell grid), `saveRule()`, `applyPreset('sensible'|'security-first'|'minimal')`, `getRuleMap()`/`routesTo()` used by the dispatcher.
- **`HealthApprovalService`** — the Tier-2 guardrail over `Health_Approval__c`. `syncApprovals()` (one approval per Tier-2 finding, deduped against **all** prior decisions so nothing re-nags), `getPendingApprovals()`, `decide(id, status)` (validated; records who + when), `getRecentDecisions()`.
- **`HealthMetricsService`** — how you measure a headless product with no UI. `getMetrics()` computes outcome metrics (orgs monitored, avg score, orgs at risk, open criticals — from a live scan of all orgs) + adoption/trust metrics (approvals pending/approved/rejected, decision rate, MTTA from the approval audit trail, automation on/off, channels connected). All real telemetry; internal-only.

**Tests** (`*Test.cls`): `HealthScanServiceTest`, `HealthMonitoringAdminTest`, `HealthRoutingServiceTest`, `HealthApprovalServiceTest`, `HealthChannelServiceTest`, `HealthMetricsServiceTest`, `HealthOrgScanServiceTest`, `CustomerHealthAgentSetupControllerTest` — **60 tests, 89% coverage.**

### 5.2 Lightning Web Components (`force-app/main/default/lwc/`)

- **`customerHealthAgentSetup`** — the **Customer Health Setup** page (its own tab, styled like a native Salesforce product): a product-hero header (Status · Last Scan · Health Score · Monitoring Mode · Notification Channels · Automation, with `Run Scan Now` / `Save`) over seven config sections — Monitoring (enable + Scan Mode + Frequency), Health Profile, Detection Categories, Notification Channels (Email/Webhook reveal a field when on), Routing, Guardrails. Presentation-only: reads every value from metadata on load and posts the whole form back on Save; no business logic lives here.
- **`customerHealthConsole`** — container; `lightning-tabset` with My Org + Portfolio tabs.
- **`healthMyOrg`** — single-tenant **operational cockpit**: read-only monitoring + automation status (policy is set on the Setup page), "Run Scan Now", latest scan + findings, and embeds the three child components below. No policy toggles here — it reflects config, it doesn't set it.
- **`healthApprovals`** — Pending Approvals (Approve/Reject) + Recent Decisions history (who/what/when).
- **`healthRoutingMatrix`** — category-grouped grid; one labeled toggle per channel per severity; per-category "N of 9 routed" badge; presets.
- **`healthChannels`** — "Connected Channels": built-in channels (read-only status + per-channel **Edit modal** for email recipient / Slack URL+auth method) and admin-added "Other Apps" (add / edit / test / remove).
- **`healthScheduler`** — reusable **read-only automation-status** card for the one org-level scheduled job (running? cadence? next run?), embedded in **both** My Org and Portfolio. Scan mode & frequency are policy set on the Setup page — this only reads `HealthMonitoringAdmin.getAutomationStatus()` and points the admin there. (It was an interactive frequency picker before the Setup page existed; the picker moved to Setup so there's one source of truth for policy.)
- **`healthAdmin`** — the Portfolio (internal cross-customer) triage view — SLDS, worst-first customer table + drill-in + push. (Same visual language as My Org.)
- **`healthMetrics`** — the Metrics (internal) tab: SLDS stat tiles for outcome + adoption/trust metrics, plus the measurement framework (live vs. productionization).

### 5.3 Custom objects & config (`force-app/main/default/objects/`)
- **`Health_Approval__c`** — Custom Object; the Tier-2 approval lifecycle + audit trail.
- **`Health_Channel__c`** — Custom Object; admin-added "Other Apps" destinations.
- **`Health_Monitor_Config__mdt`** — Custom Metadata Type; this org's settings (one record: `Default_Config`).
- **`Health_Routing_Rule__c`** — List Custom Setting; the routing matrix (needs runtime writes → not CMDT).
- **`Health_Overrides__c`** — Hierarchy Custom Setting; runtime-writable overrides (alert email, Slack URL) for values whose canonical home is CMDT.

### 5.4 Platform metadata
- **`applications/Customer_Health.app-meta.xml`** — the Lightning app (three tabs: the console, Setup, and the raw `Health_Approval__c` object tab).
- **`tabs/Customer_Health.tab-meta.xml`** — the console tab. **`tabs/Customer_Health_Setup.tab-meta.xml`** — the Setup tab. **`tabs/Health_Approval__c.tab-meta.xml`** — a native object tab (list views, standard record UI) over the same `Health_Approval__c` records the `healthApprovals` LWC shows — an admin/audit convenience for browsing raw approval records directly; day-to-day Approve/Reject still happens through My Org's Pending Approvals, not this tab.
- **`flexipages/Customer_Health_Home.flexipage-meta.xml`** — hosts `customerHealthConsole`. **`flexipages/Customer_Health_Setup.flexipage-meta.xml`** — hosts `customerHealthAgentSetup` (the Setup page; a managed-package Setup ▸ Agentforce node isn't available to an unmanaged DX project, so a dedicated App Page + tab is the standard equivalent).
- **`permissionsets/Customer_Health_Admin.permissionset-meta.xml`** — class access, object/field perms, tab/app visibility, Slack External Credential Principal Access.
- **`notificationtypes/Customer_Health_Alert.notiftype-meta.xml`** — the bell/mobile Custom Notification.
- **`remoteSiteSettings/`** — `Health_Webhook_Site` (webhook.site), `Health_PagerDuty` (events.pagerduty.com), `Health_Slack` (hooks.slack.com). Pre-authorize the raw-URL callout targets.
- **`customMetadata/Health_Monitor_Config.Default_Config.md-meta.xml`** — the one config record.

### 5.5 Scripts (`scripts/`) & docs
- `run-scan.apex` (scan + dispatch), `schedule-scan.apex` (enable automation), `disable-automation.apex` (before deploys touching the scheduled chain), `seed-routing-matrix.apex` (seed the `sensible` preset).
- Docs: `PROJECT_GUIDE.md` (this file), `DEMO.md` (demo script + Q&A), `DECK_SPEAKER_NOTES.md`, `README.md`, `Headless_Customer_Health_Agent.pptx`.

---

## 6. Data model & configuration reference

### `Health_Monitor_Config__mdt` (Default_Config) — the org's settings
Edited entirely from the **Customer Health Setup** page (see below) — no one touches Custom Metadata by hand.
| Field | Purpose |
|---|---|
| `Monitoring_Enabled__c` | Master kill switch (config-level; separate from whether a schedule exists) |
| `Scan_Mode__c` | `Scheduled` / `EventDriven` / `Both` — how the agent is triggered |
| `Scan_Cadence__c` | Hourly / Daily / Weekly / Monthly (+ legacy 6h/12h) → cron |
| `Health_Profile__c` | `Standard` / `SecurityFirst` / `IntegrationHeavy` / `AIReadiness` — score weighting profile |
| `Detect_Security__c` · `Detect_Performance__c` · `Detect_Technical_Debt__c` · `Detect_Unused_Resources__c` | Per-category detection toggles — **wired into the scorer** (disabled ⇒ dropped + renormalized) |
| `Slack_Enabled__c` · `Email_Enabled__c` · `Notification_Enabled__c` · `Teams_Enabled__c` | Global channel toggles |
| `Alert_Email__c` | Default digest recipient (Setup save clears the `Health_Overrides__c` override so this wins) |
| `Webhook_Enabled__c` · `Webhook_URL__c` · `Webhook_Credential_Name__c` | Generic webhook (URL is the endpoint config; live delivery via a Named Credential) |
| `Automation_Level__c` | Guardrail policy: `Tier1Only` / `Tier1And2` / `RecommendOnly` |
| `Mock_Profile__c` | Which persona the Portfolio mock scan uses (default `RedAlert`) |
| `Minimum_Severity__c` | Routing floor (the per-cell routing matrix is the finer operational control) |

**Writing the CMDT at runtime.** A `__mdt` record can't be touched with DML, so `CustomerHealthAgentSetupController.saveConfiguration()` persists via the **Metadata API** (`Metadata.Operations.enqueueDeployment`, in a `@future` to dodge `MIXED_DML_OPERATION`). The deploy is asynchronous (values apply a few seconds after Save). Crucially, **`HealthScanSchedule` and `HealthScanAction` still read `getInstance('Default_Config')` exactly as before** — the Setup page only edits what they read.

### Routing matrix (`Health_Routing_Rule__c`) — presets
- **sensible** (default seed): criticals → email always, + Slack/bell for security; security/perf warnings → email.
- **security-first**: security criticals everywhere; other criticals → Slack+email.
- **minimal**: only criticals → Slack.
> If **no** rules are seeded, the dispatcher sends everything (matrix is an opt-in refinement, never a silent mute).

### `Health_Overrides__c` (Hierarchy Custom Setting) — runtime-editable
`Alert_Email__c`, `Slack_Webhook_URL__c`. When set, they win over the CMDT / Named Credential. Editable from the Connected Channels Edit modals.

### My Org vs. Portfolio personas
**My Org** runs a **real live scan** (`HealthOrgScanService`) of the installed org — real name, real findings, real score (e.g. the demo org: ~98/A, "6 active users never logged in"). The three below are the **Portfolio segments only** — deterministic mock personas (mirrors the Python engine), illustrative of different customer risk profiles:

| Portfolio segment | Score | Grade | Status | Findings |
|---|---|---|---|---|
| GreenField Industries | 100.0 | A | HEALTHY | 0 |
| RedAlert Corp | 12.5 | F | CRITICAL | 7 crit · 12 warn · 2 info |
| BigCo Enterprises | 47.9 | D | CRITICAL | 3 crit · 6 warn · 2 info |

Grade bands: A ≥ 90, B ≥ 75, C ≥ 60, D ≥ 40, F < 40. Status is CRITICAL at ≥ 3 critical findings.

---

## 7. The headless pipeline, step by step

1. **Trigger** — the scheduled job fires on cadence (or the admin clicks Run Scan Now, or the agent is asked, or Portfolio pushes).
2. **Config read** — `Health_Monitor_Config__mdt` is read live. If monitoring is disabled, the scheduled run skips.
3. **Scan** — `HealthScanService.scan(profile)` returns a scored `Report`.
4. **Approvals** — `syncApprovals()` creates one `Health_Approval__c` per Tier-2 finding (deduped against all prior decisions).
5. **Route** — for each channel, `HealthAlertDispatcher` computes the routed finding subset via the matrix (or all findings if no rules). A channel with an empty routed subset is skipped.
6. **Deliver** — Custom Notification, Email (digest), Slack (Queueable), generic Webhook (Queueable), and each enabled `Health_Channel__c` (Queueable). Every message includes the **deep-link CTA**.
7. **Act** — the admin clicks the CTA → lands in the console → approves/rejects Tier-2 items; the decision is recorded with their name + timestamp and moves to Recent Decisions.

---

## 8. Channels & the "Other Apps" story

Three ways a destination is wired, by design:
1. **Built-in** (Slack, Email, in-app Notification) — toggled in Setup (Custom Metadata); Slack's URL and the email recipient are editable from the console via `Health_Overrides__c`.
2. **Config-driven webhook** — one Named Credential named in config reaches any JSON endpoint.
3. **Self-service "Other Apps"** — an admin adds Teams/PagerDuty/ServiceNow/SIEM from the UI (a `Health_Channel__c` record), tests it live, edits/removes it — no Apex, no deploy.

**The hard platform constraint (a strength to name, not hide):** Apex cannot call out to a domain that isn't pre-authorized via a Remote Site Setting or Named Credential — a security boundary against arbitrary-URL exfiltration. `webhook.site`, PagerDuty, and Slack ship pre-authorized. A genuinely new domain (a specific Teams tenant, a customer's ServiceNow) needs one Setup step, and the **Test button surfaces exactly that** instead of failing silently. Doing it programmatically would need the async Metadata API — real complexity for a marginal win.

---

## 9. Trust & safety

- **Authority scales with reversibility** — the tiers. Tier 1 (zero-risk) acts and logs; Tier 2 (reversible-but-consequential) proposes and waits for a human; Tier 3 (irreversible/org-wide) only recommends.
- **Decide in the system of record, not a chat button** — a blind one-tap Slack approval has no evidence or audit at the moment of decision. Slack/email carry a CTA; the decision happens in Salesforce with full findings and your name attached.
- **Audit trail** — every decision records `Decided_By__c` + `Decided_Date__c`; every push is logged in the dispatch result.
- **Governed AI** — Agentforce runs inside the Einstein Trust Layer (no training on customer data; PII/toxicity guardrails).
- **Least privilege** — the package runs as an inspectable, revocable permission set.
- **Honest boundary** — today the "action" is notify + record a decision. State-changing remediation (deactivate the user, delete the permission-set assignment) is the deliberate next layer, with before-state capture for rollback. Not faked against synthetic data.

---

## 10. Segments · Scale · Metrics

**Segments** — "health" differs by customer. One universal detection engine; the scoring **weights** and **routing posture** are the per-segment configuration (a profile applied at onboarding). A retailer's 94 and a bank's 94 mean different things by design. Presets let an admin pick a posture, not hand-tune 12 cells.

**Scale (1 → 50,000)** — you don't centralize. A single vendor org orchestrating every customer's scan hits Salesforce's **100-scheduled-job-per-org cap** at customer 101. So the package installs into each customer's own org, where one lightweight config-driven job reads its own config and acts only if due. It scales as N independent, isolated installs — each in its own API budget, on a jittered schedule — not one orchestrator fighting a platform limit.

**Metrics without a UI** — you can't count logins, so split it:
- *Outcome:* median health-score trend ↑, time-to-acknowledge a critical (MTTA), % criticals resolved in SLA, repeat-finding rate ↓.
- *Adoption:* % of orgs that leave automation enabled (the real trust signal), CTA click-through, approve-vs-recommend ratio, retention/expansion of monitored orgs, mute/unsubscribe rate (the anti-fatigue guardrail).
- The `Health_Approval__c` records give decision throughput and time-to-decision for free.
- **There's a live Metrics tab** (internal) in the console that visualizes all of this from real telemetry — so the "how do you measure success with no UI" answer isn't just a talking point, you can show it. It's framed as the vendor's internal instrumentation, never the customer admin's daily surface (the product stays headless for the admin).

### Instrumentation & analytics (how the metrics are *really* produced)

The Metrics tab is a **reference view** — it computes numbers on the fly for the demo. In production you don't read live; you **emit an event at each meaningful moment** and let an analytics pipeline aggregate. Every event below already has a natural hook in the existing Apex — this is wiring, not new architecture.

**The event catalog** (topic → where it fires → key properties → metrics it powers):

| Event | Fires at (existing hook) | Key properties | Powers |
|---|---|---|---|
| `scan.completed` | `HealthScanService.scan` / `HealthScanSchedule` | orgId, segment, score, grade, status, categoryScores, counts, trigger (scheduled/manual/agent) | score trend ↑, avg score, at-risk rate |
| `finding.detected` / `.resolved` / `.recurred` | dispatcher diff vs. prior scan | orgId, category, severity, tier, findingKey, confidence, isNew | % criticals resolved in SLA, detection→resolution latency, repeat-finding rate |
| `alert.dispatched` | `HealthAlertDispatcher.doDispatch` (per channel) | orgId, channel, findingCount, severityBreakdown, routedVsSuppressed | delivery volume, channel mix, noise ratio |
| `alert.delivery_failed` | notifier catch / `SendEmailResult` | channel, error | delivery health |
| `cta.clicked` | tracked deep-link redirect | orgId, channel, messageId | CTA click-through (engagement) |
| `approval.created` | `HealthApprovalService.syncApprovals` | approvalId, orgId, category, severity, tier | Tier-2 volume |
| `approval.decided` | `HealthApprovalService.decide` | approvalId, decision, decidedBy, latencyMs | **MTTA**, decision rate, approve:reject |
| `remediation.executed` *(future)* | the remediation action | action, target, outcome, rollbackId | % auto-resolved, safety |
| `automation.enabled` / `.disabled` | `HealthMonitoringAdmin` | orgId, cadence | automation-on rate (the trust signal) |
| `channel.added` / `.removed` / `.tested` | `HealthChannelService` | type, testResult | channel adoption |
| `config.changed` | Setup / override edits | field, old, new | config churn |
| `package.installed` / `.upgraded` · `org.onboarded` | install / onboarding | orgId, version, segment/profile | activation, retention/expansion |

**The pipeline (Salesforce-native — dogfood our own stack):**
Apex publishes a `Health_Telemetry__e` **Platform Event** (or Change Data Capture on the objects) at each hook → streamed into **Data Cloud** (formerly CDP/Genie) for unification + retention → dashboards in **CRM Analytics** (the native in-Salesforce analytics — formerly *Tableau CRM* / *Einstein Analytics* / *Wave*) and **Tableau** (Salesforce-owned since 2019). Platform-level telemetry the product itself trades in — API-limit usage, Apex governor breaches — comes from **Salesforce Shield Event Monitoring**.

**External / product-analytics option:** the exact same events POST to **Mixpanel / Amplitude / Segment** through the product's existing webhook + Named Credential channel (no new integration surface) — for teams standardized on those tools.

*Interview line:* "I'd instrument it with Platform Events into Data Cloud and visualize in CRM Analytics and Tableau — dogfooding Salesforce's own analytics stack — with Mixpanel/Amplitude available via the same webhook path. The Metrics tab you're seeing is the reference shape of those dashboards."

### How the *customer admin* measures success (≠ the internal Metrics tab)

The Metrics tab is the **vendor's** view (fleet health + adoption/retention). The **customer admin** has a different question — *"is MY org getting healthier, and is this saving me work?"* — and the answer must stay headless: **the admin never opens a metrics dashboard** (that would rebuild the thing we set out to kill). Their metrics are **pushed**, the same way findings are.

| | Customer admin (their org) | Vendor (internal Metrics tab) |
|---|---|---|
| Question | Is *my* org getting healthier / is this saving me work? | Is the fleet healthy / are customers adopting & retaining? |
| Scope | One org, outcome + ROI | Cross-customer + adoption/trust |
| Delivery | **Pushed** — scorecard in the digest (headless) | Pulled internal dashboard (CS/product) |

**What the admin measures:** health-score **trend** (the north star — 47→68 over a quarter), critical count ↓, risk posture (MFA coverage, over-privileged users revoked), **proactivity** (issues caught before they became incidents; time since last critical), their own time-to-remediate & % findings actioned, and **ROI** (reclaimed licenses $, storage reclaimed, audit-prep time saved).

**How, without a UI:**
1. **Every scan delivers the top-line metric** — score/grade/status lands in Slack/email each run.
2. **A pushed scorecard is their success report** — the email digest now leads with `YOUR HEALTH SCORECARD` (score · grade · status · counts). The *trend* form (score Δ, resolved/new/recurring, "0 incidents this month", "20 licenses reclaimed") is the productionization step — it needs persisted scan history.
3. **My Org is the optional pull surface** — the console is there as the audit/config view if they want to dig in; they never *have* to.

*Interview line:* "The customer admin never opens a metrics dashboard — that would break the headless promise. Their success metric is their org's health trend and risk reduction, pushed as a periodic scorecard, same delivery model as the findings. Score climbing month over month while they spend less time is the product working. The internal Metrics tab is *our* view of the fleet, not theirs."

---

## 11. What's real vs. productionization

| Real & live in the org | The productionization path |
|---|---|
| Scoring engine + **real live-org scan** for My Org (SOQL + OrgLimits) | *Deeper* detection (unused fields, orphaned flows, deprecated API versions) via the Tooling/Metadata API; swap the Portfolio mock personas for real customer scans |
| Native push: bell, email, Slack, webhook, self-service channels | Wire Tier-2 "approve" to the real remediation mutation (+ rollback) |
| Scheduled automation (`System.schedule`), config-driven | Per-segment weight profiles applied at onboarding |
| Agentforce agent + Flow fallback | Recipient groups / on-call rotation instead of single user |
| Tiered approvals with audit trail | Notification state-diffing (alert on deltas, not the same digest daily) |
| Routing matrix (gates all 3 channels) · deep-link CTA | Package hardening + clean install/upgrade flow |
| 60 tests / 89% coverage | — |

---

## 12. Testing

- **60 tests, 89% org-wide coverage.** Run: `sf apex run test --test-level RunLocalTests --code-coverage --wait 10 --target-org healthdev`.
- Notable coverage: the routing matrix gates **all** channels (a test enforces that `minimal` → email/bell skipped, Slack fires); the no-rules fallback; decided approvals don't re-nag; `decide()` rejects invalid status; Slack URL + email overrides round-trip; the built-in channel list reflects config.
- **Gotchas baked into the tests:** `CronTrigger` is setup-level state (not reset between runs) — schedule tests disable first; Queueable callout coverage needs `Test.setMock(HttpCalloutMock…)` and the enqueue is guarded by `!Test.isRunningTest()`; a `fieldPermissions` entry for a **required** field fails deploy (so `Webhook_URL__c`/`Finding_Title__c` are intentionally absent from the perm set); `@AuraEnabled(cacheable=true)` reads re-fetched after a DML must NOT be cacheable (stale-data bug).

---

## 13. Setup & deploy runbook

**One-time org setup (before demoing):**
- Setup → **Deliverability** = "All email" (new DE defaults to System-only and silently drops Apex email).
- Slack (optional): create the `SlackWebhook_Ext_Cred` External Credential (No Auth, principal `SlackWebhook`) + `Slack_Webhook` Named Credential (URL = full webhook, uncheck "Generate Authorization Header") → grant `SlackWebhook_Ext_Cred-SlackWebhook` in the permission set (note the **hyphen** format).
- Build the Agentforce agent (see `DEMO.md` §C — confirmed working) or use the **Health Scan (Flow)** fallback (Setup ▸ Flows ▸ *Health Scan (Flow)* ▸ Run — already deployed, no build step needed).

**Deploy (the golden sequence — because an active scheduled job blocks redeploying its dependency chain):**
```bash
sf apex run --file scripts/disable-automation.apex --target-org healthdev      # 1. stop the job
sf project deploy start --source-dir force-app --target-org healthdev --ignore-conflicts   # 2. deploy
sf apex run test --test-level RunLocalTests --code-coverage --wait 10 --target-org healthdev  # 3. test
sf apex run --file scripts/schedule-scan.apex --target-org healthdev            # 4. re-enable
```
LWC-only changes skip steps 1 & 4. Open the app: `sf org open --target-org healthdev --path lightning/app/Customer_Health`.

**Fresh-org caveat:** a clean scratch-org/package deploy currently fails on the permission set's `externalCredentialPrincipalAccesses` (the Slack External Credential was created by hand in `healthdev`, not captured in source). `healthdev` deploys fine. Making the package cleanly installable is a known follow-up.

---

## 14. Demo run of show

Full script + click-by-click in [`DEMO.md`](DEMO.md). The beats:
1. **Setup page** → configure the agent (monitoring, scan mode, frequency, detection categories, channels, routing floor, guardrails); Save writes `Health_Monitor_Config__mdt` via the Metadata API and reconciles the real `System.schedule` job — prove it in Setup → Scheduled Jobs.
2. **My Org → Run Scan Now** → real score + findings, pushed to Slack + email for real; the read-only automation status reflects the Setup config.
3. **Agentforce** → "Run a health scan for RedAlert Corp" → the agent calls the Apex, returns real JSON, and now delivers too.
4. **Approvals** → approve a Tier-2 finding → it moves to Recent Decisions with your name + timestamp.
5. **Close** → the thesis: we didn't build a better dashboard; we built the thing that means you never needed one.
> Keep **Setup → Scheduled Jobs** pre-opened; have the **Flow fallback / a pre-recorded agent trace** ready (Agentforce previews can be flaky).

---

## 15. Interviewer Q&A

The full set is in [`DEMO.md`](DEMO.md#qa-youll-get). The ones most likely to come up:
- **Why headless not a dashboard?** — attention is the scarce resource; a dashboard adds a thing to check, this removes the need.
- **Does approving actually deactivate the user?** — No. It records the governed decision + audit trail; execution is the deliberate next layer, not faked against synthetic data.
- **How does it scale to 50k?** — By not centralizing; N isolated per-org installs, each a single config-driven job in its own API budget.
- **How do you measure success with no UI?** — outcome + adoption metrics (above), not screen engagement.
- **Why no Approve/Reject in Slack?** — one-way webhook + a blind chat click has no evidence/audit; the message carries a CTA, the decision happens in the system of record.
- **Same alert every day — fatigue?** — approvals dedupe today; digest state-diffing (alert on deltas) is the next build.
- **Doesn't the agent need god-mode to remediate?** — least privilege + human-in-the-loop; the agent proposes, a human's context executes, every command audited.
- **Is it scanning a real org?** — mechanics are all real; the scanned dataset is mock personas; live Tooling/Metadata API is the productionization step.

---

## 16. Glossary

- **Apex** — Salesforce's server-side language.
- **LWC** — Lightning Web Component (the UI framework).
- **Custom Metadata Type (CMDT)** — deploy-time-ish config; editable in Setup, **readable** by Apex at runtime but **not writable** via DML.
- **List / Hierarchy Custom Setting** — config that **is** runtime-writable via DML (used for the routing matrix and the overrides). Exempt from CRUD/FLS.
- **Custom Object** — full record lifecycle + audit (used for approvals and channels).
- **Scheduled Apex / CronTrigger** — the headless cadence engine.
- **Queueable** — async Apex; used for callouts (Slack, webhooks) decoupled from the scan.
- **Named Credential / External Credential** — the secure, Setup-managed way to hold a callout endpoint + secret.
- **Remote Site Setting** — pre-authorizes a raw-URL callout domain.
- **`@InvocableMethod`** — an Apex method callable by Flow **and** Agentforce.
- **Agentforce / Einstein Trust Layer** — Salesforce's agent platform and its governance layer.
- **Custom Notification** — the native in-app bell + mobile push channel.

---

## 17. Known limitations & follow-ups

Deliberately **not** built (flagged as talking-track, too risky to bolt on pre-interview):
1. **Real remediation execution** (Tier-2 approve → actual org mutation + rollback) — the honest boundary.
2. **Notification state-diffing** (alert on new/changed/resolved, weekly full digest, snooze/accept-risk) — the biggest product follow-up.
3. **Multi-admin recipients** — group/queue/on-call instead of a single user + one email.
4. **Agent remediation privilege** — scoped permission set + per-action least privilege.
5. **Portfolio (`healthAdmin`) polish** — still uses bespoke CSS + cosmetic-only channel toggles; My Org is the star.
6. **CRUD/FLS enforcement** in `@AuraEnabled` controllers — prototype trade-off.
7. **Clean fresh-org deploy** — capture the Slack Named/External Credential in source (see §13 caveat).
8. **Live data source** — swap mock personas for Tooling/Metadata API queries.
