/**
 * HealthRoutingService — the routing matrix: which channels a finding reaches, by
 * its category and severity. Backed by Health_Routing_Rule__c, a List Custom
 * Setting (not Custom Metadata — the matrix needs live click-to-save writes from
 * the My Org console, and CMDT can't take runtime DML).
 *
 * Real severities/categories only (info/warning/critical; security/performance/
 * technical_debt/unused_resources) — matching HealthScanService.Finding exactly,
 * not an invented scale that wouldn't map to any real data.
 */
public with sharing class HealthRoutingService {

    public static final List<String> CATEGORIES = new List<String>{ 'security', 'performance', 'technical_debt', 'unused_resources' };
    public static final List<String> SEVERITIES = new List<String>{ 'info', 'warning', 'critical' };

    public class Cell {
        @AuraEnabled public String category;
        @AuraEnabled public String severity;
        @AuraEnabled public Boolean slack;
        @AuraEnabled public Boolean email;
        @AuraEnabled public Boolean notification;
    }

    static String keyFor(String category, String severity) {
        return category + '_' + severity;
    }

    /** Full 12-cell grid, synthesizing an all-off row for any combo with no saved rule yet. */
    // NOT cacheable: saveRule/applyPreset write rows, and the console re-reads getMatrix
    // on the error-revert path and on re-mount — a cacheable read would show pre-save state.
    @AuraEnabled
    public static List<Cell> getMatrix() {
        Map<String, Health_Routing_Rule__c> existing = Health_Routing_Rule__c.getAll();
        List<Cell> out = new List<Cell>();
        for (String cat : CATEGORIES) {
            for (String sev : SEVERITIES) {
                Health_Routing_Rule__c rule = existing.get(keyFor(cat, sev));
                Cell c = new Cell();
                c.category = cat;
                c.severity = sev;
                c.slack = rule != null && rule.Slack__c;
                c.email = rule != null && rule.Email__c;
                c.notification = rule != null && rule.Notification__c;
                out.add(c);
            }
        }
        return out;
    }

    @AuraEnabled
    public static void saveRule(String category, String severity, Boolean slack, Boolean email, Boolean notification) {
        Health_Routing_Rule__c rule = new Health_Routing_Rule__c(
            Name = keyFor(category, severity),
            Category__c = category,
            Severity__c = severity,
            Slack__c = slack,
            Email__c = email,
            Notification__c = notification
        );
        upsert rule Name;
    }

    @AuraEnabled
    public static List<Cell> applyPreset(String presetName) {
        Map<String, Health_Routing_Rule__c> rows = new Map<String, Health_Routing_Rule__c>();
        for (String cat : CATEGORIES) {
            for (String sev : SEVERITIES) {
                Boolean[] chans = presetChannels(presetName, cat, sev); // [slack, email, notification]
                String k = keyFor(cat, sev);
                rows.put(k, new Health_Routing_Rule__c(
                    Name = k, Category__c = cat, Severity__c = sev,
                    Slack__c = chans[0], Email__c = chans[1], Notification__c = chans[2]
                ));
            }
        }
        upsert rows.values() Name;
        return getMatrix();
    }

    static Boolean[] presetChannels(String preset, String category, String severity) {
        if (preset == 'security-first') {
            if (category == 'security' && severity == 'critical') return new Boolean[]{ true, true, true };
            if (category == 'security' && severity == 'warning') return new Boolean[]{ true, true, false };
            if (category == 'security' && severity == 'info') return new Boolean[]{ false, true, false };
            if (severity == 'critical') return new Boolean[]{ true, true, false };
            if (severity == 'warning') return new Boolean[]{ false, true, false };
            return new Boolean[]{ false, false, false };
        }
        if (preset == 'minimal') {
            return severity == 'critical' ? new Boolean[]{ true, false, false } : new Boolean[]{ false, false, false };
        }
        // 'sensible' default
        if (severity == 'critical') return new Boolean[]{ category == 'security', true, category == 'security' };
        if (severity == 'warning') return new Boolean[]{ category == 'security', category == 'security' || category == 'performance', false };
        return new Boolean[]{ false, false, false };
    }

    /** Used by HealthAlertDispatcher — Name-keyed map, no SOQL (Custom Setting getAll() is cached). */
    public static Map<String, Health_Routing_Rule__c> getRuleMap() {
        return Health_Routing_Rule__c.getAll();
    }

    public static Boolean routesTo(Map<String, Health_Routing_Rule__c> ruleMap, String category, String severity, String channel) {
        Health_Routing_Rule__c rule = ruleMap.get(keyFor(category, severity));
        if (rule == null) return false;
        if (channel == 'slack') return rule.Slack__c;
        if (channel == 'email') return rule.Email__c;
        if (channel == 'notification') return rule.Notification__c;
        return false;
    }
}
