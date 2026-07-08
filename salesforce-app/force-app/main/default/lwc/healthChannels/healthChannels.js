import { LightningElement, track } from 'lwc';
import { ShowToastEvent } from 'lightning/platformShowToastEvent';
import getChannels from '@salesforce/apex/HealthChannelService.getChannels';
import saveChannel from '@salesforce/apex/HealthChannelService.saveChannel';
import deleteChannel from '@salesforce/apex/HealthChannelService.deleteChannel';
import setEnabled from '@salesforce/apex/HealthChannelService.setEnabled';
import testChannel from '@salesforce/apex/HealthChannelService.testChannel';

const TYPE_OPTIONS = [
    { label: 'Microsoft Teams', value: 'Teams' },
    { label: 'PagerDuty', value: 'PagerDuty' },
    { label: 'ServiceNow', value: 'ServiceNow' },
    { label: 'SIEM / Other', value: 'Other' },
    { label: 'webhook.site (demo)', value: 'WebhookSite' }
];

const PRE_AUTHORIZED = new Set(['webhook.site', 'events.pagerduty.com']);

function statusBadgeClass(status) {
    if (!status) return 'slds-badge slds-badge_lightest';
    if (status.startsWith('OK')) return 'slds-badge slds-theme_success';
    if (status.startsWith('Blocked') || status.startsWith('Error')) return 'slds-badge slds-theme_error';
    return 'slds-badge slds-badge_lightest';
}

/**
 * Self-service "Other Apps" channel manager. Backed by a real object
 * (Health_Channel__c), not a mock — Save inserts a row, Test fires a real
 * synchronous callout, Delete removes it. The one honest platform caveat: a
 * brand-new domain needs a one-time Remote Site Setting from the admin, which
 * Test surfaces explicitly instead of failing silently.
 */
export default class HealthChannels extends LightningElement {
    @track channels = [];
    @track loading = false;
    @track showForm = false;
    @track testingId = null;

    name = '';
    channelType = 'Other';
    webhookUrl = '';
    typeOptions = TYPE_OPTIONS;

    connectedCallback() {
        this.load();
    }

    async load() {
        this.loading = true;
        try {
            const rows = await getChannels();
            this.channels = rows.map((c) => ({
                ...c,
                statusBadgeClass: statusBadgeClass(c.Last_Test_Status__c),
                domainNote: this.domainNote(c.Webhook_URL__c)
            }));
        } catch (e) {
            this.toast('Couldn’t load channels', this.err(e), 'error');
        } finally {
            this.loading = false;
        }
    }

    domainNote(url) {
        try {
            const host = new URL(url).hostname;
            return PRE_AUTHORIZED.has(host) ? '' : `Needs a Remote Site Setting for ${host} the first time`;
        } catch (e) {
            return '';
        }
    }

    get hasChannels() {
        return this.channels.length > 0;
    }
    get addButtonLabel() {
        return this.showForm ? 'Cancel' : '+ Add Channel';
    }
    get canSave() {
        return !this.loading && this.name && this.webhookUrl;
    }

    toggleForm() {
        this.showForm = !this.showForm;
    }
    handleName(e) {
        this.name = e.target.value;
    }
    handleType(e) {
        this.channelType = e.target.value;
    }
    handleUrl(e) {
        this.webhookUrl = e.target.value;
    }

    async handleSave() {
        this.loading = true;
        try {
            await saveChannel({
                name: this.name,
                channelType: this.channelType,
                webhookUrl: this.webhookUrl,
                enabled: true
            });
            this.toast('Channel added', `${this.name} will receive future scan reports. Click Test to verify delivery now.`, 'success');
            this.name = '';
            this.webhookUrl = '';
            this.channelType = 'Other';
            this.showForm = false;
            await this.load();
        } catch (e) {
            this.toast('Couldn’t add channel', this.err(e), 'error');
        } finally {
            this.loading = false;
        }
    }

    async handleToggle(event) {
        const id = event.currentTarget.dataset.id;
        const enabled = event.target.checked;
        try {
            await setEnabled({ channelId: id, enabled });
            this.toast(enabled ? 'Channel enabled' : 'Channel disabled', '', 'success');
            await this.load();
        } catch (e) {
            this.toast('Couldn’t update channel', this.err(e), 'error');
        }
    }

    async handleTest(event) {
        const id = event.currentTarget.dataset.id;
        this.testingId = id;
        try {
            const result = await testChannel({ channelId: id });
            this.toast(
                result.startsWith('OK') ? 'Test succeeded' : 'Test result',
                result,
                result.startsWith('OK') ? 'success' : 'warning'
            );
            await this.load();
        } catch (e) {
            this.toast('Test failed', this.err(e), 'error');
        } finally {
            this.testingId = null;
        }
    }

    async handleDelete(event) {
        const id = event.currentTarget.dataset.id;
        this.loading = true;
        try {
            await deleteChannel({ channelId: id });
            await this.load();
        } catch (e) {
            this.toast('Couldn’t remove channel', this.err(e), 'error');
        } finally {
            this.loading = false;
        }
    }

    err(e) {
        return (e && e.body && e.body.message) || (e && e.message) || 'Unknown error';
    }
    toast(title, message, variant) {
        this.dispatchEvent(new ShowToastEvent({ title, message, variant }));
    }
}
