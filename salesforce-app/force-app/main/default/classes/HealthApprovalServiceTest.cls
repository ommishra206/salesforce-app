@IsTest
private class HealthApprovalServiceTest {

    @IsTest static void decidedFindingsAreNotReCreatedOnNextScan() {
        HealthScanService.Report r = HealthScanService.scan('RedAlert');
        HealthApprovalService.syncApprovals(r.findings, 'RedAlert');
        List<Health_Approval__c> pending = HealthApprovalService.getPendingApprovals();
        System.assert(!pending.isEmpty(), 'RedAlert has tier-2 findings');

        HealthApprovalService.decide(pending[0].Id, 'Approved');
        Integer pendingAfterDecision = HealthApprovalService.getPendingApprovals().size();

        Test.startTest();
        HealthApprovalService.syncApprovals(r.findings, 'RedAlert'); // the 6 AM job runs again
        Test.stopTest();

        System.assertEquals(pendingAfterDecision, HealthApprovalService.getPendingApprovals().size(),
            'a decided finding must NOT come back as Pending on the next scan');
    }

    @IsTest static void decideRejectsInvalidStatus() {
        HealthScanService.Report r = HealthScanService.scan('RedAlert');
        HealthApprovalService.syncApprovals(r.findings, 'RedAlert');
        Id someId = HealthApprovalService.getPendingApprovals()[0].Id;
        Boolean threw = false;
        try {
            HealthApprovalService.decide(someId, 'Maybe');
        } catch (Exception e) {
            threw = true;
        }
        System.assert(threw, 'decide() must reject a status other than Approved/Rejected');
    }

    @IsTest static void syncCreatesOnePendingApprovalPerTierTwoFinding() {
        HealthScanService.Report r = HealthScanService.scan('RedAlert');
        Integer tier2Count = 0;
        for (HealthScanService.Finding f : r.findings) {
            if (f.tier == 2) tier2Count++;
        }

        Test.startTest();
        HealthApprovalService.syncApprovals(r.findings, 'RedAlert');
        Test.stopTest();

        List<Health_Approval__c> pending = HealthApprovalService.getPendingApprovals();
        System.assertEquals(tier2Count, pending.size(), 'one approval per tier-2 finding');
        for (Health_Approval__c a : pending) {
            System.assertEquals('Pending', a.Status__c);
            System.assertEquals('RedAlert', a.Org_Persona__c);
        }
    }

    @IsTest static void syncIsIdempotentAcrossRepeatedScans() {
        HealthScanService.Report r = HealthScanService.scan('RedAlert');

        Test.startTest();
        HealthApprovalService.syncApprovals(r.findings, 'RedAlert');
        HealthApprovalService.syncApprovals(r.findings, 'RedAlert'); // simulate a second scheduled run
        Test.stopTest();

        Integer tier2Count = 0;
        for (HealthScanService.Finding f : r.findings) {
            if (f.tier == 2) tier2Count++;
        }
        System.assertEquals(tier2Count, HealthApprovalService.getPendingApprovals().size(),
            'a repeat scan must not create duplicate approvals for the same finding');
    }

    @IsTest static void approveRemovesItFromPending() {
        HealthScanService.Report r = HealthScanService.scan('RedAlert');
        HealthApprovalService.syncApprovals(r.findings, 'RedAlert');
        List<Health_Approval__c> before = HealthApprovalService.getPendingApprovals();
        System.assert(!before.isEmpty(), 'RedAlert has tier-2 findings to approve');

        Test.startTest();
        HealthApprovalService.decide(before[0].Id, 'Approved');
        Test.stopTest();

        List<Health_Approval__c> after = HealthApprovalService.getPendingApprovals();
        System.assertEquals(before.size() - 1, after.size());

        Health_Approval__c decided = [SELECT Status__c, Decided_By__c, Decided_Date__c FROM Health_Approval__c WHERE Id = :before[0].Id];
        System.assertEquals('Approved', decided.Status__c);
        System.assertNotEquals(null, decided.Decided_By__c);
        System.assertNotEquals(null, decided.Decided_Date__c);
    }

    @IsTest static void rejectAlsoRemovesItFromPending() {
        HealthScanService.Report r = HealthScanService.scan('RedAlert');
        HealthApprovalService.syncApprovals(r.findings, 'RedAlert');
        List<Health_Approval__c> before = HealthApprovalService.getPendingApprovals();

        Test.startTest();
        HealthApprovalService.decide(before[0].Id, 'Rejected');
        Test.stopTest();

        Health_Approval__c decided = [SELECT Status__c FROM Health_Approval__c WHERE Id = :before[0].Id];
        System.assertEquals('Rejected', decided.Status__c);
    }

    @IsTest static void greenfieldHasNoTierTwoFindingsToApprove() {
        HealthScanService.Report r = HealthScanService.scan('GreenField');
        Test.startTest();
        HealthApprovalService.syncApprovals(r.findings, 'GreenField');
        Test.stopTest();
        System.assertEquals(0, HealthApprovalService.getPendingApprovals().size());
    }

    @IsTest static void scanMyOrgPopulatesApprovals() {
        Test.startTest();
        HealthMonitoringAdmin.ScanAndDispatchResult res = HealthMonitoringAdmin.scanMyOrg();
        Test.stopTest();
        // Real scan of this org — assert one pending approval per Tier-2 real finding
        // (robust regardless of how healthy the org happens to be).
        Integer tier2 = 0;
        for (HealthScanService.Finding f : res.report.findings) {
            if (f.tier == 2) tier2++;
        }
        System.assertEquals(tier2, HealthApprovalService.getPendingApprovals().size(),
            'one pending approval per Tier-2 finding from the real org scan');
    }
}
