import { LightningElement, track } from 'lwc';
import { ShowToastEvent } from 'lightning/platformShowToastEvent';
import scanAll from '@salesforce/apex/HealthScanService.scanAll';
import sendAlerts from '@salesforce/apex/HealthAlertDispatcher.sendAlerts';

const PERSONAS = [
    { label: 'GreenField Industries (healthy)', value: 'GreenField' },
    { label: 'RedAlert Corp (high risk)', value: 'RedAlert' },
    { label: 'BigCo Enterprises (bloated)', value: 'BigCo' }
];

export default class HealthAdmin extends LightningElement {
    personaOptions = PERSONAS;
    @track selected = 'RedAlert';
    @track report;
    @track loading = false;
    @track reports = [];

    // channel toggles (visual config; delivery is server-side via Apex)
    @track channels = [
        { id: 'notif', label: 'Custom Notification (bell + mobile)', on: true, tag: 'Native' },
        { id: 'email', label: 'Email', on: true, tag: 'Native' },
        { id: 'slack', label: 'Slack (Named Credential)', on: true, tag: 'Named Credential' }
    ];

    connectedCallback() {
        this.loadAll();
    }

    async loadAll() {
        this.loading = true;
        try {
            this.reports = await scanAll();
            this.pick(this.selected);
            return true;
        } catch (e) {
            this.toast('Scan failed', this.err(e), 'error');
            return false;
        } finally {
            this.loading = false;
        }
    }

    handlePersona(e) {
        this.selected = e.detail.value;
        this.pick(this.selected);
    }

    pick(persona) {
        this.report = (this.reports || []).find((r) => r.persona === persona);
    }

    async handleRescan() {
        const ok = await this.loadAll();
        if (ok) {
            this.toast('Scan complete', 'Health recomputed for all monitored orgs.', 'success');
        }
    }

    async handleSend() {
        this.loading = true;
        try {
            const res = await sendAlerts({ persona: this.selected, emailTo: null });
            this.toast('Findings pushed', res.message, 'success');
        } catch (e) {
            this.toast('Send failed', this.err(e), 'error');
        } finally {
            this.loading = false;
        }
    }

    toggleChannel(e) {
        const id = e.currentTarget.dataset.id;
        this.channels = this.channels.map((c) => (c.id === id ? { ...c, on: !c.on } : c));
    }

    get decoratedChannels() {
        return this.channels.map((c) => ({
            ...c,
            cssClass: 'chan-toggle ' + (c.on ? 'is-on' : 'is-off'),
            iconName: c.on ? 'utility:check' : 'utility:close'
        }));
    }

    // ---- view helpers ----
    get gradeClass() {
        const g = this.report && this.report.grade;
        if (g === 'A' || g === 'B') return 'grade grade-good';
        if (g === 'C' || g === 'D') return 'grade grade-warn';
        return 'grade grade-bad';
    }
    get statusClass() {
        const s = this.report && this.report.status;
        return 'status ' + (s === 'HEALTHY' ? 'ok' : s === 'CRITICAL' ? 'bad' : 'warn');
    }
    get hasFindings() {
        return this.report && this.report.findings && this.report.findings.length > 0;
    }
    get decoratedFindings() {
        if (!this.report) return [];
        return this.report.findings.map((f, i) => ({
            key: i,
            ...f,
            sevClass: 'sev sev-' + f.severity,
            confPct: Math.round((f.confidence || 0) * 100) + '%'
        }));
    }

    err(e) {
        return (e && e.body && e.body.message) || (e && e.message) || 'Unknown error';
    }
    toast(title, message, variant) {
        this.dispatchEvent(new ShowToastEvent({ title, message, variant }));
    }
}
