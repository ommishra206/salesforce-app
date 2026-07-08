/**
 * HealthChannelService — the "Other Apps" self-service channel manager. An admin
 * adds a destination (Teams, PagerDuty, ServiceNow, a SIEM, webhook.site) from the
 * UI; this is stored as a Health_Channel__c record and dispatched to directly by
 * URL (not a Named Credential — see the object's description for the security
 * trade-off).
 *
 * HARD PLATFORM CONSTRAINT, not a design choice: Apex cannot call an arbitrary URL
 * unless its domain is pre-authorized via a Remote Site Setting or Named Credential.
 * Creating those programmatically at runtime requires the asynchronous Metadata API
 * (deploy + callback) — real complexity, not appropriate to bolt on here. Instead,
 * this package pre-authorizes the common, verifiable domains (webhook.site,
 * PagerDuty) as static Remote Site Settings at deploy time. A genuinely new domain
 * (a specific Teams tenant, a customer's own ServiceNow instance) needs exactly one
 * admin step: Setup > Remote Site Settings > New. testChannel() surfaces that error
 * clearly instead of failing silently.
 */
public with sharing class HealthChannelService {

    @AuraEnabled(cacheable=true)
    public static List<Health_Channel__c> getChannels() {
        return [
            SELECT Id, Name, Channel_Type__c, Webhook_URL__c, Enabled__c, Last_Test_Status__c
            FROM Health_Channel__c
            ORDER BY CreatedDate DESC
        ];
    }

    @AuraEnabled
    public static Health_Channel__c saveChannel(String name, String channelType, String webhookUrl, Boolean enabled) {
        Health_Channel__c ch = new Health_Channel__c(
            Name = name,
            Channel_Type__c = channelType,
            Webhook_URL__c = webhookUrl,
            Enabled__c = enabled
        );
        insert ch;
        return ch;
    }

    @AuraEnabled
    public static void deleteChannel(Id channelId) {
        delete new Health_Channel__c(Id = channelId);
    }

    @AuraEnabled
    public static void setEnabled(Id channelId, Boolean enabled) {
        update new Health_Channel__c(Id = channelId, Enabled__c = enabled);
    }

    /** Synchronous — so the UI gets an immediate, real pass/fail instead of an
     *  ambiguous "queued" state. If the domain isn't authorized yet, this is where
     *  that surfaces, with the exact fix the admin needs to make. */
    @AuraEnabled
    public static String testChannel(Id channelId) {
        Health_Channel__c ch = [SELECT Webhook_URL__c FROM Health_Channel__c WHERE Id = :channelId LIMIT 1];
        String result;
        try {
            HttpRequest req = new HttpRequest();
            req.setEndpoint(ch.Webhook_URL__c);
            req.setMethod('POST');
            req.setHeader('Content-Type', 'application/json');
            req.setBody(JSON.serialize(new Map<String, Object>{
                'eventType' => 'health_report.test', 'message' => 'Test from Customer Health Agent'
            }));
            HttpResponse res = new Http().send(req);
            result = 'OK (' + res.getStatusCode() + ') at ' + System.now().format('yyyy-MM-dd HH:mm');
        } catch (System.CalloutException ce) {
            result = 'Blocked: ' + ce.getMessage() + ' — add a Remote Site Setting or Named Credential for this domain in Setup.';
        } catch (Exception e) {
            result = 'Error: ' + e.getMessage();
        }
        String stored = result.length() > 120 ? result.substring(0, 117) + '...' : result;
        update new Health_Channel__c(Id = channelId, Last_Test_Status__c = stored);
        return result;
    }

    /** Called by HealthAlertDispatcher — every enabled custom channel gets the
     *  same JSON summary Slack/webhook get, POSTed directly to its stored URL. */
    public static void dispatchToAll(Map<String, Object> payload) {
        for (Health_Channel__c ch : [
            SELECT Id, Name, Webhook_URL__c FROM Health_Channel__c WHERE Enabled__c = true
        ]) {
            System.enqueueJob(new CustomChannelNotifier(ch.Webhook_URL__c, payload));
        }
    }
}
