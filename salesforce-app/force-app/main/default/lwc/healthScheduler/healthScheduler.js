import { LightningElement, track, api } from 'lwc';
import { ShowToastEvent } from 'lightning/platformShowToastEvent';
import getAutomationStatus from '@salesforce/apex/HealthMonitoringAdmin.getAutomationStatus';

const LABELS = {
    Hourly: 'hourly', Every6Hours: 'every 6 hours', Every12Hours: 'every 12 hours',
    Daily: 'daily', Weekly: 'weekly', Monthly: 'monthly'
};

/**
 * Read-only automation status for the ONE org-level scheduled job.
 *
 * Scan mode and frequency are POLICY — configured on the Customer Health Setup page,
 * which writes Health_Monitor_Config__mdt and reconciles this job. This console surface
 * only reflects the resulting operational state (is it running? what cadence? next run?);
 * it deliberately does NOT edit that policy, so Setup stays the single source of truth.
 */
export default class HealthScheduler extends LightningElement {
    @track automation = { active: false, cadence: 'Daily', nextFireTime: null };
    @track loading = false;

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
            this.automation = (await getAutomationStatus()) || { active: false, cadence: 'Daily', nextFireTime: null };
        } catch (e) {
            this.toast('Couldn’t load the schedule status', this.err(e), 'error');
        } finally {
            this.loading = false;
        }
    }

    get active() {
        return !!(this.automation && this.automation.active);
    }
    // Neutral grey when off (not an alarm state) — bold theme colors reserved for meaning.
    get badgeClass() {
        return 'slds-badge ' + (this.active ? 'slds-theme_success' : 'slds-badge_lightest');
    }
    get badgeLabel() {
        return this.active ? 'Scheduled' : 'Not scheduled';
    }
    get statusText() {
        if (this.active) {
            return `Running automatically — ${LABELS[this.automation.cadence] || 'on schedule'}, next scan ${this.formatDate(this.automation.nextFireTime)}.`;
        }
        return 'No automated schedule is running — the agent runs only when you click Run Scan Now.';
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
