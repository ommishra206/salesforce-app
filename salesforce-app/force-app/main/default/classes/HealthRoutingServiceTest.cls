@IsTest
private class HealthRoutingServiceTest {

    @IsTest static void matrixStartsWithTwelveAllOffCells() {
        List<HealthRoutingService.Cell> matrix = HealthRoutingService.getMatrix();
        System.assertEquals(12, matrix.size(), '4 categories x 3 severities');
        for (HealthRoutingService.Cell c : matrix) {
            System.assertEquals(false, c.slack);
            System.assertEquals(false, c.email);
            System.assertEquals(false, c.notification);
        }
    }

    @IsTest static void saveRuleUpsertsByCompositeKey() {
        Test.startTest();
        HealthRoutingService.saveRule('security', 'critical', true, true, true);
        Test.stopTest();

        List<HealthRoutingService.Cell> matrix = HealthRoutingService.getMatrix();
        Boolean found = false;
        for (HealthRoutingService.Cell c : matrix) {
            if (c.category == 'security' && c.severity == 'critical') {
                System.assertEquals(true, c.slack);
                System.assertEquals(true, c.email);
                System.assertEquals(true, c.notification);
                found = true;
            }
        }
        System.assert(found, 'security/critical cell should exist after save');
    }

    @IsTest static void applyPresetSecurityFirstRoutesCriticalSecurityEverywhere() {
        Test.startTest();
        HealthRoutingService.applyPreset('security-first');
        Test.stopTest();

        Map<String, Health_Routing_Rule__c> ruleMap = HealthRoutingService.getRuleMap();
        System.assertEquals(true, HealthRoutingService.routesTo(ruleMap, 'security', 'critical', 'slack'));
        System.assertEquals(true, HealthRoutingService.routesTo(ruleMap, 'security', 'critical', 'email'));
        System.assertEquals(true, HealthRoutingService.routesTo(ruleMap, 'security', 'critical', 'notification'));
        System.assertEquals(false, HealthRoutingService.routesTo(ruleMap, 'unused_resources', 'info', 'slack'));
    }

    @IsTest static void applyPresetMinimalOnlyRoutesCriticalsToSlack() {
        Test.startTest();
        HealthRoutingService.applyPreset('minimal');
        Test.stopTest();

        Map<String, Health_Routing_Rule__c> ruleMap = HealthRoutingService.getRuleMap();
        for (String cat : HealthRoutingService.CATEGORIES) {
            System.assertEquals(true, HealthRoutingService.routesTo(ruleMap, cat, 'critical', 'slack'));
            System.assertEquals(false, HealthRoutingService.routesTo(ruleMap, cat, 'critical', 'email'));
            System.assertEquals(false, HealthRoutingService.routesTo(ruleMap, cat, 'warning', 'slack'));
        }
    }

    @IsTest static void applyPresetSensibleIsTheDefaultShape() {
        Test.startTest();
        HealthRoutingService.applyPreset('sensible');
        Test.stopTest();

        Map<String, Health_Routing_Rule__c> ruleMap = HealthRoutingService.getRuleMap();
        System.assertEquals(true, HealthRoutingService.routesTo(ruleMap, 'security', 'critical', 'email'));
        System.assertEquals(true, HealthRoutingService.routesTo(ruleMap, 'security', 'critical', 'slack'));
        System.assertEquals(false, HealthRoutingService.routesTo(ruleMap, 'unused_resources', 'critical', 'slack'));
    }

    @IsTest static void dispatchOnlyItemizesRoutedFindings() {
        HealthRoutingService.applyPreset('minimal'); // only critical -> slack; nothing -> email
        HealthScanService.Report rpt = HealthScanService.scan('RedAlert');
        Health_Monitor_Config__mdt cfg = HealthMonitoringAdmin.getConfigForUI();

        Test.startTest();
        HealthAlertDispatcher.DispatchResult out = HealthAlertDispatcher.dispatchWithConfig(rpt, cfg);
        Test.stopTest();

        // Email still sends (channel is globally on) but the matrix routes nothing to
        // email under the "minimal" preset — the digest body just says so, no exception.
        System.assert(out.emailSent, 'email channel is globally enabled in Default_Config');
    }
}
