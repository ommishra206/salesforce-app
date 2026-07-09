@IsTest
private class HealthMetricsServiceTest {

    @IsTest static void metricsReflectScanAndApprovals() {
        // Seed some approvals + decide one, so the trust metrics are non-trivial.
        HealthScanService.Report r = HealthScanService.scan('RedAlert');
        HealthApprovalService.syncApprovals(r.findings, 'RedAlert');
        List<Health_Approval__c> pending = HealthApprovalService.getPendingApprovals();
        System.assert(!pending.isEmpty(), 'RedAlert has tier-2 findings');
        HealthApprovalService.decide(pending[0].Id, 'Approved');

        Test.startTest();
        HealthMetricsService.Metrics m = HealthMetricsService.getMetrics();
        Test.stopTest();

        // Outcome
        System.assertEquals(3, m.orgsMonitored, 'GreenField + RedAlert + BigCo');
        System.assert(m.avgScore >= 0 && m.avgScore <= 100, 'avg score in range');
        System.assert(m.orgsAtRisk >= 1, 'RedAlert + BigCo are not HEALTHY');
        System.assert(m.openCriticals > 0, 'there are critical findings across orgs');

        // Trust / action
        System.assertEquals(1, m.approvalsApproved, 'one approval was approved');
        System.assert(m.approvalsPending >= 1, 'the rest remain pending');
        System.assert(m.decisionRatePct >= 0 && m.decisionRatePct <= 100, 'decision rate is a percentage');
        System.assertNotEquals(null, m.avgHoursToDecide, 'MTTA computed once something is decided');

        // Adoption
        System.assert(m.builtInChannelsOn >= 1, 'Default_Config enables built-in channels');
        System.assertEquals(0, m.channelsConnected, 'no other-app channels seeded in this test');
    }

    @IsTest static void metricsSafeWithNoApprovals() {
        Test.startTest();
        HealthMetricsService.Metrics m = HealthMetricsService.getMetrics();
        Test.stopTest();
        System.assertEquals(0, m.approvalsDecided);
        System.assertEquals(0, m.decisionRatePct, 'no approvals → 0% decided, no divide-by-zero');
        System.assertEquals(null, m.avgHoursToDecide, 'nothing decided → null MTTA');
    }
}
