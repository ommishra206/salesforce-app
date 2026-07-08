/**
 * Queueable delivery to one admin-added "Other App" channel (Health_Channel__c).
 * Same shape as SlackNotifier/GenericWebhookNotifier, but the endpoint is a raw
 * stored URL rather than a Named Credential — see HealthChannelService for why.
 */
public with sharing class CustomChannelNotifier implements Queueable, Database.AllowsCallouts {
    private final String webhookUrl;
    private final Map<String, Object> payload;

    public CustomChannelNotifier(String webhookUrl, Map<String, Object> payload) {
        this.webhookUrl = webhookUrl;
        this.payload = payload;
    }

    public void execute(QueueableContext ctx) {
        try {
            HttpRequest req = new HttpRequest();
            req.setEndpoint(webhookUrl);
            req.setMethod('POST');
            req.setHeader('Content-Type', 'application/json');
            req.setBody(JSON.serialize(payload));
            HttpResponse res = new Http().send(req);
            System.debug('Custom channel (' + webhookUrl + ') response ' + res.getStatusCode() + ' ' + res.getBody());
        } catch (Exception e) {
            System.debug(LoggingLevel.WARN, 'Custom channel callout to ' + webhookUrl + ' skipped: ' + e.getMessage());
        }
    }
}
