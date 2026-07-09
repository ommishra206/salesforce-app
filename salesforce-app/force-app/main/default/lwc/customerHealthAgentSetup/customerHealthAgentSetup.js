import { LightningElement, track } from 'lwc';
import { ShowToastEvent } from 'lightning/platformShowToastEvent';
import getConfiguration from '@salesforce/apex/CustomerHealthAgentSetupController.getConfiguration';
import getHealthSnapshot from '@salesforce/apex/CustomerHealthAgentSetupController.getHealthSnapshot';
import runScanNow from '@salesforce/apex/CustomerHealthAgentSetupController.runScanNow';
import saveConfiguration from '@salesforce/apex/CustomerHealthAgentSetupController.saveConfiguration';

/**
 * customerHealthAgentSetup — the admin-friendly configuration page for the Customer
 * Health Agent. It is a thin, presentation-only shell over
 * CustomerHealthAgentSetupController: it collects values and renders state, and holds no
 * business logic. Every setting is READ from Health_Monitor_Config__mdt on load and
 * WRITTEN back to it on Save (via the Apex controller's Metadata API call) — nothing is
 * hardcoded. The option catalogs below are just the fixed set of choices a picklist can
 * offer; the selected value always comes from metadata.
 */
export default class CustomerHealthAgentSetup extends LightningElement {
    @track config;          // mirrors the controller's ConfigView
    @track snapshot;        // live read-only health (score / grade / status)
    loading = true;
    loadingSnapshot = true;
    saving = false;
    scanning = false;
    lastScanLabel = '—';

    connectedCallback() {
        this.loadConfig();
        this.loadSnapshot();
    }

    async loadConfig() {
        this.loading = true;
        try {
            this.config = await getConfiguration();
        } catch (e) {
            this.toast('Couldn’t load configuration', this.err(e), 'error');
        } finally {
            this.loading = false;
        }
    }

    async loadSnapshot() {
        this.loadingSnapshot = true;
        try {
            this.snapshot = await getHealthSnapshot();
            this.lastScanLabel = this.nowLabel();
        } catch (e) {
            // Non-fatal — the config form still works without the header snapshot.
            this.snapshot = undefined;
        } finally {
            this.loadingSnapshot = false;
        }
    }

    // ---- field editing (generic; the LWC only mutates local state) ----
    handleField(event) {
        const field = event.target.dataset.field;
        if (!field) return;
        const t = event.target;
        let value;
        if (t.type === 'checkbox' || t.type === 'toggle') {
            value = t.checked;
        } else if (event.detail && event.detail.value !== undefined) {
            value = event.detail.value; // radio-group / combobox
        } else {
            value = t.value;
        }
        this.config = { ...this.config, [field]: value };
    }

    // ---- actions ----
    async handleSave() {
        this.saving = true;
        try {
            const result = await saveConfiguration({ configJson: JSON.stringify(this.config) });
            this.toast('Settings saved', result.message, 'success');
            // Re-read so the read-only schedule status reflects the reconciled job.
            await this.loadConfig();
        } catch (e) {
            this.toast('Save failed', this.err(e), 'error');
        } finally {
            this.saving = false;
        }
    }

    async handleRunScan() {
        this.scanning = true;
        try {
            this.snapshot = await runScanNow();
            this.lastScanLabel = this.nowLabel();
            const msg = this.snapshot.dispatchMessage
                ? `${this.snapshot.orgName}: ${this.snapshot.score}/100 (${this.snapshot.grade}). ${this.snapshot.dispatchMessage}`
                : `${this.snapshot.orgName}: ${this.snapshot.score}/100 (${this.snapshot.grade}).`;
            this.toast('Scan complete', msg, 'success');
        } catch (e) {
            this.toast('Scan failed', this.err(e), 'error');
        } finally {
            this.scanning = false;
        }
    }

