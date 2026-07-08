# Trust & Safety — Headless Customer Health Agent

## Why Headless Changes the Trust Calculus

A traditional dashboard is **pull-based**: an admin consciously logs in, sees a finding, and decides what to do. The human is always in the loop because the loop requires them.

A headless agent is **push-based and potentially autonomous**: it acts without being asked. This fundamentally changes the trust relationship. When the agent is wrong or oversteps, the admin didn't invite the mistake — it arrived uninvited in their environment or inbox. This raises the cost of a false action from "annoying" to "potentially catastrophic."

Three properties must be true before any action is acceptable:
1. **Observability**: the admin can see exactly what the agent did, when, and why.
2. **Reversibility**: the agent's actions can be undone without data loss.
3. **Proportionality**: the autonomy granted matches the blast radius of the action.

The tiered model below is designed to satisfy all three at every level.

---

## Graduated Autonomy Model

### Tier 1 — Auto-execute (zero blast radius)
**What it covers:** Flagging, tagging, and annotating findings. Reporting. Updating the agent's own internal state.

**Why it's safe:** These actions have no effect on the Salesforce org itself. Flagging a dormant admin account as "flagged for review" creates a record in the agent's store — it does not change anything in Salesforce. The admin sees the flag in their next digest and decides what to do with it.

**Guardrails:** Every auto-execution is logged to the audit trail with a timestamp and the evidence that drove the decision. The admin can query `GET /audit-log?status=executed&tier=1` at any time.

**Examples:** Auto-flagging a stale permission set, tagging a flow as "candidate for deletion," emitting a Slack info message.

---

### Tier 2 — Propose + human approval (reversible, has blast radius)
**What it covers:** Actions that modify the Salesforce org but can be undone — e.g., disabling a permission set, deactivating a user, removing a stale integration credential.

**Why it requires approval:** Even though these actions are reversible, they affect real users or integrations. Disabling a permission set that "looks stale" could break a batch job running on a non-obvious schedule. The agent's confidence is high but not 100%. A human who knows the business context must confirm.

**The proposal format:** The agent sends a Slack message (or CLI prompt in this prototype) with:
- The finding and supporting evidence
- The exact action it intends to take
- A clear statement that it is reversible
- An Approve / Reject response

**Execution only on explicit approval.** Timeout = no action. Ambiguous response = no action. The agent never interprets silence as consent.

**Guardrails:**
- Proposal, approval/rejection, and execution are all logged with actor identity.
- Rejected proposals cannot be automatically re-proposed for the same finding within 30 days.
- The action payload is shown verbatim before approval — no hidden side effects.

**Examples:** Disabling TempDevAccess_2021 permission set, deactivating a dormant admin account, removing a stale OAuth token.

---

### Tier 3 — Never automate (irreversible or high blast radius)
**What it covers:** Deleting records, changing org-wide security settings, modifying sharing model architecture, deploying metadata, removing Apex classes.

**Why it's excluded:** These actions are either irreversible (deleted records cannot be recovered from the Recycle Bin after 15 days), org-wide in effect (one sharing rule change touches every record of that object type), or require deep business context the agent cannot possess (a "deprecated" Apex class may still be called from an external integration the agent has no visibility into).

**What the agent does instead:** It surfaces the finding with full evidence and a specific recommended action. A human with appropriate context and authorization performs the change. The agent records the recommendation in the audit log.

**Examples:** Deleting custom objects, modifying OWD (org-wide defaults), removing Apex classes, changing profiles.

---

## Additional Safety Controls

### Confidence thresholds
Every finding has a confidence score (0–1). Tier 2 proposals are only generated for findings with confidence ≥ 0.80. Below that threshold, findings are surfaced as recommendations only, regardless of tier assignment.

### Blast radius limits
Even within Tier 2, the agent enforces a limit: no more than **3 Tier 2 actions per org per day** without an admin explicitly raising the limit. This prevents a misconfigured detector from triggering a cascade of changes.

### Audit log immutability
The audit log is an append-only JSONL file. Entries are never deleted or modified. Every proposed, approved, rejected, and executed action has a permanent record. In production, this would be a write-once store (S3 with object lock, or an append-only Postgres table) and queryable via the `/audit-log` API.

### Dismissal as a feedback loop
Admins can dismiss findings via `POST /findings/:orgId/:id/dismiss?reason=`. Dismissal reasons are tracked and used to compute the false-positive rate (`GET /metrics`). A detector with a rising false-positive rate triggers an internal review before it is allowed to drive Tier 2 proposals.

### No credential storage
The agent never stores Salesforce credentials. In production, it would use OAuth 2.0 with a Connected App and access tokens refreshed per-scan. The mock layer eliminates this surface entirely for the prototype.

---

## What "Trust" Means for Different Customer Segments

| Segment | Trust model |
|---|---|
| **SMB** | Higher autonomy tolerance — fewer admins, less change review process. Tier 2 approval via Slack DM to the single admin. |
| **Enterprise** | Strict approval chains. Tier 2 proposals may require approval from two admins. Audit log exported to SIEM (Splunk, Datadog). |
| **ISV** (partner orgs) | Maximum conservatism. Tier 2 disabled by default. All proposals logged and reviewed in weekly digest. |

The segment-level autonomy config is stored per org and defaults to the most conservative setting. Admins can explicitly unlock higher tiers after reviewing the trust model.
