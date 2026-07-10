import { LightningElement, track, api } from 'lwc';
import { ShowToastEvent } from 'lightning/platformShowToastEvent';
import getPendingApprovals from '@salesforce/apex/HealthApprovalService.getPendingApprovals';
import getRecentDecisions from '@salesforce/apex/HealthApprovalService.getRecentDecisions';
import decide from '@salesforce/apex/HealthApprovalService.decide';

function sevBadgeClass(severity) {
    // Muted grey for the neutral case, not a bold dark theme — a strong color should
    // mean something (critical/warning), not just "not critical."
    if (severity === 'critical') return 'slds-badge slds-theme_error';
    if (severity === 'warning') return 'slds-badge slds-theme_warning';
    return 'slds-badge slds-badge_lightest';
}

/**
 * The real Tier-2 guardrail, in Salesforce — not a Slack button. A reversible-but-
 * consequential finding sits here until a named human approves or rejects it; the
 * decision and who made it are recorded on the record itself, and the decision
 * shows up in Recent Decisions right after — that's the missing "what happens next"
 * half of the journey a Slack button could never show you.
 */
export default class HealthApprovals extends LightningElement {
    @track approvals = [];
    @track decisions = [];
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
            const [pending, recent] = await Promise.all([getPendingApprovals(), getRecentDecisions()]);
            this.approvals = pending.map((a) => ({ ...a, sevBadgeClass: sevBadgeClass(a.Severity__c) }));
            this.decisions = recent.map((a) => ({
                ...a,
                statusBadgeClass: 'slds-badge ' + (a.Status__c === 'Approved' ? 'slds-theme_success' : 'slds-theme_error'),
                decidedWhen: this.formatDate(a.Decided_Date__c)
            }));
        } catch (e) {
            this.toast('Couldn’t load approvals', this.err(e), 'error');
        } finally {
            this.loading = false;
        }
    }

    async handleDecide(event) {
        const { id, status } = event.currentTarget.dataset;
        this.loading = true;
        try {
            await decide({ approvalId: id, status });
            this.toast(
                status === 'Approved' ? 'Approved' : 'Rejected',
                'Decision recorded with your name and timestamp — see it below in Recent Decisions.',
                'success'
            );
            await this.load(); // refresh BOTH lists — this is what makes the "next step" visible
        } catch (e) {
            this.toast('Couldn’t save the decision', this.err(e), 'error');
        } finally {
            this.loading = false;
        }
    }

    get hasApprovals() {
        return this.approvals.length > 0;
    }
    get hasDecisions() {
        return this.decisions.length > 0;
    }
    get count() {
        return this.approvals.length;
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