    // ---- option catalogs (fixed choices; values are the canonical metadata strings) ----
    get scanModeOptions() {
        return [
            { label: 'Scheduled', value: 'Scheduled' },
            { label: 'Event Driven', value: 'EventDriven' },
            { label: 'Both', value: 'Both' }
        ];
    }
    get cadenceOptions() {
        const base = [
            { label: 'Hourly', value: 'Hourly' },
            { label: 'Daily', value: 'Daily' },
            { label: 'Weekly', value: 'Weekly' },
            { label: 'Monthly', value: 'Monthly' }
        ];
        const cur = this.config && this.config.scanCadence;
        if (cur && !base.some((o) => o.value === cur)) {
            base.unshift({ label: this.prettyCadence(cur), value: cur });
        }
        return base;
    }
    get healthProfileOptions() {
        return [
            { label: 'Standard', value: 'Standard' },
            { label: 'Security First', value: 'SecurityFirst' },
            { label: 'Integration Heavy', value: 'IntegrationHeavy' },
            { label: 'AI Readiness', value: 'AIReadiness' }
        ];
    }
    get severityOptions() {
        return [
            { label: 'Information', value: 'information' },
            { label: 'Warning', value: 'warning' },
            { label: 'Critical', value: 'critical' }
        ];
    }
    get automationOptions() {
        return [
            { label: 'Tier 1 only (auto-remediate low-risk)', value: 'Tier1Only' },
            { label: 'Tier 1 + Tier 2 (auto + human approval)', value: 'Tier1And2' },
            { label: 'Recommend only (never acts)', value: 'RecommendOnly' }
        ];
    }

    // ---- conditional field visibility ----
    get showEmailField() {
        return this.config && this.config.emailEnabled;
    }
    get showWebhookField() {
        return this.config && this.config.webhookEnabled;
    }
    get cadenceDisabled() {
        // Cadence only matters when a schedule will exist.
        return !this.config || this.config.scanMode === 'EventDriven';
    }

    // ---- hero header (reflects the live form state, so it updates as you toggle) ----
    get agentActive() {
        return !!(this.config && this.config.monitoringEnabled);
    }
    get statusLabel() {
        return this.agentActive ? 'Active' : 'Paused';
    }
    get statusPillClass() {
        return 'status-pill ' + (this.agentActive ? 'status-pill_active' : 'status-pill_paused');
    }
    get healthScoreLabel() {
        if (this.loadingSnapshot) return '…';
        if (!this.snapshot) return '—';
        return `${this.snapshot.score} / ${this.snapshot.grade}`;
    }
    get monitoringModeLabel() {
        if (!this.config) return '—';
        if (this.config.scanMode === 'Both') return 'Scheduled + Event Driven';
        if (this.config.scanMode === 'EventDriven') return 'Event Driven';
        return 'Scheduled';
    }
    get notificationChannelsLabel() {
        if (!this.config) return '—';
        const on = [];
        if (this.config.notificationEnabled) on.push('Salesforce Notification');
        if (this.config.emailEnabled) on.push('Email');
        if (this.config.slackEnabled) on.push('Slack');
        if (this.config.teamsEnabled) on.push('Microsoft Teams');
        if (this.config.webhookEnabled) on.push('Webhook');
        return on.length ? on.join(', ') : 'None';
    }
    get automationLabel() {
        if (!this.config) return '—';
        if (this.config.automationLevel === 'Tier1Only') return 'Tier 1 Automatic';
        if (this.config.automationLevel === 'RecommendOnly') return 'Recommend Only';
        return 'Tier 1 Automatic · Tier 2 Approval';
    }
    get scheduleStatusLabel() {
        if (!this.config) return '';
        if (!this.config.scheduleActive) return 'No automated schedule running.';
        const next = this.config.nextFireTime ? ` · next run ${this.formatDate(this.config.nextFireTime)}` : '';
        return `Scheduled (${this.config.scanCadence})${next}.`;
    }

    // ---- utilities ----
    prettyCadence(c) {
        const map = {
            Every6Hours: 'Every 6 hours',
            Every12Hours: 'Every 12 hours'
        };
        return map[c] || c;
    }
    nowLabel() {
        try {
            return new Date().toLocaleString();
        } catch (e) {
            return 'Just now';
        }
    }
    formatDate(iso) {
        if (!iso) return '—';
        try {
            return new Date(iso).toLocaleString();
        } catch (e) {
            return iso;
        }
    }
    err(e) {
        return (e && e.body && e.body.message) || (e && e.message) || 'Unknown error';
    }
    toast(title, message, variant) {
        this.dispatchEvent(new ShowToastEvent({ title, message, variant }));
    }
}
