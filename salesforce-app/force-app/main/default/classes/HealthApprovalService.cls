/**
 * HealthApprovalService — the real Tier-2 guardrail. A reversible-but-consequential
 * finding (tier == 2, e.g. "deactivate this dormant admin") does not execute itself
 * and does not resolve via a Slack button — it becomes a Health_Approval__c record
 * that sits in "My Org" until a named human approves or rejects it. This is
 * deliberate: Slack is the notification surface, Salesforce is where the decision
 * with full context and an audit trail actually happens.
 */
public with sharing class HealthApprovalService {

    static final String STATUS_PENDING = 'Pending';

    /** Called after every scan (manual or scheduled). Creates one approval per
     *  Tier-2 finding that doesn't already have a pending approval — safe to call
     *  repeatedly without creating duplicates. */
    public static void syncApprovals(List<HealthScanService.Finding> findings, String persona) {
        Set<String> existingTitles = new Set<String>();
        for (Health_Approval__c a : [
            SELECT Finding_Title__c FROM Health_Approval__c
            WHERE Org_Persona__c = :persona AND Status__c = :STATUS_PENDING
        ]) {
            existingTitles.add(a.Finding_Title__c);
        }

        List<Health_Approval__c> toInsert = new List<Health_Approval__c>();
        for (HealthScanService.Finding f : findings) {
            if (f.tier == 2 && !existingTitles.contains(f.title)) {
                toInsert.add(new Health_Approval__c(
                    Finding_Title__c = f.title,
                    Finding_Description__c = f.description,
                    Category__c = f.category,
                    Severity__c = f.severity,
                    Suggested_Action__c = f.suggestedAction,
                    Org_Persona__c = persona,
                    Status__c = STATUS_PENDING
                ));
                existingTitles.add(f.title); // guard against dupes within this same finding list
            }
        }
        if (!toInsert.isEmpty()) {
            insert toInsert;
        }
    }

    @AuraEnabled(cacheable=true)
    public static List<Health_Approval__c> getPendingApprovals() {
        return [
            SELECT Id, Name, Finding_Title__c, Finding_Description__c, Category__c,
                   Severity__c, Suggested_Action__c, Org_Persona__c, Status__c, CreatedDate
            FROM Health_Approval__c
            WHERE Status__c = :STATUS_PENDING
            ORDER BY CreatedDate DESC
            LIMIT 50
        ];
    }

    /** status must be 'Approved' or 'Rejected'. Nothing is actually executed here —
     *  in production, Approved would enqueue the real remediation action; this
     *  prototype's guardrail is the decision + audit trail, not the remediation. */
    @AuraEnabled
    public static void decide(Id approvalId, String status) {
        update new Health_Approval__c(
            Id = approvalId,
            Status__c = status,
            Decided_By__c = UserInfo.getName(),
            Decided_Date__c = System.now()
        );
    }

    /** The other half of the approval journey: what happened after you clicked.
     *  Answers "did my decision actually get recorded, by whom, when" — the real
     *  audit trail, visible in the same console you approved from. */
    @AuraEnabled(cacheable=true)
    public static List<Health_Approval__c> getRecentDecisions() {
        return [
            SELECT Id, Name, Finding_Title__c, Category__c, Severity__c,
                   Status__c, Decided_By__c, Decided_Date__c
            FROM Health_Approval__c
            WHERE Status__c != :STATUS_PENDING
            ORDER BY Decided_Date__c DESC
            LIMIT 10
        ];
    }
}
