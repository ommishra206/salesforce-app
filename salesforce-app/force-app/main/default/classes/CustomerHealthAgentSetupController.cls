/**
 * CustomerHealthAgentSetupController — the Apex behind the Customer Health Setup page
 * (the customerHealthAgentSetup LWC). It is the admin-friendly front end over
 * Health_Monitor_Config__mdt, so an admin never has to open Setup > Custom Metadata Types
 * and edit a record by hand.
 *
 * Division of responsibility (deliberate):
 *   • The LWC only collects values and renders state — no business logic lives there.
 *   • getConfiguration() reads the current settings from metadata (nothing hardcoded).
 *   • saveConfiguration() persists them back INTO Health_Monitor_Config__mdt using the
 *     Metadata API — the only supported way to write a Custom Metadata record at runtime
 *     (a __mdt row can't be touched with DML). The deploy is asynchronous.
 *   • The scan pipeline is untouched: HealthScanSchedule and HealthScanAction keep
 *     reading getInstance('Default_Config') exactly as before. This page just edits what
 *     they read; it never runs a scan itself. (The separate "Run Scan Now" button is an
 *     explicit, user-initiated trigger that reuses the existing My Org pipeline.)
 */
public with sharing class CustomerHealthAgentSetupController {

    static final String CONFIG_FULLNAME = 'Health_Monitor_Config.Default_Config';
    static final String CONFIG_LABEL = 'Default Config';

    // ------------------------------------------------------------------ read

    /** Everything the setup page renders: the editable configuration (read from metadata)
     *  plus the read-only live-schedule status. Not cacheable — the page re-reads this
     *  right after a save, and a cached read would show stale values. */
    @AuraEnabled
    public static ConfigView getConfiguration() {
        Health_Monitor_Config__mdt cfg = HealthMonitoringAdmin.getConfig();
        ConfigView v = new ConfigView();

        // Monitoring
        v.monitoringEnabled = (cfg == null) ? true : (cfg.Monitoring_Enabled__c != false);
        v.scanMode = blankTo(cfg == null ? null : cfg.Scan_Mode__c, 'Scheduled');
        // Effective cadence = runtime override (set operationally) || metadata default || Daily.
        v.scanCadence = HealthMonitoringAdmin.effectiveCadence();

        // Health profile
        v.healthProfile = blankTo(cfg == null ? null : cfg.Health_Profile__c, 'Standard');

        // Detection categories (null/unset counts as ON, matching the scan engine)
        v.detectSecurity = (cfg == null) ? true : (cfg.Detect_Security__c != false);
        v.detectPerformance = (cfg == null) ? true : (cfg.Detect_Performance__c != false);
        v.detectTechnicalDebt = (cfg == null) ? true : (cfg.Detect_Technical_Debt__c != false);
        v.detectUnusedResources = (cfg == null) ? true : (cfg.Detect_Unused_Resources__c != false);

        // Notification channels
        v.notificationEnabled = (cfg == null) ? true : (cfg.Notification_Enabled__c != false);
        v.emailEnabled = (cfg == null) ? true : (cfg.Email_Enabled__c != false);
        v.slackEnabled = (cfg == null) ? true : (cfg.Slack_Enabled__c != false);
        v.teamsEnabled = (cfg == null) ? false : (cfg.Teams_Enabled__c == true);
        v.webhookEnabled = (cfg == null) ? false : (cfg.Webhook_Enabled__c == true);
        // Effective email = runtime override || metadata value (shows what actually sends).
        v.alertEmail = HealthChannelService.effectiveAlertEmail(cfg == null ? null : cfg.Alert_Email__c);
        v.webhookUrl = (cfg == null) ? null : cfg.Webhook_URL__c;

        // Routing + guardrails
        v.minimumSeverity = blankTo(cfg == null ? null : cfg.Minimum_Severity__c, 'warning');
        v.automationLevel = blankTo(cfg == null ? null : cfg.Automation_Level__c, 'Tier1And2');

        // Read-only live-schedule status
        HealthMonitoringAdmin.AutomationStatus st = HealthMonitoringAdmin.getAutomationStatus();
        v.scheduleActive = st.active;
        v.nextFireTime = st.nextFireTime;
        v.cronExpression = st.cronExpression;
        return v;
    }

    /** A live, read-only health snapshot for the page header (score / grade / status).
     *  Runs the same real org scan the My Org tab uses, but does NOT dispatch — it only
     *  reads the org's current state. Kept separate from getConfiguration() so the config
     *  form paints instantly while this heavier call resolves. */
    @AuraEnabled
    public static HealthSnapshot getHealthSnapshot() {
        HealthScanService.Report rpt = HealthOrgScanService.scanThisOrg();
        HealthSnapshot s = new HealthSnapshot();
        s.orgName = rpt.orgName;
        s.score = rpt.score;
        s.grade = rpt.grade;
        s.status = rpt.status;
        s.criticalCount = rpt.criticalCount;
        s.warningCount = rpt.warningCount;
        return s;
    }

    /** Explicit, user-initiated "run the agent now" — reuses the existing My Org pipeline
     *  (real scan + approval sync + dispatch to every enabled channel). This is a manual
     *  trigger, not the config save doing a scan. */
    @AuraEnabled
    public static HealthSnapshot runScanNow() {
        HealthMonitoringAdmin.ScanAndDispatchResult res = HealthMonitoringAdmin.scanMyOrg();
        HealthSnapshot s = new HealthSnapshot();
        s.orgName = res.report.orgName;
        s.score = res.report.score;
        s.grade = res.report.grade;
        s.status = res.report.status;
        s.criticalCount = res.report.criticalCount;
        s.warningCount = res.report.warningCount;
        s.dispatchMessage = res.dispatch == null ? null : res.dispatch.message;
        return s;
    }

    // ------------------------------------------------------------------ write

    /** Persist the whole form back into Health_Monitor_Config__mdt via the Metadata API,
     *  then reconcile the one org-level scheduled job with the saved monitoring settings.
     *  The metadata write is asynchronous (a __mdt record can't be written with DML), so
     *  the returned message tells the user it applies in a moment. Rescheduling is
     *  applying configuration — not running a scan — and all of it stays in Apex. */
    @AuraEnabled
    public static SaveResult saveConfiguration(String configJson) {
        ConfigView v = (ConfigView) JSON.deserialize(configJson, ConfigView.class);

        // 1) Persist to Custom Metadata via the Metadata API — DEFERRED to a separate
        //    transaction (@future). Enqueuing a deploy is DML on a setup object
        //    (DeployRequest), while steps 2–3 write the Health_Overrides__c Custom Setting
        //    (a non-setup object); doing both inline throws MIXED_DML_OPERATION. Splitting
        //    them keeps each transaction single-typed. (Also inherently async — a __mdt
        //    row can't be written with DML at all.)
        deployConfigAsync(configJson);

        // 2) The Setup page is now the source of truth for the alert email, so clear any
        //    runtime override that would otherwise mask the value we just wrote.
        clearEmailOverride();

        // 3) Reconcile the live scheduled job with the saved settings (apply, don't scan).
        //    Schedule only when monitoring is on AND the mode isn't event-driven-only.
        Boolean wantSchedule = (v.monitoringEnabled == true)
            && (v.scanMode != null && v.scanMode != 'EventDriven');
        HealthMonitoringAdmin.AutomationStatus st;
        if (wantSchedule) {
            st = HealthMonitoringAdmin.enableAutomatedMonitoring(v.scanCadence);
        } else {
            HealthMonitoringAdmin.disableAutomatedMonitoring();
            st = HealthMonitoringAdmin.getAutomationStatus();
        }

        SaveResult out = new SaveResult();
        out.deployJobId = null; // the deploy runs in its own async transaction
        out.scheduleActive = st.active;
        out.nextFireTime = st.nextFireTime;
        out.cronExpression = st.cronExpression;
        out.message = buildSaveMessage(wantSchedule, st);
        return out;
    }

    /** Enqueue the Custom Metadata deploy in its own transaction — see the
     *  MIXED_DML_OPERATION note in saveConfiguration. Fire-and-forget: the outcome is
     *  logged by HealthConfigDeployCallback and visible in Setup > Deployment Status. */
    @future
    static void deployConfigAsync(String configJson) {
        ConfigView v = (ConfigView) JSON.deserialize(configJson, ConfigView.class);
        Metadata.DeployContainer container = new Metadata.DeployContainer();
        container.addMetadata(buildConfigMetadata(v));
        // enqueueDeployment isn't supported under test context — guard it while still
        // exercising the container-building path above.
        if (!Test.isRunningTest()) {
            Metadata.Operations.enqueueDeployment(container, new HealthConfigDeployCallback());
        }
    }

    static Metadata.CustomMetadata buildConfigMetadata(ConfigView v) {
        Metadata.CustomMetadata cm = new Metadata.CustomMetadata();
        cm.fullName = CONFIG_FULLNAME;
        cm.label = CONFIG_LABEL;
        putValue(cm, 'Monitoring_Enabled__c', v.monitoringEnabled);
        putValue(cm, 'Scan_Mode__c', v.scanMode);
        putValue(cm, 'Scan_Cadence__c', v.scanCadence);
        putValue(cm, 'Health_Profile__c', v.healthProfile);
        putValue(cm, 'Detect_Security__c', v.detectSecurity);
        putValue(cm, 'Detect_Performance__c', v.detectPerformance);
        putValue(cm, 'Detect_Technical_Debt__c', v.detectTechnicalDebt);
        putValue(cm, 'Detect_Unused_Resources__c', v.detectUnusedResources);
        putValue(cm, 'Notification_Enabled__c', v.notificationEnabled);
        putValue(cm, 'Email_Enabled__c', v.emailEnabled);
        putValue(cm, 'Slack_Enabled__c', v.slackEnabled);
        putValue(cm, 'Teams_Enabled__c', v.teamsEnabled);
        putValue(cm, 'Webhook_Enabled__c', v.webhookEnabled);
        putValue(cm, 'Alert_Email__c', trimToNull(v.alertEmail));
        putValue(cm, 'Webhook_URL__c', trimToNull(v.webhookUrl));
        putValue(cm, 'Minimum_Severity__c', v.minimumSeverity);
        putValue(cm, 'Automation_Level__c', v.automationLevel);
        return cm;
    }

    // ------------------------------------------------------------------ helpers

    static void putValue(Metadata.CustomMetadata cm, String field, Object value) {
        Metadata.CustomMetadataValue cmv = new Metadata.CustomMetadataValue();
        cmv.field = field;
        cmv.value = value;   // Boolean or String; null clears the field
        cm.values.add(cmv);
    }

    static String blankTo(String value, String fallback) {
        return String.isBlank(value) ? fallback : value;
    }

    static String trimToNull(String value) {
        return String.isBlank(value) ? null : value.trim();
    }

    /** Drop the runtime alert-email override so the metadata value becomes authoritative
     *  again — only touches a real override that actually holds an email. */
    static void clearEmailOverride() {
        Health_Overrides__c o = Health_Overrides__c.getOrgDefaults();
        if (o != null && o.Id != null && String.isNotBlank(o.Alert_Email__c)) {
            o.Alert_Email__c = null;
            update o;
        }
    }

    static String buildSaveMessage(Boolean wantSchedule, HealthMonitoringAdmin.AutomationStatus st) {
        String base = 'Configuration saved to Custom Metadata — changes apply in a few seconds.';
        if (Test.isRunningTest()) {
            return base;
        }
        if (wantSchedule && st != null && st.active) {
            return base + ' Automated monitoring is scheduled (' + st.cadence + ').';
        }
        return base + ' Automated schedule is off (event-driven or monitoring disabled).';
    }

    // ------------------------------------------------------------------ wrappers

    public class ConfigView {
        // Monitoring
        @AuraEnabled public Boolean monitoringEnabled;
        @AuraEnabled public String scanMode;        // Scheduled | EventDriven | Both
        @AuraEnabled public String scanCadence;      // Hourly | Daily | Weekly | Monthly (+ legacy values)
        // Health profile
        @AuraEnabled public String healthProfile;    // Standard | SecurityFirst | IntegrationHeavy | AIReadiness
        // Detection categories
        @AuraEnabled public Boolean detectSecurity;
        @AuraEnabled public Boolean detectPerformance;
        @AuraEnabled public Boolean detectTechnicalDebt;
        @AuraEnabled public Boolean detectUnusedResources;
        // Notification channels
        @AuraEnabled public Boolean notificationEnabled;
        @AuraEnabled public Boolean emailEnabled;
        @AuraEnabled public Boolean slackEnabled;
        @AuraEnabled public Boolean teamsEnabled;
        @AuraEnabled public Boolean webhookEnabled;
        @AuraEnabled public String alertEmail;
        @AuraEnabled public String webhookUrl;
        // Routing + guardrails
        @AuraEnabled public String minimumSeverity;   // information | warning | critical
        @AuraEnabled public String automationLevel;    // Tier1Only | Tier1And2 | RecommendOnly
        // Read-only status
        @AuraEnabled public Boolean scheduleActive;
        @AuraEnabled public String nextFireTime;
        @AuraEnabled public String cronExpression;
    }

    public class HealthSnapshot {
        @AuraEnabled public String orgName;
        @AuraEnabled public Decimal score;
        @AuraEnabled public String grade;
        @AuraEnabled public String status;
        @AuraEnabled public Integer criticalCount;
        @AuraEnabled public Integer warningCount;
        @AuraEnabled public String dispatchMessage;
    }

    public class SaveResult {
        @AuraEnabled public String deployJobId;
        @AuraEnabled public Boolean scheduleActive;
        @AuraEnabled public String nextFireTime;
        @AuraEnabled public String cronExpression;
        @AuraEnabled public String message;
    }
}
