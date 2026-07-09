import { LightningElement, track, api } from 'lwc';
import { ShowToastEvent } from 'lightning/platformShowToastEvent';
import getAutomationStatus from '@salesforce/apex/HealthMonitoringAdmin.getAutomationStatus';
import getConfigForUI from '@salesforce/apex/HealthMonitoringAdmin.getConfigForUI';
import enableAutomatedMonitoring from '@salesforce/apex/HealthMonitoringAdmin.enableAutomatedMonitoring';
import disableAutomatedMonitoring from '@salesforce/apex/HealthMonitoringAdmin.disableAutomatedMonitoring';

const CADENCE_OPTIONS = [
    { label: 'Hourly', value: 'Hourly' },
    { label: 'Every 6 hours', value: 'Every6Hours' },
    { label: 'Every 12 hours', value: 'Every12Hours' },
    { label: 'Daily (6 AM)', value: 'Daily' },
    { label: 'Weekly (Mon 6 AM)', value: 'Weekly' }
];
const LABELS = {
    Hourly: 'hourly', Every6Hours: 'every 6 hours', Every12Hours: 'every 12 hours',
    Daily: 'daily', Weekly: 'weekly'
};

/**
 * Reusable scheduler — the frequency picker + enable/disable for the ONE org-level
 * scheduled job. Embedded in both My Org and Portfolio: they share the same job, so
 * changing the frequency in either place is consistent everywhere (no second scheduler).
 */
export default class HealthScheduler extends LightningElement {
    @track automation = { active: false, cadence: 'Daily', nextFireTime: null };
    @track loading = false;
    @track selectedCadence = 'Daily';
    monitoringBlocked = false;
    cadenceOptions = CADENCE_OPTIONS;

    connectedCallback() {
        this.load();
    }

    @api
    async refresh() {
        await this.load();
    }

    async load() {
        this.loading = true;
        try {
            const [status, cfg] = await Promise.all([getAutomationStatus(), getConfigForUI()]);
            this.automation = status || { active: false, cadence: 'Daily', nextFireTime: null };
            this.selectedCadence = this.automation.cadence || 'Daily';
            this.monitoringBlocked = !!(cfg && cfg.Monitoring_Enabled__c === false);
        } catch (e) {
            this.toast('Couldn’t load the schedule', this.err(e), 'error');
        } finally {
            this.loading = false;
        }
    }

    handleCadence(e) {
        this.selectedCadence = e.detail.value;
    }

    async handleEnable() {
        this.loading = true;
        try {
            this.automation = await enableAutomatedMonitoring({ cadence: this.selectedCadence });
            const freq = LABELS[this.selectedCadence] || 'on schedule';
            const base = `Scanning ${freq} — next run ${this.formatDate(this.automation.nextFireTime)}.`;
            this.toast(
                this.automation.active ? 'Automated monitoring is ON' : 'Scheduled',
                this.monitoringBlocked
                    ? `${base} Note: the master switch reads "Monitoring Blocked", so runs will skip until you allow monitoring in Setup.`
                    : `${base} No further action needed.`,
                this.monitoringBlocked ? 'warning' : 'success'
            );
        } catch (e) {
            this.toast('Couldn’t update the schedule', this.err(e), 'error');
        } finally {
            this.loading = false;
        }
    }

    async handleDisable() {
        this.loading = true;
        try {
            await disableAutomatedMonitoring();
            this.automation = await getAutomationStatus();
            this.selectedCadence = this.automation.cadence || 'Daily';
            this.toast('Automated monitoring is OFF', 'The scheduled job was removed. Manual scans still work.', 'success');
        } catch (e) {
            this.toast('Couldn’t disable automation', this.err(e), 'error');
        } finally {
            this.loading = false;
        }
    }

    get active() {
        return !!(this.automation && this.automation.active);
    }
    get badgeClass() {
        return 'slds-badge ' + (this.active ? 'slds-theme_success' : 'slds-theme_warning');
    }
    get statusText() {
        if (this.active) {
            return `Running automatically — ${LABELS[this.automation.cadence] || 'on schedule'}, next scan ${this.formatDate(this.automation.nextFireTime)}`;
        }
        return 'Not scheduled — runs only when you click Run Scan Now';
    }
    get primaryLabel() {
        return this.active ? 'Update frequency' : 'Enable Automated Monitoring';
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
