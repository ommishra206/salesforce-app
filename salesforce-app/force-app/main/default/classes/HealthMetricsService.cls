/**
 * HealthMetricsService — how you measure a HEADLESS product's success when there's
 * no admin dashboard to count logins against. Everything here is telemetry the
 * vendor already has: the current scan of every monitored org (outcomes) and the
 * real approval audit trail + config (adoption & trust). This is internal-only
 * instrumentation — never shipped to the customer admin.
 *
 * Honest scope: score-trend-over-time and MTTA percentiles need PERSISTED scan
 * history (a productionization step). What's computed here is point-in-time plus
 * decision metrics derived from the Health_Approval__c audit trail we already keep.
 */
public with sharing class HealthMetricsService {

    static final String JOB_NAME = 'Health Monitor - Automated';

    public class Metrics {
        // Outcome — current scan of all monitored orgs
        @AuraEnabled public Integer orgsMonitored;
        @AuraEnabled public Decimal avgScore;
        @AuraEnabled public Integer orgsAtRisk;      // status != HEALTHY
        @AuraEnabled public Integer openCriticals;   // total critical findings across orgs

        // Trust / action — real, from the Health_Approval__c audit trail
        @AuraEnabled public Integer approvalsPending;
        @AuraEnabled public Integer approvalsApproved;
        @AuraEnabled public Integer approvalsRejected;
        @AuraEnabled public Integer approvalsDecided;
        @AuraEnabled public Integer decisionRatePct;  // decided / total
        @AuraEnabled public Decimal avgHoursToDecide; // MTTA proxy (null if nothing decided yet)

        // Adoption
        @AuraEnabled public Boolean automationActive;
        @AuraEnabled public Integer channelsConnected; // enabled Health_Channel__c "other apps"
        @AuraEnabled public Integer builtInChannelsOn; // Slack/Email/Notification enabled in config
    }

    @AuraEnabled
    public static Metrics getMetrics() {
        Metrics m = new Metrics();

        // --- Outcome: scan every monitored org right now ---
        List<HealthScanService.Report> reports = HealthScanService.scanAll();
        Decimal sum = 0;
        Integer atRisk = 0, crit = 0;
        for (HealthScanService.Report r : reports) {
            sum += r.score;
            if (r.status != 'HEALTHY') atRisk++;
            crit += r.criticalCount;
        }
        m.orgsMonitored = reports.size();
        m.avgScore = reports.isEmpty() ? 0 : (sum / reports.size()).setScale(1);
        m.orgsAtRisk = atRisk;
        m.openCriticals = crit;

        // --- Trust / action: real approval records ---
        Integer pending = 0, approved = 0, rejected = 0, decidedForTime = 0;
        Long totalMs = 0;
        for (Health_Approval__c a : [
            SELECT Status__c, CreatedDate, Decided_Date__c FROM Health_Approval__c
        ]) {
            if (a.Status__c == 'Approved') approved++;
            else if (a.Status__c == 'Rejected') rejected++;
            else pending++;
            if (a.Decided_Date__c != null) {
                totalMs += (a.Decided_Date__c.getTime() - a.CreatedDate.getTime());
                decidedForTime++;
            }
        }
        m.approvalsPending = pending;
        m.approvalsApproved = approved;
        m.approvalsRejected = rejected;
        m.approvalsDecided = approved + rejected;
        Integer total = pending + approved + rejected;
        m.decisionRatePct = total == 0 ? 0 : (Integer) ((((Decimal) (approved + rejected)) / total) * 100).round();
        m.avgHoursToDecide = decidedForTime == 0
            ? null
            : (((Decimal) totalMs) / decidedForTime / 3600000).setScale(1);

        // --- Adoption ---
        m.automationActive = ![SELECT Id FROM CronTrigger WHERE CronJobDetail.Name = :JOB_NAME LIMIT 1].isEmpty();
        m.channelsConnected = [SELECT COUNT() FROM Health_Channel__c WHERE Enabled__c = true];
        Health_Monitor_Config__mdt cfg = Health_Monitor_Config__mdt.getInstance('Default_Config');
        Integer builtins = 0;
        if (cfg != null) {
            if (cfg.Slack_Enabled__c) builtins++;
            if (cfg.Email_Enabled__c) builtins++;
            if (cfg.Notification_Enabled__c) builtins++;
        }
        m.builtInChannelsOn = builtins;

        return m;
    }
}
