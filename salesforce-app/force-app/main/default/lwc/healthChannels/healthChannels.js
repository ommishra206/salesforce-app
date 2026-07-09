import { LightningElement, track } from 'lwc';
import { ShowToastEvent } from 'lightning/platformShowToastEvent';
import LightningConfirm from 'lightning/confirm';
import getChannels from '@salesforce/apex/HealthChannelService.getChannels';
import getBuiltInChannels from '@salesforce/apex/HealthChannelService.getBuiltInChannels';
import getAlertEmail from '@salesforce/apex/HealthChannelService.getAlertEmail';
import updateAlertEmail from '@salesforce/apex/HealthChannelService.updateAlertEmail';
import getSlackWebhookInfo from '@salesforce/apex/HealthChannelService.getSlackWebhookInfo';
import updateSlackWebhook from '@salesforce/apex/HealthChannelService.updateSlackWebhook';
import clearSlackWebhook from '@salesforce/apex/HealthChannelService.clearSlackWebhook';
import saveChannel from '@salesforce/apex/HealthChannelService.saveChannel';
import updateChannel from '@salesforce/apex/HealthChannelService.updateChannel';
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

const SLACK_METHOD_OPTIONS = [
    { label: 'Named Credential (secure default)', value: 'nc' },
    { label: 'Custom webhook URL', value: 'url' }
];

const PRE_AUTHORIZED = new Set(['webhook.site', 'events.pagerduty.com', 'hooks.slack.com']);

const EDIT_KIND = {
    'Email': 'email',
    'Slack': 'slack',
    'In-app & Mobile': 'inapp',
    'Webhook (config)': 'webhookconfig'
};

function statusBadgeClass(status) {
    if (!status) return 'slds-badge slds-badge_lightest';
    if (status.startsWith('OK')) return 'slds-badge slds-theme_success';
    if (status.startsWith('Blocked') || status.startsWith('Error')) return 'slds-badge slds-theme_error';
    return 'slds-badge slds-badge_lightest';
}

/**
 * Connected Channels manager. Built-in channels (In-app, Email, Slack, config
 * webhook) show read-only status with an Edit pop-up scoped to what each can
 * actually change (email recipient, Slack URL/auth method); native/config ones
 * get an informational pop-up. Admin-added "Other Apps" (Health_Channel__c) are
 * fully CRUD — add inline, edit/test/remove per row.
 */
export default class HealthChannels extends LightningElement {
    @track channels = [];
    @track builtIns = [];
    @track loading = false;
    @track showForm = false;

    // add-form fields
    name = '';
    channelType = 'Other';
    webhookUrl = '';
    typeOptions = TYPE_OPTIONS;

    // current built-in values (for pre-filling the modal)
    alertEmail = '';
    @track slackInfo = { custom: false, display: '' };

    // ---- edit modal ----
    @track modalOpen = false;
    @track modalKind = ''; // email | slack | app | inapp | webhookconfig
    emailDraft = '';
    @track slackMethod = 'nc';
    slackDraft = '';
    slackMethodOptions = SLACK_METHOD_OPTIONS;
    editId = null;
    editName = '';
    editType = 'Other';
    editUrl = '';

    connectedCallback() {
        this.load();
    }

