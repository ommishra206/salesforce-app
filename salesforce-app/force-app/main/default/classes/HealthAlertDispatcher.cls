/**
 * HealthAlertDispatcher — pushes a scored report to the delivery channels.
 * Every channel is defensive: a missing Custom Notification Type, blocked
 * email deliverability, or an unconfigured Slack Named Credential degrades
 * gracefully (logged, never throws) so a demo never hard-fails.
 */
public with sharing class HealthAlertDispatcher {

    public class DispatchResult {
        @AuraEnabled public Boolean notificationSent = false;
        @AuraEnabled public Boolean emailSent = false;
        @AuraEnabled public Boolean slackQueued = false;
        @AuraEnabled public String message;
    }

    static final String NOTIF_TYPE = 'Customer_Health_Alert';

    /** LWC-callable: scan a persona and dispatch to all channels. */
    @AuraEnabled
    public static DispatchResult sendAlerts(String persona, String emailTo) {
        HealthScanService.Report rpt = HealthScanService.scan(persona);
        return dispatch(rpt, emailTo);
    }

    /** Manual/legacy entry point — every channel attempted, no config gating. */
    public static DispatchResult dispatch(HealthScanService.Report rpt, String emailTo) {
        return doDispatch(rpt, emailTo, true, true, true, null);
    }

    /** The automated entry point — gated by this org's own Health_Monitor_Config__mdt.
     *  Only attempts the channels the admin turned on, only mails the configured
     *  address, and only surfaces findings at or above the configured severity. */
    public static DispatchResult dispatchWithConfig(HealthScanService.Report rpt, Health_Monitor_Config__mdt cfg) {
        if (cfg == null) {
            return doDispatch(rpt, null, true, true, true, null);
        }
        return doDispatch(rpt, cfg.Alert_Email__c, cfg.Notification_Enabled__c, cfg.Email_Enabled__c, cfg.Slack_Enabled__c, cfg.Minimum_Severity__c);
    }

    static DispatchResult doDispatch(HealthScanService.Report rpt, String emailTo, Boolean notifOn, Boolean emailOn, Boolean slackOn, String minSeverity) {
        DispatchResult out = new DispatchResult();
        List<String> notes = new List<String>();
        List<HealthScanService.Finding> digestFindings = filterBySeverity(rpt.findings, minSeverity);

        // 1) Custom Notification (bell + mobile) — in-app, no external dependency
        if (notifOn == true) {
            try {
                List<CustomNotificationType> types = [
                    SELECT Id FROM CustomNotificationType WHERE DeveloperName = :NOTIF_TYPE LIMIT 1
                ];
                if (!types.isEmpty()) {
                    Messaging.CustomNotification n = new Messaging.CustomNotification();
                    n.setNotificationTypeId(types[0].Id);
                    n.setTitle('Health ' + rpt.grade + ' — ' + rpt.orgName);
                    n.setBody(rpt.criticalCount + ' critical finding(s). Score ' + rpt.score + '/100 (' + rpt.status + ').');
                    n.setTargetId(UserInfo.getUserId());
                    n.send(new Set<String>{ UserInfo.getUserId() });
                    out.notificationSent = true;
                    notes.add('custom notification sent');
                } else {
                    notes.add('notification type ' + NOTIF_TYPE + ' not found (create in Notification Builder)');
                }
            } catch (Exception e) {
                notes.add('notification error: ' + e.getMessage());
            }
        } else {
            notes.add('notification skipped (disabled in config)');
        }

        // 2) Email
        if (emailOn == true) {
            try {
                String to = String.isBlank(emailTo) ? UserInfo.getUserEmail() : emailTo;
                Messaging.SingleEmailMessage m = new Messaging.SingleEmailMessage();
                m.setToAddresses(new List<String>{ to });
                m.setSubject('[Salesforce Health] ' + rpt.orgName + ' — ' + rpt.score + '/100 (Grade ' + rpt.grade + ')');
                m.setPlainTextBody(buildEmailBody(rpt, digestFindings));
                m.setSaveAsActivity(false);
                if (!Test.isRunningTest()) {
                    Messaging.sendEmail(new List<Messaging.SingleEmailMessage>{ m });
                }
                out.emailSent = true;
                notes.add('email sent to ' + to);
            } catch (Exception e) {
                notes.add('email error (check Deliverability = All email): ' + e.getMessage());
            }
        } else {
            notes.add('email skipped (disabled in config)');
        }

        // 3) Slack — async callout via Named Credential
        if (slackOn == true) {
            try {
                if (!Test.isRunningTest()) {
                    System.enqueueJob(new SlackNotifier(buildSlackText(rpt)));
                }
                out.slackQueued = true;
                notes.add('slack callout enqueued');
            } catch (Exception e) {
                notes.add('slack enqueue error: ' + e.getMessage());
            }
        } else {
            notes.add('slack skipped (disabled in config)');
        }

        out.message = String.join(notes, ' · ');
        return out;
    }

    static final Map<String, Integer> SEVERITY_RANK = new Map<String, Integer>{ 'info' => 0, 'warning' => 1, 'critical' => 2 };

    static List<HealthScanService.Finding> filterBySeverity(List<HealthScanService.Finding> findings, String minSeverity) {
        if (String.isBlank(minSeverity) || !SEVERITY_RANK.containsKey(minSeverity)) {
            return findings;
        }
        Integer floor = SEVERITY_RANK.get(minSeverity);
        List<HealthScanService.Finding> out = new List<HealthScanService.Finding>();
        for (HealthScanService.Finding f : findings) {
            if (SEVERITY_RANK.containsKey(f.severity) && SEVERITY_RANK.get(f.severity) >= floor) {
                out.add(f);
            }
        }
        return out;
    }

    static String buildEmailBody(HealthScanService.Report rpt, List<HealthScanService.Finding> digestFindings) {
        String b = rpt.summary + '\n\nTop findings:\n';
        Integer shown = 0;
        for (HealthScanService.Finding f : digestFindings) {
            if (f.severity == 'critical' && shown < 5) {
                b += '  • [' + f.severity.toUpperCase() + '] ' + f.title + '\n      → ' + f.suggestedAction + '\n';
                shown++;
            }
        }
        b += '\nHeadless Salesforce Customer Health Agent · no dashboard login required.';
        return b;
    }

    static String buildSlackText(HealthScanService.Report rpt) {
        String emoji = rpt.score >= 85 ? ':white_check_mark:' : (rpt.score >= 65 ? ':warning:' : ':rotating_light:');
        return emoji + ' *Salesforce Health — ' + rpt.orgName + '*\n'
            + 'Score *' + rpt.score + '/100* (Grade ' + rpt.grade + ') · Status *' + rpt.status + '*\n'
            + rpt.criticalCount + ' critical · ' + rpt.warningCount + ' warning · ' + rpt.infoCount + ' info';
    }
}
