# Customer Health Agent — native Salesforce package

A deployable Salesforce DX package: the Headless Customer Health Agent as native
Apex + LWC + Agentforce-callable action + native delivery, for an Agentforce
Developer Edition org.

**Actor model:** this package is built to be installed once inside **each customer's
own org** — no cross-customer visibility inside an install. The console has two tabs:
**My Org** (single-tenant — what a real customer's admin sees and configures) and
**Portfolio** (the vendor's own internal Customer Success view, never seen by a
customer). See `../DEMO_SALESFORCE.md` for the full reasoning.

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
  - `HealthScanService` — scoring engine, 3 deterministic personas
  - `HealthScanAction` — `@InvocableMethod` for Agentforce/Flow
  - `HealthMonitoringAdmin` — the "My Org" backend: read config, run a manual scan (dispatches to every enabled channel, same pipeline as the schedule — not a silent preview), turn automation on/off (`System.schedule`)
  - `HealthAlertDispatcher` — Custom Notification + Email + Slack + generic Webhook, config-gated per channel; email digest itemizes only findings the routing matrix routes there
  - `HealthScanSchedule` — the real automation; re-reads `Health_Monitor_Config__mdt` on every run
  - `HealthRoutingService` — the routing matrix (category x severity -> channels): `getMatrix`/`saveRule`/`applyPreset` over `Health_Routing_Rule__c`
  - `HealthApprovalService` — the real Tier-2 guardrail: `syncApprovals()` (one `Health_Approval__c` per Tier-2 finding, deduped) + `decide()` (Approve/Reject, with audit trail)
  - `SlackNotifier` — Queueable callout via the `Slack_Webhook` Named Credential
  - `GenericWebhookNotifier` — the "other apps" channel: identical shape to `SlackNotifier`, but the Named Credential name comes from config (`Webhook_Credential_Name__c`) instead of being hardcoded — Teams, PagerDuty, ServiceNow, a SIEM, or webhook.site are all "create a Named Credential, put its name in config," zero new Apex
  - `HealthScanServiceTest` + `HealthMonitoringAdminTest` + `HealthRoutingServiceTest` + `HealthApprovalServiceTest` — 31 tests, 90% org-wide coverage
- **objects/Health_Monitor_Config__mdt/** + **customMetadata/** — this org's own settings (monitoring on/off, cadence, channel toggles incl. the generic webhook, alert email), editable natively via Setup or displayed in My Org
- **objects/Health_Routing_Rule__c/** — a **List Custom Setting** (not CMDT — it needs live click-to-save writes, which only a Custom Setting/Custom Object supports at runtime)
- **objects/Health_Approval__c/** — a **Custom Object** (has a lifecycle + audit trail, unlike config) holding Tier-2 findings awaiting human approval
- **lwc/** — built with real SLDS/Lightning base components (`slds-badge`/`slds-theme_*`,
  `lightning-button-icon-stateful`, `slds-scoped-notification`, `slds-box`/`slds-media`)
  rather than bespoke CSS, so it inherits Salesforce's own visual language, spacing
  scale, and dark-mode support instead of fighting it
  - `customerHealthConsole` — the container: a `lightning-tabset` with My Org + Portfolio
  - `healthMyOrg` — single-tenant console (config display, manual scan, automation toggle, pending approvals, routing matrix)
  - `healthApprovals` — the real Approve/Reject list, embedded inside My Org (not Slack — see DEMO_SALESFORCE.md Q&A for why)
  - `healthRoutingMatrix` — the interactive category x severity grid; each cell is a real `lightning-button-icon-stateful` toggle, not a custom `<button>`
  - `healthAdmin` — the Portfolio view (unchanged): cross-customer comparison for internal ops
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
Every one of these accepts a plain JSON POST — so there's one generic channel instead
of bespoke code per vendor:
1. Setup → Named Credentials → create one pointing at that app's webhook/ingest URL
   (Teams incoming webhook, PagerDuty Events API, a SIEM endpoint, or a free
   [webhook.site](https://webhook.site) URL to demo with).
2. Setup → Custom Metadata Types → Health Monitor Config → Manage Records → Edit
   `Default_Config`: set **Webhook Named Credential** to that credential's API name,
   check **Webhook Enabled**.
3. Click **Run Scan Now** in My Org (or wait for the scheduled run) — the JSON summary
   (`eventType`, `orgName`, `score`, `grade`, `status`, finding counts) lands there.
No Apex change for a new destination — only a new Named Credential + one config edit.

## Finish setup + demo
See [`../DEMO_SALESFORCE.md`](../DEMO_SALESFORCE.md) for email/Slack config, the
Agentforce Studio agent build, and the end-to-end demo script.
Full research + verified build/deploy playbook: [`../SALESFORCE_DEPLOY_PLAYBOOK.md`](../SALESFORCE_DEPLOY_PLAYBOOK.md).
