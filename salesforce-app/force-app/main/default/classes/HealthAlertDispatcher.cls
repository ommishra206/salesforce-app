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

    public static DispatchResult dispatch(HealthScanService.Report rpt, String emailTo) {
        DispatchResult out = new DispatchResult();
        List<String> notes = new List<String>();

        // 1) Custom Notification (bell + mobile) — in-app, no external dependency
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

        // 2) Email
        try {
            String to = String.isBlank(emailTo) ? UserInfo.getUserEmail() : emailTo;
            Messaging.SingleEmailMessage m = new Messaging.SingleEmailMessage();
            m.setToAddresses(new List<String>{ to });
            m.setSubject('[Salesforce Health] ' + rpt.orgName + ' — ' + rpt.score + '/100 (Grade ' + rpt.grade + ')');
            m.setPlainTextBody(buildEmailBody(rpt));
            m.setSaveAsActivity(false);
            if (!Test.isRunningTest()) {
                Messaging.sendEmail(new List<Messaging.SingleEmailMessage>{ m });
            }
            out.emailSent = true;
            notes.add('email sent to ' + to);
        } catch (Exception e) {
            notes.add('email error (check Deliverability = All email): ' + e.getMessage());
        }

        // 3) Slack — async callout via Named Credential
        try {
            if (!Test.isRunningTest()) {
                System.enqueueJob(new SlackNotifier(buildSlackText(rpt)));
            }
            out.slackQueued = true;
            notes.add('slack callout enqueued');
        } catch (Exception e) {
            notes.add('slack enqueue error: ' + e.getMessage());
        }

        out.message = String.join(notes, ' · ');
        return out;
    }

    static String buildEmailBody(HealthScanService.Report rpt) {
        String b = rpt.summary + '\n\nTop findings:\n';
        Integer shown = 0;
        for (HealthScanService.Finding f : rpt.findings) {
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
