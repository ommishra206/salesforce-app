/**
 * HealthScanSchedule — the automated, config-driven scan. This is what a real admin
 * turns on ONCE (via HealthMonitoringAdmin.enableAutomatedMonitoring(), or natively
 * via Setup > Apex Classes > Schedule Apex) and never has to trigger manually again.
 * Every run re-reads Health_Monitor_Config__mdt, so flipping "Monitoring Enabled" off
 * — or changing channels/severity — takes effect on the very next scheduled run with
 * no redeploy.
 */
public with sharing class HealthScanSchedule implements Schedulable {
    public void execute(SchedulableContext ctx) {
        Health_Monitor_Config__mdt cfg = HealthMonitoringAdmin.getConfig();
        if (cfg != null && cfg.Monitoring_Enabled__c == false) {
            return; // admin turned monitoring off — skip this run entirely
        }
        // A REAL scan of this org — the automation watches the org it's installed in.
        HealthScanService.Report rpt = HealthOrgScanService.scanThisOrg();
        HealthApprovalService.syncApprovals(rpt.findings, rpt.persona);
        HealthAlertDispatcher.dispatchWithConfig(rpt, cfg);
    }
}
