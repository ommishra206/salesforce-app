import { LightningElement, track, api } from 'lwc';
import { ShowToastEvent } from 'lightning/platformShowToastEvent';
import getPendingApprovals from '@salesforce/apex/HealthApprovalService.getPendingApprovals';
import decide from '@salesforce/apex/HealthApprovalService.decide';

/**
 * The real Tier-2 guardrail, in Salesforce — not a Slack button. A reversible-but-
 * consequential finding sits here until a named human approves or rejects it; the
 * decision and who made it are recorded on the record itself.
 */
export default class HealthApprovals extends LightningElement {
    @track approvals = [];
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
            const rows = await getPendingApprovals();
            this.approvals = rows.map((a) => ({
                ...a,
                sevBadgeClass: 'slds-badge ' + (a.Severity__c === 'critical' ? 'slds-theme_error' : a.Severity__c === 'warning' ? 'slds-theme_warning' : 'slds-theme_alt-inverse')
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
            this.approvals = this.approvals.filter((a) => a.Id !== id);
            this.toast(status === 'Approved' ? 'Approved' : 'Rejected', 'Decision recorded with your name and timestamp.', 'success');
        } catch (e) {
            this.toast('Couldn’t save the decision', this.err(e), 'error');
        } finally {
            this.loading = false;
        }
    }

    get hasApprovals() {
        return this.approvals.length > 0;
    }
    get count() {
        return this.approvals.length;
    }

    err(e) {
        return (e && e.body && e.body.message) || (e && e.message) || 'Unknown error';
    }
    toast(title, message, variant) {
        this.dispatchEvent(new ShowToastEvent({ title, message, variant }));
    }
}
