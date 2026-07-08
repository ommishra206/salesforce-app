@IsTest
private class HealthChannelServiceTest {

    private class OkMock implements HttpCalloutMock {
        public HttpResponse respond(HttpRequest req) {
            HttpResponse res = new HttpResponse();
            res.setStatusCode(200);
            res.setBody('ok');
            return res;
        }
    }

    private class BlockedMock implements HttpCalloutMock {
        public HttpResponse respond(HttpRequest req) {
            throw new System.CalloutException('Unauthorized endpoint, please check Setup->Security->Remote site settings.');
        }
    }

    @IsTest static void saveGetAndDeleteChannel() {
        Test.startTest();
        Health_Channel__c ch = HealthChannelService.saveChannel('Demo Teams', 'Teams', 'https://webhook.site/demo', true);
        Test.stopTest();

        List<Health_Channel__c> all = HealthChannelService.getChannels();
        System.assertEquals(1, all.size());
        System.assertEquals('Demo Teams', all[0].Name);

        HealthChannelService.setEnabled(ch.Id, false);
        System.assertEquals(false, [SELECT Enabled__c FROM Health_Channel__c WHERE Id = :ch.Id].Enabled__c);

        HealthChannelService.deleteChannel(ch.Id);
        System.assertEquals(0, HealthChannelService.getChannels().size());
    }

    @IsTest static void testChannelRecordsSuccess() {
        Health_Channel__c ch = HealthChannelService.saveChannel('Demo', 'Other', 'https://webhook.site/demo', true);
        Test.setMock(HttpCalloutMock.class, new OkMock());

        Test.startTest();
        String result = HealthChannelService.testChannel(ch.Id);
        Test.stopTest();

        System.assert(result.startsWith('OK'), 'expected an OK result, got: ' + result);
        System.assertEquals(result, [SELECT Last_Test_Status__c FROM Health_Channel__c WHERE Id = :ch.Id].Last_Test_Status__c);
    }

    @IsTest static void testChannelSurfacesBlockedEndpoint() {
        Health_Channel__c ch = HealthChannelService.saveChannel('Demo', 'Other', 'https://not-authorized.example.com', true);
        Test.setMock(HttpCalloutMock.class, new BlockedMock());

        Test.startTest();
        String result = HealthChannelService.testChannel(ch.Id);
        Test.stopTest();

        System.assert(result.startsWith('Blocked'), 'expected a Blocked result, got: ' + result);
    }

    @IsTest static void dispatchToAllEnqueuesOnlyEnabledChannels() {
        HealthChannelService.saveChannel('On', 'Other', 'https://webhook.site/on', true);
        HealthChannelService.saveChannel('Off', 'Other', 'https://webhook.site/off', false);
        Test.setMock(HttpCalloutMock.class, new OkMock());

        Test.startTest();
        HealthChannelService.dispatchToAll(new Map<String, Object>{ 'eventType' => 'test' });
        System.assertEquals(1, Limits.getAsyncCalls(), 'only the enabled channel should have enqueued a job');
        Test.stopTest();
    }

    @IsTest static void dispatcherCountsEnabledChannelsInResult() {
        HealthChannelService.saveChannel('Demo', 'Other', 'https://webhook.site/demo', true);
        HealthScanService.Report rpt = HealthScanService.scan('RedAlert');

        Test.startTest();
        HealthAlertDispatcher.DispatchResult result = HealthAlertDispatcher.dispatch(rpt, null);
        Test.stopTest();

        System.assertEquals(1, result.customChannelsQueued);
        System.assert(result.message.contains('other app channel'), result.message);
    }
}
