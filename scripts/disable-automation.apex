// Anonymous Apex — turn off automated monitoring. Needed before redeploying any
// Apex class HealthScanSchedule depends on, since Salesforce blocks deploys that
// touch a class an active scheduled job references.
// Usage: sf apex run --file scripts/disable-automation.apex --target-org devorg
HealthMonitoringAdmin.disableAutomatedMonitoring();
System.debug('=== automation disabled — safe to redeploy now. Re-enable with scripts/schedule-scan.apex');
