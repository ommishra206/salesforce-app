import { LightningElement, track } from 'lwc';
import { ShowToastEvent } from 'lightning/platformShowToastEvent';
import scanAll from '@salesforce/apex/HealthScanService.scanAll';
import sendAlerts from '@salesforce/apex/HealthAlertDispatcher.sendAlerts';

// Worst-first triage order for the Customer Success view.
const STATUS_ORDER = { CRITICAL: 0, AT_RISK: 1, NEEDS_ATTENTION: 2, HEALTHY: 3 };

function gradeBadge(g) {
    const theme = g === 'A' || g === 'B' ? 'slds-theme_success' : g === 'C' || g === 'D' ? 'slds-theme_warning' : 'slds-theme_error';
    return 'slds-badge ' + theme;
}
function statusBadge(s) {
    const theme = s === 'HEALTHY' ? 'slds-theme_success' : s === 'CRITICAL' ? 'slds-theme_error' : 'slds-theme_warning';
    return 'slds-badge ' + theme;
}
function sevBadge(sev) {
    return 'slds-badge ' + (sev === 'critical' ? 'slds-theme_error' : sev === 'warning' ? 'slds-theme_warning' : 'slds-badge_lightest');
}

/**
 * Portfolio — the vendor's INTERNAL Customer Success view. Cross-customer triage:
 * every monitored org at a glance, worst-first, with drill-in and a manual push
 * (e.g. ahead of a renewal call). A customer never sees this tab. Same SLDS visual
 * language as My Org — no bespoke CSS, no cosmetic-only toggles.
 */
export default class HealthAdmin extends LightningElement {
    @track rows = [];
    @track selected;
    @track selectedId = 'RedAlert';
    @track loading = false;

    connectedCallback() {
        this.load();
    }

    async load() {
        this.loading = true;
        try {
            const reports = await scanAll();
            this.rows = reports
                .map((r) => ({
                    ...r,
                    gradeBadgeClass: gradeBadge(r.grade),
                    statusBadgeClass: statusBadge(r.status),
                    rowClass: r.persona === this.selectedId ? 'slds-theme_shade' : ''
                }))
                .sort((a, b) => (STATUS_ORDER[a.status] - STATUS_ORDER[b.status]) || (a.score - b.score));
            this.pick(this.selectedId);
            return true;
        } catch (e) {
            this.toast('Scan failed', this.err(e), 'error');
            return false;
        } finally {
            this.loading = false;
        }
    }

    pick(persona) {
        const r = this.rows.find((x) => x.persona === persona);
        if (!r) return;
        this.selectedId = persona;
        this.selected = {
            ...r,
            findings: (r.findings || []).map((f, i) => ({
                key: i,
                ...f,
                sevBadgeClass: sevBadge(f.severity),
                confPct: Math.round((f.confidence || 0) * 100) + '%'
            }))
        };
        this.rows = this.rows.map((x) => ({ ...x, rowClass: x.persona === persona ? 'slds-theme_shade' : '' }));
    }

    handleSelect(e) {
        this.pick(e.currentTarget.dataset.persona);
    }

    async handleRescan() {
        const ok = await this.load();
        if (ok) this.toast('Scans refreshed', 'Health recomputed for all monitored orgs.', 'success');
    }

    async handlePush() {
        this.loading = true;
        try {
            const res = await sendAlerts({ persona: this.selectedId, emailTo: null });
            this.toast('Findings pushed', res.message, 'success');
        } catch (e) {
            this.toast('Push failed', this.err(e), 'error');
        } finally {
            this.loading = false;
        }
    }

    get hasSelectedFindings() {
        return this.selected && this.selected.findings && this.selected.findings.length > 0;
    }

    err(e) {
        return (e && e.body && e.body.message) || (e && e.message) || 'Unknown error';
    }
    toast(t, m, v) {
        this.dispatchEvent(new ShowToastEvent({ title: t, message: m, variant: v }));
    }
}
