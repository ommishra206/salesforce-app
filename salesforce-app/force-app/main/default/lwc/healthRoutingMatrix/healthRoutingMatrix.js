import { LightningElement, track } from 'lwc';
import { ShowToastEvent } from 'lightning/platformShowToastEvent';
import getMatrix from '@salesforce/apex/HealthRoutingService.getMatrix';
import saveRule from '@salesforce/apex/HealthRoutingService.saveRule';
import applyPreset from '@salesforce/apex/HealthRoutingService.applyPreset';

const CATEGORIES = [
    { key: 'security', label: 'Security' },
    { key: 'performance', label: 'Performance' },
    { key: 'technical_debt', label: 'Technical Debt' },
    { key: 'unused_resources', label: 'Unused Resources' }
];
const SEVERITIES = ['info', 'warning', 'critical'];
const CHANNELS = [
    { key: 'slack', label: 'S' },
    { key: 'email', label: 'E' },
    { key: 'notification', label: 'N' }
];
const PRESETS = [
    { label: 'Sensible defaults', value: 'sensible' },
    { label: 'Security-first (bank)', value: 'security-first' },
    { label: 'Minimal (criticals only)', value: 'minimal' }
];

/**
 * The routing matrix — category x severity -> which channels a finding reaches.
 * Backed by Health_Routing_Rule__c, a List Custom Setting: unlike the org's other
 * config (Custom Metadata Type), this needs live click-to-save writes, which only
 * a Custom Setting/Custom Object supports at runtime.
 */
export default class HealthRoutingMatrix extends LightningElement {
    @track rows = [];
    @track loading = false;
    presetOptions = PRESETS;
    selectedPreset = 'sensible';

    connectedCallback() {
        this.load();
    }

    async load() {
        this.loading = true;
        try {
            const cells = await getMatrix();
            this.rows = this.buildRows(cells);
        } catch (e) {
            this.toast('Couldn’t load the routing matrix', this.err(e), 'error');
        } finally {
            this.loading = false;
        }
    }

    buildRows(cells) {
        const byKey = {};
        cells.forEach((c) => { byKey[`${c.category}_${c.severity}`] = c; });
        return CATEGORIES.map((cat) => ({
            key: cat.key,
            label: cat.label,
            cells: SEVERITIES.map((sev) => {
                const c = byKey[`${cat.key}_${sev}`] || { slack: false, email: false, notification: false };
                return {
                    key: `${cat.key}_${sev}`,
                    category: cat.key,
                    severity: sev,
                    channels: CHANNELS.map((ch) => ({
                        key: ch.key,
                        label: ch.label,
                        on: !!c[ch.key],
                        cssClass: 'toggle ' + (c[ch.key] ? 'toggle-on' : 'toggle-off')
                    }))
                };
            })
        }));
    }

    async handleToggle(event) {
        const { category, severity, channel } = event.currentTarget.dataset;
        // flip locally first (optimistic), then persist the full triple for that cell
        const row = this.rows.find((r) => r.key === category);
        const cell = row.cells.find((c) => c.severity === severity);
        const next = { slack: false, email: false, notification: false };
        cell.channels.forEach((ch) => { next[ch.key] = ch.key === channel ? !ch.on : ch.on; });
        cell.channels = cell.channels.map((ch) => ({
            ...ch,
            on: next[ch.key],
            cssClass: 'toggle ' + (next[ch.key] ? 'toggle-on' : 'toggle-off')
        }));
        this.rows = [...this.rows];

        try {
            await saveRule({ category, severity, slack: next.slack, email: next.email, notification: next.notification });
        } catch (e) {
            this.toast('Couldn’t save', this.err(e), 'error');
            this.load(); // revert to server truth
        }
    }

    handlePresetChange(event) {
        this.selectedPreset = event.detail.value;
    }

    async handleApplyPreset() {
        this.loading = true;
        try {
            const cells = await applyPreset({ presetName: this.selectedPreset });
            this.rows = this.buildRows(cells);
            this.toast('Preset applied', this.presetOptions.find((p) => p.value === this.selectedPreset).label, 'success');
        } catch (e) {
            this.toast('Couldn’t apply preset', this.err(e), 'error');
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
