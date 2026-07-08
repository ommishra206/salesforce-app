import { LightningElement, track } from 'lwc';
import { ShowToastEvent } from 'lightning/platformShowToastEvent';
import getConfigForUI from '@salesforce/apex/HealthMonitoringAdmin.getConfigForUI';
import getAutomationStatus from '@salesforce/apex/HealthMonitoringAdmin.getAutomationStatus';
import enableAutomatedMonitoring from '@salesforce/apex/HealthMonitoringAdmin.enableAutomatedMonitoring';
import disableAutomatedMonitoring from '@salesforce/apex/HealthMonitoringAdmin.disableAutomatedMonitoring';
import scanMyOrg from '@salesforce/apex/HealthMonitoringAdmin.scanMyOrg';

const CHANNEL_META = [
    { id: 'slack', field: 'Slack_Enabled__c', label: 'Slack', icon: 'utility:chat' },
    { id: 'email', field: 'Email_Enabled__c', label: 'Email', icon: 'utility:email' },
    { id: 'notif', field: 'Notification_Enabled__c', label: 'Notification', icon: 'utility:notification' },
    { id: 'webhook', field: 'Webhook_Enabled__c', label: 'Other apps (webhook)', icon: 'utility:apps' }
];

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
    @track dispatchSummary;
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
            const result = await scanMyOrg();
            this.report = result.report;
            this.dispatchSummary = result.dispatch;
            this.toast(
                'Scan complete — pushed live',
                `${this.report.orgName}: ${this.report.score}/100 (${this.report.grade}). ${result.dispatch.message}`,
                'success'
            );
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
    // Raw SLDS badge markup (`slds-badge slds-theme_*`) rather than <lightning-badge> —
    // the base component has no color/variant prop, so hand-rolled SLDS is the
    // reliable way to get an actually-themed badge.
    get monitoringActive() {
        return !!(this.config && this.config.Monitoring_Enabled__c);
    }
    // Muted grey ("slds-badge_lightest") for the neutral/off case — a bold theme
    // color should mean something specific, not just "not the other thing."
    get monitoringBadgeClass() {
        return 'slds-badge ' + (this.monitoringActive ? 'slds-theme_success' : 'slds-badge_lightest');
    }
    get monitoringLabel() {
        return this.monitoringActive ? 'Config: Monitoring Allowed' : 'Config: Monitoring Blocked';
    }
    get automationActive() {
        return this.automation && this.automation.active;
    }
    get automationBadgeClass() {
        return 'slds-badge ' + (this.automationActive ? 'slds-theme_success' : 'slds-theme_warning');
    }
    get automationLabel() {
        if (!this.automation) return 'Checking…';
        return this.automationActive
            ? `Running automatically — next scan ${this.formatDate(this.automation.nextFireTime)}`
            : 'Not scheduled — only runs when you click Run Scan Now';
    }
    get channels() {
        if (!this.config) return [];
        return CHANNEL_META.map((c) => ({
            ...c,
            on: !!this.config[c.field],
            badgeClass: 'slds-badge ' + (this.config[c.field] ? 'slds-theme_success' : 'slds-badge_lightest')
        }));
    }
    get gradeBadgeClass() {
        const g = this.report && this.report.grade;
        const theme = g === 'A' || g === 'B' ? 'slds-theme_success' : g === 'C' || g === 'D' ? 'slds-theme_warning' : 'slds-theme_error';
        return 'slds-badge slds-badge_lightest slds-text-heading_medium ' + theme;
    }
    get hasFindings() {
        return this.report && this.report.findings && this.report.findings.length > 0;
    }
    get decoratedFindings() {
        if (!this.report) return [];
        return this.report.findings.map((f, i) => ({
            key: i,
            ...f,
            sevBadgeClass: 'slds-badge ' + (f.severity === 'critical' ? 'slds-theme_error' : f.severity === 'warning' ? 'slds-theme_warning' : 'slds-badge_lightest')
        }));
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
