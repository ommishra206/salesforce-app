import { LightningElement, track } from 'lwc';
import { ShowToastEvent } from 'lightning/platformShowToastEvent';
import getMetrics from '@salesforce/apex/HealthMetricsService.getMetrics';

/**
 * Metrics — the answer to "how do you measure a headless product's success with no
 * UI?" You can't count logins, so success = OUTCOMES (are orgs getting healthier,
 * are criticals getting actioned) + ADOPTION/TRUST (is automation left on, are
 * humans deciding). Every tile here is real telemetry the vendor already has. This
 * is an INTERNAL view — like Portfolio, never shipped to the customer admin.
 */
export default class HealthMetrics extends LightningElement {
    @track m;
    @track loading = false;

    connectedCallback() {
        this.load();
    }

    async load() {
        this.loading = true;
        try {
            this.m = await getMetrics();
        } catch (e) {
            this.dispatchEvent(new ShowToastEvent({
                title: 'Couldn’t load metrics',
                message: (e && e.body && e.body.message) || 'Unknown error',
                variant: 'error'
            }));
        } finally {
            this.loading = false;
        }
    }

    get avgScoreClass() {
        const s = this.m && this.m.avgScore;
        const theme = s >= 85 ? 'slds-text-color_success' : s >= 40 ? 'slds-text-color_default' : 'slds-text-color_error';
        return 'stat-num ' + theme;
    }
    get atRiskClass() {
        return 'stat-num ' + (this.m && this.m.orgsAtRisk > 0 ? 'slds-text-color_error' : 'slds-text-color_success');
    }
    get criticalsClass() {
        return 'stat-num ' + (this.m && this.m.openCriticals > 0 ? 'slds-text-color_error' : 'slds-text-color_success');
    }
    get mttaDisplay() {
        return this.m && this.m.avgHoursToDecide != null ? this.m.avgHoursToDecide + ' h' : '—';
    }
    get decisionRateDisplay() {
        return this.m ? this.m.decisionRatePct + '%' : '—';
    }
    get approvedRejectedDisplay() {
        return this.m ? `${this.m.approvalsApproved} / ${this.m.approvalsRejected}` : '—';
    }
    get automationDisplay() {
        return this.m ? (this.m.automationActive ? 'On' : 'Off') : '—';
    }
    get automationClass() {
        return 'stat-num ' + (this.m && this.m.automationActive ? 'slds-text-color_success' : 'slds-text-color_error');
    }
    get channelsDisplay() {
        if (!this.m) return '—';
        return `${this.m.builtInChannelsOn + this.m.channelsConnected}`;
    }
}
