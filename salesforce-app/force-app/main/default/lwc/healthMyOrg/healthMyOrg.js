import { LightningElement, track } from 'lwc';
import { ShowToastEvent } from 'lightning/platformShowToastEvent';
import getConfigForUI from '@salesforce/apex/HealthMonitoringAdmin.getConfigForUI';
import getAutomationStatus from '@salesforce/apex/HealthMonitoringAdmin.getAutomationStatus';
import enableAutomatedMonitoring from '@salesforce/apex/HealthMonitoringAdmin.enableAutomatedMonitoring';
import disableAutomatedMonitoring from '@salesforce/apex/HealthMonitoringAdmin.disableAutomatedMonitoring';
import scanMyOrg from '@salesforce/apex/HealthMonitoringAdmin.scanMyOrg';

/**
 * "My Org" — the single-tenant admin console. This is what ships to a customer once
 * this package is installed in THEIR org: no dropdown, no other customers, just this
 * org's own configuration and health. Settings are edited natively via Setup >
 * Custom Metadata Types > Health Monitor Config (this view displays them read-only,
 * on purpose — it doesn't reinvent Salesforce's own settings UI).
 */
export default class HealthMyOrg extends LightningElement {
    @track config;
    @track automation;
    @track report;
    @track loading = false;

    connectedCallback() {
        this.loadAll();
    }

    async loadAll() {
        this.loading = true;
        try {
            const [cfg, auto] = await Promise.all([getConfigForUI(), getAutomationStatus()]);
            this.config = cfg;
            this.automation = auto;
        } catch (e) {
            this.toast('Couldn’t load configuration', this.err(e), 'error');
        } finally {
            this.loading = false;
        }
    }

    async handleScanNow() {
        this.loading = true;
        try {
            this.report = await scanMyOrg();
            this.toast('Scan complete', `${this.report.orgName}: ${this.report.score}/100 (${this.report.grade})`, 'success');
            this.refreshApprovals();
        } catch (e) {
            this.toast('Scan failed', this.err(e), 'error');
        } finally {
            this.loading = false;
        }
    }

    refreshApprovals() {
        const cmp = this.refs.approvalsCmp;
        if (cmp) cmp.refresh();
    }

    async handleEnable() {
        this.loading = true;
        try {
            this.automation = await enableAutomatedMonitoring();
            this.toast('Automated monitoring is ON', `Next run: ${this.formatDate(this.automation.nextFireTime)}. No further action needed.`, 'success');
        } catch (e) {
            this.toast('Couldn’t enable automation', this.err(e), 'error');
        } finally {
            this.loading = false;
        }
    }

    async handleDisable() {
        this.loading = true;
        try {
            await disableAutomatedMonitoring();
            this.automation = await getAutomationStatus();
            this.toast('Automated monitoring is OFF', 'The scheduled job was removed. Manual scans still work.', 'success');
        } catch (e) {
            this.toast('Couldn’t disable automation', this.err(e), 'error');
        } finally {
            this.loading = false;
        }
    }

    // ---- view helpers ----
    get monitoringLabel() {
        return this.config && this.config.Monitoring_Enabled__c ? 'Monitoring: ON' : 'Monitoring: OFF';
    }
    get automationActive() {
        return this.automation && this.automation.active;
    }
    get automationLabel() {
        if (!this.automation) return 'Checking…';
        return this.automation.active
            ? `Automated: ON — next run ${this.formatDate(this.automation.nextFireTime)}`
            : 'Automated: OFF — running on manual trigger only';
    }
    get automationBadgeClass() {
        return 'status ' + (this.automationActive ? 'ok' : 'warn');
    }
    get channelChips() {
        if (!this.config) return [];
        return [
            { id: 'slack', label: 'Slack', on: this.config.Slack_Enabled__c },
            { id: 'email', label: 'Email', on: this.config.Email_Enabled__c },
            { id: 'notif', label: 'Notification', on: this.config.Notification_Enabled__c }
        ].map((c) => ({ ...c, cssClass: 'chip ' + (c.on ? 'chip-on' : 'chip-off') }));
    }
    get gradeClass() {
        const g = this.report && this.report.grade;
        if (g === 'A' || g === 'B') return 'grade grade-good';
        if (g === 'C' || g === 'D') return 'grade grade-warn';
        return 'grade grade-bad';
    }
    get hasFindings() {
        return this.report && this.report.findings && this.report.findings.length > 0;
    }
    get decoratedFindings() {
        if (!this.report) return [];
        return this.report.findings.map((f, i) => ({ key: i, ...f, sevClass: 'sev sev-' + f.severity }));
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
