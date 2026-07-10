/**
 * GenericWebhookNotifier — the "other apps" channel. Identical shape to
 * SlackNotifier, except the destination is whatever Named Credential the admin
 * names in Health_Monitor_Config__mdt.Webhook_Credential_Name__c. This is the
 * whole scalability story in one class: Microsoft Teams, PagerDuty, ServiceNow,
 * a SIEM, or a plain webhook.site test endpoint are all just "create a Named
 * Credential, put its name in config" — zero new Apex per destination, because
 * they all speak the same language (a JSON POST to a URL).
 */
public with sharing class GenericWebhookNotifier implements Queueable, Database.AllowsCallouts {

    private final String credentialName;
    private final Map<String, Object> payload;

    public GenericWebhookNotifier(String credentialName, Map<String, Object> payload) {
        this.credentialName = credentialName;
        this.payload = payload;
    }

    public void execute(QueueableContext ctx) {
        try {
            HttpRequest req = new HttpRequest();
            req.setEndpoint('callout:' + credentialName);
            req.setMethod('POST');
            req.setHeader('Content-Type', 'application/json');
            req.setBody(JSON.serialize(payload));
            HttpResponse res = new Http().send(req);
            System.debug('Webhook (' + credentialName + ') response ' + res.getStatusCode() + ' ' + res.getBody());
        } catch (Exception e) {
            // Named Credential not yet configured, or destination unreachable — log, don't throw.
            System.debug(LoggingLevel.WARN, 'Webhook callout to ' + credentialName + ' skipped: ' + e.getMessage());
        }
    }
}
