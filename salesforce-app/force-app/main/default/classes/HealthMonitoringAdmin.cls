/**
 * HealthMonitoringAdmin — the "My Org" console's backend. This is the single-tenant
 * admin surface: what THIS org's own admin configures and sees, once this package is
 * installed in their org. No cross-customer visibility lives here — that's the
 * Portfolio (internal Customer Success) view, a different audience entirely.
 *
 * Config lives in Health_Monitor_Config__mdt, a Custom Metadata Type. It's editable
 * two ways: natively via Setup > Custom Metadata Types (zero code, always available),
 * or read-only display here with a one-click "Enable Automated Monitoring" action
 * that turns the configured cadence into a real Scheduled Apex job.
 */
public with sharing class HealthMonitoringAdmin {

    static final String CONFIG_NAME = 'Default_Config';
    static final String JOB_NAME = 'Health Monitor - Automated';

    public class AutomationStatus {
        @AuraEnabled public Boolean active;
        @AuraEnabled public String nextFireTime;
        @AuraEnabled public String cronExpression;
    }

    public static Health_Monitor_Config__mdt getConfig() {
        return Health_Monitor_Config__mdt.getInstance(CONFIG_NAME);
    }

    @AuraEnabled(cacheable=true)
    public static Health_Monitor_Config__mdt getConfigForUI() {
        return getConfig();
    }

    /** Runs one scan using this org's configured (or demo mock) profile — the manual
     *  override. Also syncs Tier-2 findings into the Pending Approvals queue, same as
     *  the automated run, so a manual click is enough to see a real approval appear. */
    @AuraEnabled
    public static HealthScanService.Report scanMyOrg() {
        Health_Monitor_Config__mdt cfg = getConfig();
        String profile = (cfg != null && String.isNotBlank(cfg.Mock_Profile__c)) ? cfg.Mock_Profile__c : 'RedAlert';
        HealthScanService.Report rpt = HealthScanService.scan(profile);
        HealthApprovalService.syncApprovals(rpt.findings, profile);
        return rpt;
    }

    @AuraEnabled(cacheable=true)
    public static AutomationStatus getAutomationStatus() {
        AutomationStatus status = new AutomationStatus();
        List<CronTrigger> jobs = [
            SELECT NextFireTime, CronExpression
            FROM CronTrigger
            WHERE CronJobDetail.Name = :JOB_NAME
            LIMIT 1
        ];
        status.active = !jobs.isEmpty();
        status.nextFireTime = jobs.isEmpty() ? null : String.valueOf(jobs[0].NextFireTime);
        status.cronExpression = jobs.isEmpty() ? null : jobs[0].CronExpression;
        return status;
    }

    /** Turns the configured cadence into a real Scheduled Apex job. Idempotent — re-clicking
     *  aborts any existing job and reschedules, so it's safe to call more than once. */
    @AuraEnabled
    public static AutomationStatus enableAutomatedMonitoring() {
        Health_Monitor_Config__mdt cfg = getConfig();
        String cadence = (cfg != null && String.isNotBlank(cfg.Scan_Cadence__c)) ? cfg.Scan_Cadence__c : 'Daily';
        String cron = cronForCadence(cadence);

        for (CronTrigger existing : [
            SELECT Id FROM CronTrigger WHERE CronJobDetail.Name = :JOB_NAME
        ]) {
            System.abortJob(existing.Id);
        }
        System.schedule(JOB_NAME, cron, new HealthScanSchedule());
        return getAutomationStatus();
    }

    @AuraEnabled
    public static void disableAutomatedMonitoring() {
        for (CronTrigger existing : [
            SELECT Id FROM CronTrigger WHERE CronJobDetail.Name = :JOB_NAME
        ]) {
            System.abortJob(existing.Id);
        }
    }

    static String cronForCadence(String cadence) {
        if (cadence == 'Hourly') return '0 0 * * * ?';
        if (cadence == 'Weekly') return '0 0 6 ? * MON';
        return '0 0 6 * * ?'; // Daily at 6 AM — the default
    }
}
