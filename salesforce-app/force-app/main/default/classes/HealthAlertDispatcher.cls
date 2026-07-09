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
        @AuraEnabled public Boolean webhookQueued = false;
        @AuraEnabled public Integer customChannelsQueued = 0;
        @AuraEnabled public String message;
    }

    static final String NOTIF_TYPE = 'Customer_Health_Alert';

    /** LWC-callable: scan a persona and dispatch to all channels. */
    @AuraEnabled
    public static DispatchResult sendAlerts(String persona, String emailTo) {
        HealthScanService.Report rpt = HealthScanService.scan(persona);
        return dispatch(rpt, emailTo);
    }

    /** Manual/legacy entry point — every channel attempted, no config or routing-matrix
     *  gating. Used by the Portfolio (internal ops) view, which pushes for whichever
     *  example customer is selected — there's no single "this org's" routing matrix
     *  that could apply across multiple simulated customers. */
    public static DispatchResult dispatch(HealthScanService.Report rpt, String emailTo) {
        return doDispatch(rpt, emailTo, true, true, true, false, false, null);
    }

    /** The automated entry point — gated by this org's own Health_Monitor_Config__mdt
     *  AND the Health_Routing_Rule__c matrix. Only attempts the channels the admin
     *  turned on globally, only mails the configured address, and each channel's
     *  digest only itemizes findings whose (category, severity) routes there. The
     *  webhook channel is the "other apps" story: point Webhook_Credential_Name__c
     *  at ANY Named Credential — Teams, PagerDuty, ServiceNow, a SIEM, webhook.site —
     *  and it fires the same JSON payload, no new Apex per destination. */
    public static DispatchResult dispatchWithConfig(HealthScanService.Report rpt, Health_Monitor_Config__mdt cfg) {
        if (cfg == null) {
            return doDispatch(rpt, HealthChannelService.effectiveAlertEmail(null), true, true, true, false, false, null);
        }
        // Prefer the runtime email override (editable from the console) over the CMDT value.
        String emailTo = HealthChannelService.effectiveAlertEmail(cfg.Alert_Email__c);
        return doDispatch(
            rpt, emailTo, cfg.Notification_Enabled__c, cfg.Email_Enabled__c, cfg.Slack_Enabled__c,
            true, cfg.Webhook_Enabled__c, cfg.Webhook_Credential_Name__c
        );
    }

    static DispatchResult doDispatch(HealthScanService.Report rpt, String emailTo, Boolean notifOn, Boolean emailOn, Boolean slackOn, Boolean useRoutingMatrix, Boolean webhookOn, String webhookCredentialName) {
        DispatchResult out = new DispatchResult();
        List<String> notes = new List<String>();

        // The routing matrix applies only when requested AND at least one rule exists.
        // With no rules seeded (fresh install), every finding routes everywhere — the
        // matrix is an opt-in refinement, never a silent all-off gate that would mute
        // every channel. When active, ALL THREE channels honor it (not just email).
        Map<String, Health_Routing_Rule__c> ruleMap = HealthRoutingService.getRuleMap();
        Boolean matrixActive = (useRoutingMatrix == true) && !ruleMap.isEmpty();

        List<HealthScanService.Finding> notifFindings = prioritized(
            matrixActive ? findingsRoutedTo(ruleMap, rpt.findings, 'notification') : rpt.findings);
        List<HealthScanService.Finding> emailFindings = prioritized(
            matrixActive ? findingsRoutedTo(ruleMap, rpt.findings, 'email') : rpt.findings);
        List<HealthScanService.Finding> slackFindings = prioritized(
            matrixActive ? findingsRoutedTo(ruleMap, rpt.findings, 'slack') : rpt.findings);

        // 1) Custom Notification (bell + mobile) — in-app, no external dependency
        if (notifOn != true) {
            notes.add('notification skipped (disabled in config)');
        } else if (matrixActive && notifFindings.isEmpty()) {
            notes.add('notification skipped (nothing routes here)');
        } else {
            try {
                List<CustomNotificationType> types = [
                    SELECT Id FROM CustomNotificationType WHERE DeveloperName = :NOTIF_TYPE LIMIT 1
                ];
                if (!types.isEmpty()) {
                    Messaging.CustomNotification n = new Messaging.CustomNotification();
                    n.setNotificationTypeId(types[0].Id);
                    n.setTitle('Health ' + rpt.grade + ' — ' + rpt.orgName);
                    n.setBody(countSeverity(notifFindings, 'critical') + ' critical finding(s). Score ' + rpt.score + '/100 (' + rpt.status + ').');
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
        }

        // 2) Email
        if (emailOn != true) {
            notes.add('email skipped (disabled in config)');
        } else if (matrixActive && emailFindings.isEmpty()) {
            notes.add('email skipped (nothing routes here)');
        } else {
            try {
                String to = String.isBlank(emailTo) ? UserInfo.getUserEmail() : emailTo;
                Messaging.SingleEmailMessage m = new Messaging.SingleEmailMessage();
                m.setToAddresses(new List<String>{ to });
                m.setSubject('[Salesforce Health] ' + rpt.orgName + ' — ' + rpt.score + '/100 (Grade ' + rpt.grade + ')');
                m.setPlainTextBody(buildEmailBody(rpt, emailFindings));
                m.setSaveAsActivity(false);
                if (!Test.isRunningTest()) {
                    Messaging.sendEmail(new List<Messaging.SingleEmailMessage>{ m });
                }
                out.emailSent = true;
                notes.add('email sent to ' + to);
            } catch (Exception e) {
                String em = e.getMessage();
                if (em != null && em.contains('LIMIT_EXCEEDED')) {
                    // Developer Edition caps Apex emails to external addresses at ~15/day
                    // (resets at midnight GMT). Not a config/deliverability problem — and
                    // far higher in production editions. Bell + Slack still fire.
                    notes.add('email skipped: daily email limit reached (this edition caps Apex emails/day — resets tomorrow)');
                } else {
                    notes.add('email error (check Setup > Deliverability = All email): ' + em);
                }
            }
        }

        // 3) Slack — async callout via Named Credential
        if (slackOn != true) {
            notes.add('slack skipped (disabled in config)');
        } else if (matrixActive && slackFindings.isEmpty()) {
            notes.add('slack skipped (nothing routes here)');
        } else {
            try {
                if (!Test.isRunningTest()) {
                    System.enqueueJob(new SlackNotifier(buildSlackText(rpt, slackFindings)));
                }
                out.slackQueued = true;
                notes.add('slack callout enqueued');
            } catch (Exception e) {
                notes.add('slack enqueue error: ' + e.getMessage());
            }
        }

        // 4) Generic webhook — "other apps" (Teams, PagerDuty, ServiceNow, a SIEM, etc.)
        if (webhookOn == true && String.isNotBlank(webhookCredentialName)) {
            try {
                if (!Test.isRunningTest()) {
                    System.enqueueJob(new GenericWebhookNotifier(webhookCredentialName, webhookPayload(rpt)));
                }
                out.webhookQueued = true;
                notes.add('webhook queued to ' + webhookCredentialName);
            } catch (Exception e) {
                notes.add('webhook enqueue error: ' + e.getMessage());
            }
        } else if (webhookOn == true) {
            notes.add('webhook enabled but no Named Credential configured');
        }

        // 5) Other Apps — admin-added Health_Channel__c destinations (Teams, PagerDuty,
        // ServiceNow, a SIEM, webhook.site). Each channel carries its own Enabled__c
        // toggle, so this always runs; there's nothing to gate at the config level.
        try {
            List<Health_Channel__c> enabledChannels = [
                SELECT Id FROM Health_Channel__c WHERE Enabled__c = true
            ];
            if (!enabledChannels.isEmpty()) {
                if (!Test.isRunningTest()) {
                    HealthChannelService.dispatchToAll(webhookPayload(rpt));
                }
                out.customChannelsQueued = enabledChannels.size();
                notes.add(enabledChannels.size() + ' other app channel(s) queued');
            }
        } catch (Exception e) {
            notes.add('other apps dispatch error: ' + e.getMessage());
        }

        out.message = String.join(notes, ' · ');
        return out;
    }

    static Map<String, Object> webhookPayload(HealthScanService.Report rpt) {
        return new Map<String, Object>{
            'eventType' => 'health_report.completed',
            'orgName' => rpt.orgName,
            'score' => rpt.score,
            'grade' => rpt.grade,
            'status' => rpt.status,
            'criticalCount' => rpt.criticalCount,
            'warningCount' => rpt.warningCount,
            'infoCount' => rpt.infoCount,
            'summary' => rpt.summary,
            'reviewUrl' => consoleUrl()
        };
    }

    /** Deep link into the Customer Health app so every push is a one-click CTA to
     *  review and act in Salesforce — the system of record — rather than trying to
     *  approve/reject from a chat message. Null-safe (org domain may be unavailable). */
    static String consoleUrl() {
        try {
            return URL.getOrgDomainUrl().toExternalForm() + '/lightning/app/Customer_Health';
        } catch (Exception e) {
            return null;
        }
    }

    /** Which findings the routing matrix (Health_Routing_Rule__c) permits onto this channel. */
    static List<HealthScanService.Finding> findingsRoutedTo(Map<String, Health_Routing_Rule__c> ruleMap, List<HealthScanService.Finding> findings, String channel) {
        List<HealthScanService.Finding> out = new List<HealthScanService.Finding>();
        for (HealthScanService.Finding f : findings) {
            if (HealthRoutingService.routesTo(ruleMap, f.category, f.severity, channel)) {
                out.add(f);
            }
        }
        return out;
    }

    static Integer countSeverity(List<HealthScanService.Finding> findings, String severity) {
        Integer n = 0;
        for (HealthScanService.Finding f : findings) {
            if (f.severity == severity) n++;
        }
        return n;
    }

    /** Critical first, then warning, then info — so "top 5" is meaningful regardless
     *  of which order the underlying scan produced them in. */
    static List<HealthScanService.Finding> prioritized(List<HealthScanService.Finding> findings) {
        List<HealthScanService.Finding> crit = new List<HealthScanService.Finding>();
        List<HealthScanService.Finding> warn = new List<HealthScanService.Finding>();
        List<HealthScanService.Finding> info = new List<HealthScanService.Finding>();
        for (HealthScanService.Finding f : findings) {
            if (f.severity == 'critical') crit.add(f);
            else if (f.severity == 'warning') warn.add(f);
            else info.add(f);
        }
        List<HealthScanService.Finding> out = new List<HealthScanService.Finding>();
        out.addAll(crit); out.addAll(warn); out.addAll(info);
        return out;
    }

    static String buildEmailBody(HealthScanService.Report rpt, List<HealthScanService.Finding> digestFindings) {
        // The customer admin's success metric, delivered — no dashboard to open. It's
        // the org's overall health (not the routed subset below). Trend vs. the last
        // scan (Δ, resolved/new/recurring) arrives once scan history is persisted.
        String b = 'YOUR HEALTH SCORECARD\n'
            + '  Score ' + rpt.score + '/100 · Grade ' + rpt.grade + ' · Status ' + rpt.status + '\n'
            + '  ' + rpt.criticalCount + ' critical · ' + rpt.warningCount + ' warning · ' + rpt.infoCount + ' info\n'
            + '\nTop findings:\n';
        Integer shown = 0;
        for (HealthScanService.Finding f : digestFindings) {
            if (shown >= 5) break;
            b += '  • [' + f.severity.toUpperCase() + '] ' + f.title + '\n      → ' + f.suggestedAction + '\n';
            shown++;
        }
        if (shown == 0) {
            b += '  (No findings matched this email\'s routing rules for this run.)\n';
        }
        String url = consoleUrl();
        if (url != null) {
            b += '\n▶ Review & act in Customer Health:\n  ' + url
               + '\n  (Approve/Reject happens in Salesforce — the system of record — not from this email.)\n';
        }
        b += '\nHeadless Salesforce Customer Health Agent · no dashboard login required.';
        return b;
    }

    static String buildSlackText(HealthScanService.Report rpt, List<HealthScanService.Finding> findings) {
        String emoji = rpt.score >= 85 ? ':white_check_mark:' : (rpt.score >= 65 ? ':warning:' : ':rotating_light:');
        String url = consoleUrl();
        // Slack mrkdwn link — the CTA to review & decide in Salesforce, not in Slack.
        String cta = url != null ? '\n<' + url + '|▶ Open Customer Health to review & act>' : '';
        return emoji + ' *Salesforce Health — ' + rpt.orgName + '*\n'
            + 'Score *' + rpt.score + '/100* (Grade ' + rpt.grade + ') · Status *' + rpt.status + '*\n'
            + countSeverity(findings, 'critical') + ' critical · ' + countSeverity(findings, 'warning')
            + ' warning · ' + countSeverity(findings, 'info') + ' info' + cta;
    }
}
