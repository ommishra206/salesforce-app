# Customer Health Agent — native Salesforce package

A deployable Salesforce DX package: the Headless Customer Health Agent as native
Apex + LWC + Agentforce-callable action + native delivery, for an Agentforce
Developer Edition org.

## Deploy
```bash
sf org login web --alias healthdev --set-default          # authenticate your org
sf project deploy start --source-dir force-app --target-org healthdev
sf org assign permset --name Customer_Health_Admin --target-org healthdev
sf apex run --file scripts/run-scan.apex --target-org healthdev   # scan + dispatch
sf org open --target-org healthdev --path lightning/app/Customer_Health
```

## Components (`force-app/main/default/`)
- **classes/** — `HealthScanService` (scoring engine, 3 personas), `HealthScanAction`
  (`@InvocableMethod` for Agentforce/Flow), `HealthAlertDispatcher` (Custom
  Notification + Email + Slack), `SlackNotifier` (Queueable callout),
  `HealthScanSchedule` (cadence), `HealthScanServiceTest` (9 tests, 87% coverage).
- **lwc/healthAdmin/** — the admin console UI.
- **flexipages / tabs / applications** — the Customer Health Lightning app.
- **permissionsets/** — `Customer_Health_Admin`.
- **notificationtypes/** — `Customer_Health_Alert` custom notification.

## Personas (deterministic mock — mirrors the Python engine)
GreenField 100/A/HEALTHY · RedAlert 12.5/F/CRITICAL · BigCo 47.9/D/CRITICAL.

## Finish setup + demo
See [`../DEMO_SALESFORCE.md`](../DEMO_SALESFORCE.md) for email/Slack config, the
Agentforce Studio agent build, and the end-to-end demo script.
Full research + verified build/deploy playbook: [`../SALESFORCE_DEPLOY_PLAYBOOK.md`](../SALESFORCE_DEPLOY_PLAYBOOK.md).
