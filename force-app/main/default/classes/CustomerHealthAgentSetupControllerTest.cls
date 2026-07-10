@IsTest
private class CustomerHealthAgentSetupControllerTest {

    static final String JOB_NAME = 'Health Monitor - Automated';

    static CustomerHealthAgentSetupController.ConfigView baseView() {
        CustomerHealthAgentSetupController.ConfigView v = new CustomerHealthAgentSetupController.ConfigView();
        v.monitoringEnabled = true;
        v.scanMode = 'Scheduled';
        v.scanCadence = 'Daily';
        v.healthProfile = 'Standard';
        v.detectSecurity = true;
        v.detectPerformance = true;
        v.detectTechnicalDebt = true;
        v.detectUnusedResources = true;
        v.notificationEnabled = true;
        v.emailEnabled = true;
        v.slackEnabled = true;
        v.teamsEnabled = false;
        v.webhookEnabled = false;
        v.alertEmail = 'admin@example.com';
        v.webhookUrl = null;
        v.minimumSeverity = 'warning';
        v.automationLevel = 'Tier1And2';
        return v;
    }

    @IsTest static void getConfigurationReadsFromMetadata() {
        Test.startTest();
        CustomerHealthAgentSetupController.ConfigView v = CustomerHealthAgentSetupController.getConfiguration();
        Test.stopTest();
        System.assertNotEquals(null, v);
        System.assertEquals(true, v.monitoringEnabled, 'Default_Config ships enabled');
        System.assert(String.isNotBlank(v.scanMode));
        System.assert(String.isNotBlank(v.scanCadence));
        System.assert(String.isNotBlank(v.healthProfile));
        System.assertEquals(true, v.detectSecurity, 'detection defaults on');
        System.assert(String.isNotBlank(v.minimumSeverity));
        System.assert(String.isNotBlank(v.automationLevel));
    }

    @IsTest static void saveSchedulesWhenMonitoringOnAndScheduled() {
        HealthMonitoringAdmin.disableAutomatedMonitoring(); // known clean state
        CustomerHealthAgentSetupController.ConfigView v = baseView();
        v.scanCadence = 'Weekly';

        Test.startTest();
        CustomerHealthAgentSetupController.SaveResult res =
            CustomerHealthAgentSetupController.saveConfiguration(JSON.serialize(v));
        Test.stopTest();

        System.assertNotEquals(null, res.message);
        System.assertEquals(true, res.scheduleActive, 'Scheduled + monitoring on → job scheduled');
        System.assertEquals(1, [SELECT COUNT() FROM CronTrigger WHERE CronJobDetail.Name = :JOB_NAME]);
        System.assertEquals('Weekly', HealthMonitoringAdmin.effectiveCadence(), 'cadence applied');
    }

    @IsTest static void saveDisablesScheduleWhenEventDrivenOnly() {
        CustomerHealthAgentSetupController.ConfigView v = baseView();
        v.scanMode = 'EventDriven';

        Test.startTest();
        HealthMonitoringAdmin.enableAutomatedMonitoring('Daily'); // pre-existing schedule
        CustomerHealthAgentSetupController.SaveResult res =
            CustomerHealthAgentSetupController.saveConfiguration(JSON.serialize(v));
        Test.stopTest();

        System.assertEquals(false, res.scheduleActive, 'event-driven-only → no schedule');
        System.assertEquals(0, [SELECT COUNT() FROM CronTrigger WHERE CronJobDetail.Name = :JOB_NAME]);
    }

    @IsTest static void saveDisablesScheduleWhenMonitoringOff() {
        CustomerHealthAgentSetupController.ConfigView v = baseView();
        v.monitoringEnabled = false;

        Test.startTest();
        CustomerHealthAgentSetupController.SaveResult res =
            CustomerHealthAgentSetupController.saveConfiguration(JSON.serialize(v));
        Test.stopTest();

        System.assertEquals(false, res.scheduleActive, 'monitoring off → no schedule');
    }

    @IsTest static void saveClearsRuntimeEmailOverride() {
        // Seed a runtime override, then save from Setup → override cleared so the
        // metadata value the Setup page just wrote becomes authoritative.
        Health_Overrides__c o = Health_Overrides__c.getOrgDefaults();
        o.SetupOwnerId = UserInfo.getOrganizationId();
        o.Alert_Email__c = 'override@example.com';
        upsert o;

        Test.startTest();
        CustomerHealthAgentSetupController.saveConfiguration(JSON.serialize(baseView()));
        Test.stopTest();

        System.assertEquals(null, Health_Overrides__c.getOrgDefaults().Alert_Email__c,
            'Setup save clears the alert-email override');
    }

    @IsTest static void healthSnapshotRunsRealScan() {
        Test.startTest();
        CustomerHealthAgentSetupController.HealthSnapshot s = CustomerHealthAgentSetupController.getHealthSnapshot();
        Test.stopTest();
        System.assert(String.isNotBlank(s.orgName), 'reports the real org name');
        System.assert(s.score >= 0 && s.score <= 100, 'score in range');
        System.assert(String.isNotBlank(s.grade));
    }

    @IsTest static void runScanNowScansAndDispatches() {
        Test.startTest();
        CustomerHealthAgentSetupController.HealthSnapshot s = CustomerHealthAgentSetupController.runScanNow();
        Test.stopTest();
        System.assert(String.isNotBlank(s.orgName));
        System.assertNotEquals(null, s.dispatchMessage, 'the manual run also dispatches, not just previews');
    }
}
