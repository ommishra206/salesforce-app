/**
 * SlackNotifier — posts a message to Slack via the Slack_Webhook Named Credential.
 * Queueable + AllowsCallouts because scheduled/trigger contexts can't do sync
 * callouts, and delivery is decoupled from scoring. Set SLACK_PATH to the path
 * portion of your Slack Incoming Webhook (the "/services/T…/B…/…" tail).
 */
public with sharing class SlackNotifier implements Queueable, Database.AllowsCallouts {

    // The FULL webhook URL (incl. the secret /services/… path) lives in the
    // Named Credential 'Slack_Webhook', so no secret is ever stored in code.
    private final String text;
    public SlackNotifier(String text) { this.text = text; }

    public void execute(QueueableContext ctx) {
        try {
            // Prefer a console-set override URL (Health_Overrides__c) if present, so an
            // admin can rotate the Slack webhook from the UI; otherwise the secure
            // Named Credential. The hooks.slack.com Remote Site Setting authorizes the
            // raw-URL path.
            String overrideUrl = HealthChannelService.effectiveSlackWebhookUrl();
            HttpRequest req = new HttpRequest();
            req.setEndpoint(String.isNotBlank(overrideUrl) ? overrideUrl : 'callout:Slack_Webhook');
            req.setMethod('POST');
            req.setHeader('Content-Type', 'application/json');
            req.setBody(JSON.serialize(new Map<String, Object>{ 'text' => text }));
            HttpResponse res = new Http().send(req);
            System.debug('Slack response ' + res.getStatusCode() + ' ' + res.getBody());
        } catch (Exception e) {
            // Named Credential not yet configured, or network error — log, don't throw.
            System.debug(LoggingLevel.WARN, 'Slack callout skipped: ' + e.getMessage());
        }
    }
}
