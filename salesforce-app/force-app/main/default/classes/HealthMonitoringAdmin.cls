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
        @AuraEnabled public String cadence;   // the frequency in effect (Hourly…Weekly)
    }

    public class ScanAndDispatchResult {
        @AuraEnabled public HealthScanService.Report report;
        @AuraEnabled public HealthAlertDispatcher.DispatchResult dispatch;
    }

    public static Health_Monitor_Config__mdt getConfig() {
        return Health_Monitor_Config__mdt.getInstance(CONFIG_NAME);
    }

    @AuraEnabled(cacheable=true)
    public static Health_Monitor_Config__mdt getConfigForUI() {
        return getConfig();
    }

    /** Runs one REAL scan of THIS org (live SOQL + OrgLimits) — the manual trigger.
     *  Does everything the automated run does: syncs Tier-2 findings into Pending
     *  Approvals AND pushes to every enabled channel. A manual scan is "do it now" for
     *  the exact same headless pipeline, not a silent preview. (The mock personas live
     *  on the Portfolio tab and in the Agentforce action, not here.) */
    @AuraEnabled
    public static ScanAndDispatchResult scanMyOrg() {
        Health_Monitor_Config__mdt cfg = getConfig();
        HealthScanService.Report rpt = HealthOrgScanService.scanThisOrg();
        HealthApprovalService.syncApprovals(rpt.findings, rpt.persona);

        ScanAndDispatchResult out = new ScanAndDispatchResult();
        out.report = rpt;
        out.dispatch = HealthAlertDispatcher.dispatchWithConfig(rpt, cfg);
        return out;
    }

    // NOT cacheable: the console re-reads this right after enabling/disabling the
    // scheduled job, so a cacheable read would show stale "still running / not running"
    // state that contradicts the toast and the real CronTrigger.
    @AuraEnabled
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
        status.cadence = effectiveCadence();
        return status;
    }

    /** The scan frequency in effect: the runtime override (editable from the console)
     *  if set, else the Custom Metadata value, else Daily. */
    public static String effectiveCadence() {
        Health_Overrides__c o = Health_Overrides__c.getOrgDefaults();
        if (o != null && String.isNotBlank(o.Scan_Cadence__c)) {
            return o.Scan_Cadence__c;
        }
        Health_Monitor_Config__mdt cfg = getConfig();
        return (cfg != null && String.isNotBlank(cfg.Scan_Cadence__c)) ? cfg.Scan_Cadence__c : 'Daily';
    }

    /** Turns the chosen cadence into a real Scheduled Apex job. Pass a cadence to set the
     *  frequency (Hourly / Every6Hours / Every12Hours / Daily / Weekly) — it's saved to the
     *  runtime override, so changing it here reschedules the ONE org-level job (My Org and
     *  Portfolio share it). Pass null/blank to (re)enable at the current frequency.
     *  Idempotent — aborts any existing job and reschedules, safe to call repeatedly. */
    @AuraEnabled
    public static AutomationStatus enableAutomatedMonitoring(String cadence) {
        if (String.isNotBlank(cadence)) {
            Health_Overrides__c o = Health_Overrides__c.getOrgDefaults();
            if (o == null) {
                o = new Health_Overrides__c();
            }
            if (o.Id == null) {
                o.SetupOwnerId = UserInfo.getOrganizationId();
            }
            o.Scan_Cadence__c = cadence;
            upsert o;
        }
        String cron = cronForCadence(effectiveCadence());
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

    // Package-visible so the Customer Health Setup controller can reschedule the one
    // org-level job to match a saved cadence without duplicating the mapping.
    public static String cronForCadence(String cadence) {
        if (cadence == 'Hourly') return '0 0 * * * ?';
        if (cadence == 'Every6Hours') return '0 0 0,6,12,18 * * ?';
        if (cadence == 'Every12Hours') return '0 0 0,12 * * ?';
        if (cadence == 'Weekly') return '0 0 6 ? * MON';
        if (cadence == 'Monthly') return '0 0 6 1 * ?'; // 6 AM on the 1st of each month
        return '0 0 6 * * ?'; // Daily at 6 AM — the default
    }
}
