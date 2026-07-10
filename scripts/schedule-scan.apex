// Anonymous Apex — the scripted equivalent of clicking "Enable Automated Monitoring"
// in the My Org console. Reads Health_Monitor_Config__mdt for the cadence, aborts any
// existing "Health Monitor - Automated" job, and reschedules — safe to run more than once.
// Usage: sf apex run --file scripts/schedule-scan.apex --target-org devorg
HealthMonitoringAdmin.AutomationStatus status = HealthMonitoringAdmin.enableAutomatedMonitoring(null);
System.debug('=== automation active: ' + status.active + ' | next run: ' + status.nextFireTime + ' | cron: ' + status.cronExpression);
System.debug('=== see Setup -> Scheduled Jobs for the real CronTrigger this created.');