    async load() {
        this.loading = true;
        try {
            const [rows, built, email, slack] = await Promise.all([
                getChannels(), getBuiltInChannels(), getAlertEmail(), getSlackWebhookInfo()
            ]);
            this.alertEmail = email || '';
            this.slackInfo = slack || { custom: false, display: '' };
            this.channels = rows.map((c) => ({
                ...c,
                statusBadgeClass: statusBadgeClass(c.Last_Test_Status__c),
                domainNote: this.domainNote(c.Webhook_URL__c)
            }));
            this.builtIns = built.map((b) => ({
                key: b.name,
                name: b.name,
                description: b.description,
                editKind: EDIT_KIND[b.name] || 'inapp',
                statusLabel: b.enabled ? 'Enabled' : 'Off',
                statusBadgeClass: 'slds-badge ' + (b.enabled ? 'slds-theme_success' : 'slds-badge_lightest')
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

    get hasBuiltIns() {
        return this.builtIns.length > 0;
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
    get saveDisabled() {
        return !this.canSave;
    }

    // ---- add form (inline) ----
    toggleForm() {
        this.showForm = !this.showForm;
        if (!this.showForm) this.resetForm();
    }
    resetForm() {
        this.name = '';
        this.webhookUrl = '';
        this.channelType = 'Other';
    }
    handleName(e) { this.name = e.target.value; }
    handleType(e) { this.channelType = e.target.value; }
    handleUrl(e) { this.webhookUrl = e.target.value; }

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
            this.showForm = false;
            this.resetForm();
            await this.load();
        } catch (e) {
            this.toast('Couldn’t add channel', this.err(e), 'error');
        } finally {
            this.loading = false;
        }
    }

    // ---- edit modal: openers ----
    openBuiltInModal(event) {
        const kind = event.currentTarget.dataset.kind;
        this.modalKind = kind;
        if (kind === 'email') {
            this.emailDraft = this.alertEmail;
        } else if (kind === 'slack') {
            this.slackMethod = this.slackInfo.custom ? 'url' : 'nc';
            this.slackDraft = ''; // never prefill the secret
        }
        this.modalOpen = true;
    }

    openAppModal(event) {
        const id = event.currentTarget.dataset.id;
        const row = this.channels.find((c) => c.Id === id);
        if (!row) return;
        this.editId = id;
        this.editName = row.Name;
        this.editType = row.Channel_Type__c || 'Other';
        this.editUrl = row.Webhook_URL__c;
        this.modalKind = 'app';
        this.modalOpen = true;
    }

    closeModal() {
        this.modalOpen = false;
        this.modalKind = '';
    }

    // ---- edit modal: field handlers ----
    handleEmailInput(e) { this.emailDraft = e.target.value; }
    handleSlackMethod(e) { this.slackMethod = e.detail.value; }
    handleSlackInput(e) { this.slackDraft = e.target.value; }
    handleEditName(e) { this.editName = e.target.value; }
    handleEditType(e) { this.editType = e.detail.value; }
    handleEditUrl(e) { this.editUrl = e.target.value; }

    async handleModalSave() {
        this.loading = true;
        try {
            if (this.modalKind === 'email') {
                await updateAlertEmail({ email: this.emailDraft });
                this.toast('Email channel updated', `Scan digests now go to ${this.emailDraft}.`, 'success');
            } else if (this.modalKind === 'slack') {
                if (this.slackMethod === 'url') {
                    await updateSlackWebhook({ url: this.slackDraft });
                    this.toast('Slack channel updated', 'Custom webhook URL saved — used on the next scan.', 'success');
                } else {
                    await clearSlackWebhook();
                    this.toast('Slack channel updated', 'Now using the secure Named Credential.', 'success');
                }
            } else if (this.modalKind === 'app') {
                await updateChannel({
                    channelId: this.editId,
                    name: this.editName,
                    channelType: this.editType,
                    webhookUrl: this.editUrl
                });
                this.toast('Channel updated', `${this.editName} saved. Click Test to re-verify delivery.`, 'success');
            }
            this.closeModal();
            await this.load();
        } catch (e) {
            this.toast('Couldn’t save changes', this.err(e), 'error');
        } finally {
            this.loading = false;
        }
    }

    // ---- edit modal: view helpers ----
    get isEmailModal() { return this.modalKind === 'email'; }
    get isSlackModal() { return this.modalKind === 'slack'; }
    get isAppModal() { return this.modalKind === 'app'; }
    get isInappModal() { return this.modalKind === 'inapp'; }
    get isConfigModal() { return this.modalKind === 'webhookconfig'; }
    get slackUsesUrl() { return this.slackMethod === 'url'; }
    get modalHasSave() {
        return this.isEmailModal || this.isSlackModal || this.isAppModal;
    }
    get modalCloseLabel() {
        return this.modalHasSave ? 'Cancel' : 'Close';
    }
    get modalTitle() {
        switch (this.modalKind) {
            case 'email': return 'Edit Email channel';
            case 'slack': return 'Edit Slack channel';
            case 'app': return 'Edit channel';
            case 'inapp': return 'In-app & Mobile channel';
            case 'webhookconfig': return 'Config webhook channel';
            default: return 'Edit channel';
        }
    }

    // ---- other-apps row actions ----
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
        this.loading = true; // gives the row spinner + disables actions during the live callout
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
            this.loading = false;
        }
    }

    async handleDelete(event) {
        const id = event.currentTarget.dataset.id;
        const row = this.channels.find((c) => c.Id === id);
        const confirmed = await LightningConfirm.open({
            message: `Remove "${row ? row.Name : 'this channel'}"? Scan reports will stop going here.`,
            label: 'Remove channel',
            theme: 'warning'
        });
        if (!confirmed) return;
        this.loading = true;
        try {
            await deleteChannel({ channelId: id });
            this.toast('Channel removed', '', 'success');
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
