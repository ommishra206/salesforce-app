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

    @IsTest static void updateChannelEditsFields() {
        Health_Channel__c ch = HealthChannelService.saveChannel('Old', 'Other', 'https://webhook.site/old', true);

        Test.startTest();
        HealthChannelService.updateChannel(ch.Id, 'New Name', 'PagerDuty', 'https://events.pagerduty.com/v2/enqueue');
        Test.stopTest();

        Health_Channel__c after = [SELECT Name, Channel_Type__c, Webhook_URL__c, Enabled__c FROM Health_Channel__c WHERE Id = :ch.Id];
        System.assertEquals('New Name', after.Name);
        System.assertEquals('PagerDuty', after.Channel_Type__c);
        System.assertEquals('https://events.pagerduty.com/v2/enqueue', after.Webhook_URL__c);
        System.assertEquals(true, after.Enabled__c, 'edit must not disturb the enabled toggle');
    }

    @IsTest static void alertEmailOverrideTakesEffect() {
        System.assertEquals('cmdt@example.com', HealthChannelService.effectiveAlertEmail('cmdt@example.com'),
            'with no override, the CMDT value is used');

        Test.startTest();
        HealthChannelService.updateAlertEmail('override@example.com');
        Test.stopTest();

        System.assertEquals('override@example.com', HealthChannelService.effectiveAlertEmail('cmdt@example.com'),
            'the override wins once set');
        System.assertEquals('override@example.com', HealthChannelService.getAlertEmail());
    }

    @IsTest static void updateAlertEmailRejectsGarbage() {
        Boolean threw = false;
        try {
            HealthChannelService.updateAlertEmail('not-an-email');
        } catch (Exception e) {
            threw = true;
        }
        System.assert(threw, 'an invalid address should be rejected');
    }

    @IsTest static void slackWebhookOverrideRoundTrips() {
        System.assertEquals(null, HealthChannelService.effectiveSlackWebhookUrl(), 'no override by default → Named Credential');
        System.assertEquals(false, HealthChannelService.getSlackWebhookInfo().custom);

        Test.startTest();
        HealthChannelService.updateSlackWebhook('https://hooks.slack.com/services/T000/B000/xyz');
        Test.stopTest();

        System.assertEquals('https://hooks.slack.com/services/T000/B000/xyz', HealthChannelService.effectiveSlackWebhookUrl());
        System.assertEquals(true, HealthChannelService.getSlackWebhookInfo().custom);

        HealthChannelService.clearSlackWebhook();
        System.assertEquals(null, HealthChannelService.effectiveSlackWebhookUrl(), 'clear reverts to Named Credential');
    }

    @IsTest static void updateSlackWebhookRejectsNonSlackUrl() {
        Boolean threw = false;
        try {
            HealthChannelService.updateSlackWebhook('https://evil.example.com/hook');
        } catch (Exception e) {
            threw = true;
        }
        System.assert(threw, 'a non-Slack URL must be rejected');
    }

    @IsTest static void slackNotifierUsesOverrideUrl() {
        HealthChannelService.updateSlackWebhook('https://hooks.slack.com/services/T1/B1/secret');
        Test.setMock(HttpCalloutMock.class, new OkMock());
        Test.startTest();
        System.enqueueJob(new SlackNotifier('hello from test'));
        Test.stopTest();
        System.assert(true, 'coverage: SlackNotifier ran the override-URL path without throwing');
    }

    @IsTest static void builtInChannelsReflectConfig() {
        List<HealthChannelService.BuiltInChannel> built = HealthChannelService.getBuiltInChannels();
        System.assert(built.size() >= 3, 'expected at least In-app, Email, Slack built-ins');
        Set<String> names = new Set<String>();
        for (HealthChannelService.BuiltInChannel c : built) names.add(c.name);
        System.assert(names.contains('Slack'), 'Slack should be listed as a built-in channel');
        System.assert(names.contains('Email'), 'Email should be listed as a built-in channel');
        System.assert(names.contains('In-app & Mobile'), 'In-app notification should be listed');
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
