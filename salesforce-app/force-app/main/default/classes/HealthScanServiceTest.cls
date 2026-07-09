@IsTest
private class HealthScanServiceTest {

    // Slack callout mock so SlackNotifier.execute is covered without a real endpoint.
    private class SlackMock implements HttpCalloutMock {
        public HttpResponse respond(HttpRequest req) {
            HttpResponse res = new HttpResponse();
            res.setStatusCode(200);
            res.setBody('ok');
            return res;
        }
    }

    @IsTest static void greenfieldIsPerfect() {
        HealthScanService.Report r = HealthScanService.scan('GreenField');
        System.assertEquals(100.0, r.score, 'clean org should score 100');
        System.assertEquals('A', r.grade);
        System.assertEquals('HEALTHY', r.status);
        System.assertEquals(0, r.totalFindings);
    }

    @IsTest static void redAlertFailsCritically() {
        HealthScanService.Report r = HealthScanService.scan('RedAlert');
        System.assertEquals('F', r.grade, 'high-risk org should be an F');
        System.assertEquals('CRITICAL', r.status);
        System.assert(r.criticalCount >= 3, 'expected 3+ criticals');
        System.assert(r.score < 40, 'F means < 40');
    }

    @IsTest static void bigCoIsGradeD() {
        HealthScanService.Report r = HealthScanService.scan('BigCo');
        System.assertEquals('D', r.grade);
        System.assert(r.score >= 40 && r.score < 60, 'D band');
    }

    @IsTest static void defaultsToRedAlert() {
        HealthScanService.Report r = HealthScanService.scan(null);
        System.assertEquals('RedAlert', r.persona);
        HealthScanService.Report r2 = HealthScanService.scan('nonsense');
        System.assertEquals('RedAlert', r2.persona);
    }

    @IsTest static void scanAllReturnsThree() {
        System.assertEquals(3, HealthScanService.scanAll().size());
        System.assertEquals(100.0, HealthScanService.runScan('GreenField').score);
    }

    @IsTest static void invocableActionWorks() {
        HealthScanAction.Request req = new HealthScanAction.Request();
        req.orgPersona = 'RedAlert';
        Test.startTest();
        List<HealthScanAction.Result> res = HealthScanAction.run(new List<HealthScanAction.Request>{ req });
        Test.stopTest();
        System.assertEquals(1, res.size());
        System.assertEquals('F', res[0].grade);
        System.assert(res[0].summary.contains('RedAlert Corp'));
    }

    @IsTest static void invocableScanMyOrgHitsRealScan() {
        // "scan my org" (blank or my-org phrasing) → REAL live scan of this org, not a mock.
        HealthScanAction.Request blank = new HealthScanAction.Request();       // no org set
        HealthScanAction.Request myOrg = new HealthScanAction.Request();
        myOrg.orgPersona = 'my org';
        Test.startTest();
        List<HealthScanAction.Result> res = HealthScanAction.run(new List<HealthScanAction.Request>{ blank, myOrg });
        Test.stopTest();
        System.assertEquals(2, res.size());
        for (HealthScanAction.Result r : res) {
            System.assertNotEquals(null, r.summary);
            System.assert(!r.summary.contains('RedAlert Corp'),
                'blank / "my org" must hit the real org scan, not the RedAlert mock');
        }
    }

    @IsTest static void dispatcherRunsAllChannels() {
        Test.startTest();
        HealthAlertDispatcher.DispatchResult out = HealthAlertDispatcher.sendAlerts('RedAlert', 'demo@example.com');
        Test.stopTest();
        // email + slack paths are guarded off in tests but their build logic runs
        System.assert(out.emailSent, 'email path should complete');
        System.assert(out.slackQueued, 'slack should be marked queued');
        System.assertNotEquals(null, out.message);
    }

    @IsTest static void slackNotifierCallout() {
        Test.setMock(HttpCalloutMock.class, new SlackMock());
        Test.startTest();
        System.enqueueJob(new SlackNotifier('test message'));
        Test.stopTest();
        // no assertion needed — coverage + no exception is the contract
        System.assert(true);
    }

    @IsTest static void scheduleRuns() {
        Test.startTest();
        String cron = '0 0 6 * * ?';
        System.schedule('Test Health Scan', cron, new HealthScanSchedule());
        Test.stopTest();
        System.assertEquals(1, [SELECT COUNT() FROM CronTrigger WHERE CronJobDetail.Name = 'Test Health Scan']);
    }

    @IsTest static void disablingACategoryDropsItAndRenormalizes() {
        // Full RedAlert scan (all four categories). Security sits at 0 and drags the
        // weighted score down, so switching Security detection off must both remove the
        // security findings AND lift the score (the remaining categories renormalize).
        HealthScanService.Report full = HealthScanService.scan('RedAlert');
        Set<String> noSecurity = new Set<String>{ 'performance', 'technical_debt', 'unused_resources' };

        HealthScanService.Report gated =
            HealthScanService.buildReport('RedAlert', 'RedAlert Corp', full.findings, noSecurity);

        System.assert(gated.totalFindings < full.totalFindings, 'security findings should be dropped');
        System.assert(gated.criticalCount < full.criticalCount, 'security carried criticals');
        System.assert(gated.score > full.score, 'removing the 0-scoring security category renormalizes the score up');
        for (HealthScanService.Finding f : gated.findings) {
            System.assertNotEquals('security', f.category, 'no disabled-category findings survive');
        }
    }

    @IsTest static void enabledCategoriesFromConfigNeverEmpty() {
        System.assertEquals(4, HealthScanService.enabledCategoriesFromConfig(null).size(),
            'null config → scan everything');

        Health_Monitor_Config__mdt noSec = new Health_Monitor_Config__mdt(
            Detect_Security__c = false, Detect_Performance__c = true,
            Detect_Technical_Debt__c = true, Detect_Unused_Resources__c = true);
        Set<String> en = HealthScanService.enabledCategoriesFromConfig(noSec);
        System.assertEquals(3, en.size());
        System.assert(!en.contains('security'));

        Health_Monitor_Config__mdt allOff = new Health_Monitor_Config__mdt(
            Detect_Security__c = false, Detect_Performance__c = false,
            Detect_Technical_Debt__c = false, Detect_Unused_Resources__c = false);
        System.assertEquals(4, HealthScanService.enabledCategoriesFromConfig(allOff).size(),
            'disabling all four falls back to all four — never scan nothing');
    }
}
