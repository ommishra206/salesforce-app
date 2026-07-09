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

    // NOT cacheable: the console reads this right after inserting/editing/deleting a
    // channel, so it must hit the server fresh each time. A cacheable read would return
    // the stale pre-DML list and the new row wouldn't appear.
    @AuraEnabled
    public static List<Health_Channel__c> getChannels() {
        return [
            SELECT Id, Name, Channel_Type__c, Webhook_URL__c, Enabled__c, Last_Test_Status__c
            FROM Health_Channel__c
            ORDER BY CreatedDate DESC
        ];
    }

    /** A read-only "here's what's already connected" view of the BUILT-IN channels —
     *  Slack, Email, in-app Notification, and the config-driven webhook. Their on/off
     *  state is the org's own Health_Monitor_Config__mdt (edited natively in Setup, not
     *  here), so this is display-only; the admin-added "Other Apps" below are the
     *  editable ones. */
    public class BuiltInChannel {
        @AuraEnabled public String name;
        @AuraEnabled public String description;
        @AuraEnabled public Boolean enabled;
    }

    @AuraEnabled
    public static List<BuiltInChannel> getBuiltInChannels() {
        Health_Monitor_Config__mdt cfg = Health_Monitor_Config__mdt.getInstance('Default_Config');
        List<BuiltInChannel> out = new List<BuiltInChannel>();
        out.add(makeBuiltIn('In-app & Mobile', 'Native Salesforce bell + mobile push (Custom Notification)',
            cfg != null && cfg.Notification_Enabled__c == true));
        String eff = effectiveAlertEmail(cfg != null ? cfg.Alert_Email__c : null);
        String emailDetail = String.isNotBlank(eff) ? 'Digest to ' + eff : 'Digest to the running user';
        out.add(makeBuiltIn('Email', emailDetail, cfg != null && cfg.Email_Enabled__c == true));
        out.add(makeBuiltIn('Slack', 'Real-time via the Slack_Webhook Named Credential',
            cfg != null && cfg.Slack_Enabled__c == true));
        if (cfg != null && (cfg.Webhook_Enabled__c == true || String.isNotBlank(cfg.Webhook_Credential_Name__c))) {
            String wd = String.isNotBlank(cfg.Webhook_Credential_Name__c)
                ? 'Config-driven webhook → ' + cfg.Webhook_Credential_Name__c
                : 'Config-driven webhook (no Named Credential set)';
            out.add(makeBuiltIn('Webhook (config)', wd, cfg.Webhook_Enabled__c == true));
        }
        return out;
    }

    static BuiltInChannel makeBuiltIn(String name, String description, Boolean enabled) {
        BuiltInChannel c = new BuiltInChannel();
        c.name = name; c.description = description; c.enabled = enabled;
        return c;
    }

    /** The alert-email address in effect right now: the runtime override
     *  (Health_Overrides__c, editable from the console) if set, otherwise the
     *  Custom Metadata value. This is the one place email recipients resolve. */
    public static String effectiveAlertEmail(String cmdtEmail) {
        Health_Overrides__c o = Health_Overrides__c.getOrgDefaults();
        if (o != null && String.isNotBlank(o.Alert_Email__c)) {
            return o.Alert_Email__c;
        }
        return cmdtEmail;
    }

    @AuraEnabled
    public static String getAlertEmail() {
        Health_Monitor_Config__mdt cfg = Health_Monitor_Config__mdt.getInstance('Default_Config');
        return effectiveAlertEmail(cfg != null ? cfg.Alert_Email__c : null);
    }

    /** Change the recipient live — writes the Health_Overrides__c org default, so it
     *  takes effect on the next scan (manual or scheduled) with no Setup trip. */
    @AuraEnabled
    public static void updateAlertEmail(String email) {
        if (String.isBlank(email) || !email.contains('@') || !email.contains('.')) {
            throw new AuraHandledException('Enter a valid email address.');
        }
        Health_Overrides__c o = Health_Overrides__c.getOrgDefaults();
        if (o == null) {
            o = new Health_Overrides__c();
        }
        if (o.Id == null) {
            o.SetupOwnerId = UserInfo.getOrganizationId();
        }
        o.Alert_Email__c = email.trim();
        upsert o;
    }

    // ---- Slack webhook URL (rotate from the console) ----

    public class SlackWebhookInfo {
        @AuraEnabled public Boolean custom;   // true when a console-set URL is in effect
        @AuraEnabled public String display;   // masked / human-readable status
    }

    /** The Slack webhook URL in effect: the console override if set, else null
     *  (null means "use the Slack_Webhook Named Credential"). */
    public static String effectiveSlackWebhookUrl() {
        Health_Overrides__c o = Health_Overrides__c.getOrgDefaults();
        return (o != null && String.isNotBlank(o.Slack_Webhook_URL__c)) ? o.Slack_Webhook_URL__c : null;
    }

    @AuraEnabled
    public static SlackWebhookInfo getSlackWebhookInfo() {
        SlackWebhookInfo info = new SlackWebhookInfo();
        String url = effectiveSlackWebhookUrl();
        if (String.isNotBlank(url)) {
            info.custom = true;
            String tail = url.length() > 6 ? url.substring(url.length() - 6) : url;
            info.display = 'Custom URL set (…' + tail + ')';
        } else {
            info.custom = false;
            info.display = 'Using Slack_Webhook Named Credential (secure default)';
        }
        return info;
    }

    /** Rotate the Slack webhook from the console — stored in Health_Overrides__c, used
     *  by SlackNotifier on the next scan. Validated to a real Slack webhook host. */
    @AuraEnabled
    public static void updateSlackWebhook(String url) {
        if (String.isBlank(url) || !url.startsWith('https://hooks.slack.com/')) {
            throw new AuraHandledException('Enter a valid Slack Incoming Webhook URL (https://hooks.slack.com/…).');
        }
        Health_Overrides__c o = Health_Overrides__c.getOrgDefaults();
        if (o == null) {
            o = new Health_Overrides__c();
        }
        if (o.Id == null) {
            o.SetupOwnerId = UserInfo.getOrganizationId();
        }
        o.Slack_Webhook_URL__c = url.trim();
        upsert o;
    }

    /** Drop the override — SlackNotifier reverts to the Named Credential. */
    @AuraEnabled
    public static void clearSlackWebhook() {
        Health_Overrides__c o = Health_Overrides__c.getOrgDefaults();
        if (o != null && o.Id != null) {
            o.Slack_Webhook_URL__c = null;
            upsert o;
        }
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
    public static Health_Channel__c updateChannel(Id channelId, String name, String channelType, String webhookUrl) {
        Health_Channel__c ch = new Health_Channel__c(
            Id = channelId,
            Name = name,
            Channel_Type__c = channelType,
            Webhook_URL__c = webhookUrl
        );
        update ch; // Enabled__c is left to the row toggle, not touched here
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
