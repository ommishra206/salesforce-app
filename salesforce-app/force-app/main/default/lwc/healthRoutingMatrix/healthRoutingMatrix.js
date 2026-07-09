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
const PRESETS = [
    { label: 'Sensible defaults', value: 'sensible' },
    { label: 'Security-first (bank)', value: 'security-first' },
    { label: 'Minimal (criticals only)', value: 'minimal' }
];

/**
 * The routing matrix — category x severity -> which channels a finding reaches.
 * Laid out as a real permissions-matrix (rows grouped by category, columns
 * clearly labeled by channel, one labeled toggle per cell) so "what's enabled for
 * Security" is answerable by scanning three rows, not decoding icon states.
 * Backed by Health_Routing_Rule__c, a List Custom Setting: unlike the org's other
 * config (Custom Metadata Type), this needs live click-to-save writes, which only
 * a Custom Setting/Custom Object supports at runtime.
 */
export default class HealthRoutingMatrix extends LightningElement {
    @track groups = [];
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
            this.groups = this.buildGroups(cells);
        } catch (e) {
            this.toast('Couldn’t load the routing matrix', this.err(e), 'error');
        } finally {
            this.loading = false;
        }
    }

    buildGroups(cells) {
        const byKey = {};
        cells.forEach((c) => { byKey[`${c.category}_${c.severity}`] = c; });
        return CATEGORIES.map((cat) => ({
            key: cat.key,
            label: cat.label,
            enabledSummary: this.summaryFor(cat.key, byKey),
            rows: SEVERITIES.map((sev) => {
                const c = byKey[`${cat.key}_${sev}`] || { slack: false, email: false, notification: false };
                const sevLabel = sev.charAt(0).toUpperCase() + sev.slice(1);
                return {
                    key: `${cat.key}_${sev}`,
                    category: cat.key,
                    severity: sev,
                    severityLabel: sevLabel,
                    // Distinct accessible names per toggle (visually hidden) — otherwise a
                    // screen reader announces three toggles all named e.g. "Critical".
                    slackLabel: `Slack — ${cat.label} ${sevLabel}`,
                    emailLabel: `Email — ${cat.label} ${sevLabel}`,
                    notificationLabel: `Notification — ${cat.label} ${sevLabel}`,
                    slack: !!c.slack,
                    email: !!c.email,
                    notification: !!c.notification
                };
            })
        }));
    }

    /** "2 of 9 routed" — lets you check a category's overall exposure without
     *  reading every cell, per the "how do I check what's enabled" ask. */
    summaryFor(categoryKey, byKey) {
        let on = 0;
        let total = 0;
        SEVERITIES.forEach((sev) => {
            const c = byKey[`${categoryKey}_${sev}`];
            total += 3;
            if (c) on += (c.slack ? 1 : 0) + (c.email ? 1 : 0) + (c.notification ? 1 : 0);
        });
        return `${on} of ${total} routed`;
    }

    async handleToggle(event) {
        const { category, severity, channel } = event.currentTarget.dataset;
        const checked = event.target.checked;
        const group = this.groups.find((g) => g.key === category);
        const row = group.rows.find((r) => r.severity === severity);
        row[channel] = checked;
        group.enabledSummary = this.summaryFor(category, this.matrixMap());
        this.groups = [...this.groups];

        try {
            await saveRule({ category, severity, slack: row.slack, email: row.email, notification: row.notification });
        } catch (e) {
            this.toast('Couldn’t save', this.err(e), 'error');
            this.load(); // revert to server truth
        }
    }

    /** Rebuild a byKey map from current in-memory state, for recomputing summaries
     *  without a round-trip after a local toggle. */
    matrixMap() {
        const map = {};
        this.groups.forEach((g) => g.rows.forEach((r) => { map[r.key] = r; }));
        return map;
    }

    handlePresetChange(event) {
        this.selectedPreset = event.detail.value;
    }

    async handleApplyPreset() {
        this.loading = true;
        try {
            const cells = await applyPreset({ presetName: this.selectedPreset });
            this.groups = this.buildGroups(cells);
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
