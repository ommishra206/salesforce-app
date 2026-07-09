# Customer Health Agent — native Salesforce package

A deployable Salesforce DX package: the Headless Customer Health Agent as native
Apex + LWC + Agentforce-callable action + native delivery, for an Agentforce
Developer Edition org.

> **📘 Start here:** [`PROJECT_GUIDE.md`](PROJECT_GUIDE.md) is the single end-to-end
> document — architecture, every component, data model, setup, demo, trust, scale,
> metrics, Q&A, and glossary. This README is the quick component reference; `DEMO.md`
> is the click-by-click demo script.

**Actor model:** this package is built to be installed once inside **each customer's
own org** — no cross-customer visibility inside an install. The console has two tabs:
**My Org** (single-tenant — what a real customer's admin sees and configures) and
**Portfolio** (the vendor's own internal Customer Success view, never seen by a
customer). See [`DEMO.md`](DEMO.md) for the full reasoning.

## Deploy
```bash
sf org login web --alias healthdev --set-default          # authenticate your org
sf project deploy start --source-dir force-app --target-org healthdev
sf org assign permset --name Customer_Health_Admin --target-org healthdev
sf apex run --file scripts/run-scan.apex --target-org healthdev        # manual scan + dispatch
sf apex run --file scripts/schedule-scan.apex --target-org healthdev   # turn on real automation
sf org open --target-org healthdev --path lightning/app/Customer_Health
```

## Components (`force-app/main/default/`)
- **classes/**
  - `HealthOrgScanService` — the **real live scan of this org** (`scanThisOrg()`, SOQL + OrgLimits): real org name + real findings; powers My Org + the scheduled job
  - `HealthScanService` — scoring engine + the 3 deterministic Portfolio personas
  - `HealthScanAction` — `@InvocableMethod` for Agentforce/Flow
  - `HealthMonitoringAdmin` — the "My Org" backend: read config, run a manual scan (dispatches to every enabled channel, same pipeline as the schedule — not a silent preview), turn automation on/off (`System.schedule`)
  - `HealthAlertDispatcher` — Custom Notification + Email + Slack + generic Webhook, config-gated per channel; email digest itemizes only findings the routing matrix routes there
  - `HealthScanSchedule` — the real automation; re-reads `Health_Monitor_Config__mdt` on every run
  - `HealthRoutingService` — the routing matrix (category x severity -> channels): `getMatrix`/`saveRule`/`applyPreset` over `Health_Routing_Rule__c`
  - `HealthApprovalService` — the real Tier-2 guardrail: `syncApprovals()` (one `Health_Approval__c` per Tier-2 finding, deduped) + `decide()` (Approve/Reject, with audit trail)
  - `SlackNotifier` — Queueable callout via the `Slack_Webhook` Named Credential
  - `GenericWebhookNotifier` — the org-wide "other apps" channel driven by config: identical shape to `SlackNotifier`, but the Named Credential name comes from `Webhook_Credential_Name__c` instead of being hardcoded
  - `HealthChannelService` + `CustomChannelNotifier` — **self-service** "Other Apps": `getChannels`/`saveChannel`/`deleteChannel`/`setEnabled`/`testChannel` (a synchronous callout for immediate pass/fail) over `Health_Channel__c`; `dispatchToAll()` fans a scan's JSON summary out to every enabled row's stored URL
  - `HealthMetricsService` — `getMetrics()` for the Metrics tab: outcome metrics (from a live scan of all orgs) + adoption/trust metrics (from the `Health_Approval__c` audit trail, config, and CronTrigger) — how you measure a headless product with no UI
  - `HealthScanServiceTest` + `HealthMonitoringAdminTest` + `HealthRoutingServiceTest` + `HealthApprovalServiceTest` + `HealthChannelServiceTest` + `HealthMetricsServiceTest` + `HealthOrgScanServiceTest` + `CustomerHealthAgentSetupControllerTest` — 60 tests, 89% org-wide coverage
- **objects/Health_Monitor_Config__mdt/** + **customMetadata/** — this org's own settings (monitoring on/off, cadence, channel toggles incl. the generic webhook, alert email), editable natively via Setup or displayed in My Org
- **objects/Health_Routing_Rule__c/** — a **List Custom Setting** (not CMDT — it needs live click-to-save writes, which only a Custom Setting/Custom Object supports at runtime)
- **objects/Health_Approval__c/** — a **Custom Object** (has a lifecycle + audit trail, unlike config) holding Tier-2 findings awaiting human approval
- **objects/Health_Channel__c/** — a **Custom Object** holding admin-added "Other Apps" destinations (`Channel_Type__c`, `Webhook_URL__c`, `Enabled__c`, `Last_Test_Status__c`). The URL is a plain field, not a Named Credential, by design — see "Other apps" below for the trade-off.
- **remoteSiteSettings/** — `Health_Webhook_Site` (`webhook.site`) and `Health_PagerDuty` (`events.pagerduty.com`), pre-authorized so the two common demo/production destinations work with zero extra Setup steps
- **lwc/** — built with real SLDS/Lightning base components (`slds-badge`/`slds-theme_*`,
  `lightning-button-icon-stateful`, `slds-scoped-notification`, `slds-box`/`slds-media`)
  rather than bespoke CSS, so it inherits Salesforce's own visual language, spacing
  scale, and dark-mode support instead of fighting it
  - `customerHealthAgentSetup` — the **Customer Health Setup** page (its own tab): a product-style hero (status, last scan, health score, monitoring mode, channels, automation) over seven config sections (Monitoring, Health Profile, Detection Categories, Notification Channels, Routing, Guardrails). The single source of truth for policy — reads from and saves to `Health_Monitor_Config__mdt` (via the Metadata API); no business logic lives here.
  - `customerHealthConsole` — the container: a `lightning-tabset` with My Org + Portfolio + Metrics (the latter two internal-only)
  - `healthMyOrg` — single-tenant **operational cockpit** (manual scan, pending approvals, routing matrix, other apps) plus read-only monitoring/automation status. Policy toggles all live on the Setup page now — this tab reflects config, it doesn't set it.
  - `healthScheduler` — a reusable **read-only automation-status** card (running? cadence? next run?) embedded in both My Org and Portfolio, pointing back to the Setup page for changes. (Used to be an interactive frequency picker before the Setup page existed — moved there so there's one source of truth for policy.)
  - `healthApprovals` — the real Approve/Reject list plus a Recent Decisions history, embedded inside My Org (not Slack — see DEMO.md Q&A for why)
  - `healthRoutingMatrix` — a category-grouped permissions grid: one card per category, one row per severity, one labeled `lightning-input type="toggle"` column per channel, and a live "N of 9 routed" summary badge per category
  - `healthChannels` — the "Other Apps" list + add form: Save/Test/Enable/Remove against `Health_Channel__c`
  - `healthAdmin` — the Portfolio view (SLDS): cross-customer worst-first triage table + drill-in + push, for internal ops
  - `healthMetrics` — the Metrics tab: SLDS stat tiles for outcome + adoption/trust metrics, plus the measurement framework
- **flows/Health_Scan_Flow.flow-meta.xml** — a real, deployed **Screen Flow**: input screen (org to scan) → Action element calling `HealthScanAction` (the same invocable Agentforce uses) → result screen (score/grade/status/critical count/summary). The literal zero-AI-dependency fallback — Setup ▸ Flows ▸ *Health Scan (Flow)* ▸ Run.
- **flexipages / tabs / applications** — the Customer Health Lightning app
- **permissionsets/** — `Customer_Health_Admin`
- **notificationtypes/** — `Customer_Health_Alert` custom notification

## Personas (deterministic mock — mirrors the Python engine)
GreenField 100/A/HEALTHY · RedAlert 12.5/F/CRITICAL · BigCo 47.9/D/CRITICAL.

## Automation
```bash
sf apex run --file scripts/schedule-scan.apex --target-org healthdev
sf data query --query "SELECT CronJobDetail.Name, NextFireTime, State FROM CronTrigger WHERE CronJobDetail.Name = 'Health Monitor - Automated'" --target-org healthdev
```
This is a real `System.schedule` call, idempotent (re-running it aborts and reschedules rather than erroring). It reads `Health_Monitor_Config__mdt` on every run, so config changes take effect on the next fire with no redeploy.

**Note:** an active scheduled job blocks redeploying any Apex class it depends on
(`HealthScanSchedule` and everything it calls). If a deploy fails with
"This schedulable class has jobs pending or in progress," run
`sf apex run --file scripts/disable-automation.apex` (or call
`HealthMonitoringAdmin.disableAutomatedMonitoring()`), redeploy, then
`sf apex run --file scripts/schedule-scan.apex` to turn it back on.

## Routing matrix
```bash
sf apex run --file scripts/seed-routing-matrix.apex --target-org healthdev   # seed "sensible" preset
```
Category x severity -> channel routing, editable live from the "My Org" console (a
List Custom Setting, not CMDT — see the note above on why). Presets: `sensible`,
`security-first`, `minimal` (`HealthRoutingService.applyPreset(name)`).

## Other apps (Teams, PagerDuty, ServiceNow, a SIEM, webhook.site)
Self-service, from the **Other Apps** section in My Org — no Setup trip, no Apex, no deploy:
1. Click **+ Add Channel**, give it a name/type, paste the destination's webhook URL, Save.
2. Click **Test** — this fires a real synchronous callout and shows the actual result
   (`OK (200) ...` or the exact platform error) via `Last_Test_Status__c`.
3. Every enabled channel gets every future scan's JSON summary automatically.

**The one honest platform limit:** Apex cannot call out to a domain that isn't
pre-authorized via a Remote Site Setting or Named Credential — a hard Salesforce
security boundary against arbitrary-URL exfiltration, not a design gap. `webhook.site`
and PagerDuty's API domain ship pre-authorized in `remoteSiteSettings/` for zero-setup
demos. A genuinely new domain (a customer's own Teams tenant, their ServiceNow
instance) needs exactly one admin step — Setup → Remote Site Settings → New — and
Test will say so explicitly if it's missing, instead of failing silently. Creating that
Remote Site Setting *programmatically* at runtime is possible via the async Metadata
API, but that's meaningfully more complexity for one Setup click saved.

For an org-wide channel driven by config instead of a per-row admin UI, `Webhook_Credential_Name__c` + `GenericWebhookNotifier` (Custom Metadata + a real Named Credential) is still available — see `HealthAlertDispatcher`.

## Finish setup + demo
See [`DEMO.md`](DEMO.md) for the full build journey, one-time org setup (email/Slack/
Agentforce), the end-to-end speaker-note demo script, and anticipated interviewer Q&A —
everything Salesforce-specific in one place.
Original pre-build feasibility research: [`../SALESFORCE_DEPLOY_PLAYBOOK.md`](../SALESFORCE_DEPLOY_PLAYBOOK.md) (superseded by what's actually built — kept for the research trail).
