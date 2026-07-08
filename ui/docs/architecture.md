# Architecture Notes

## System Shape

```text
Salesforce orgs
  Metadata API, Tooling API, Setup Audit Trail, Event Monitoring, debug flags
        |
        v
Signal collector
  Normalizes snapshots, deltas, and event streams by tenant and org
        |
        v
Health policy engine
  Applies segment-specific thresholds, weights, and customer overrides
        |
        v
Finding prioritizer
  Severity + confidence + blast radius + business moment + suppression rules
        |
        v
Delivery bus
  Slack, email, webhook, API, ITSM, SIEM
        |
        v
Action runner
  Low-risk auto-fix, ticket creation, approval workflow, rollback ledger
```

## Detection Domains

| Domain | Example Signals | Example Findings |
| --- | --- | --- |
| Security | MFA coverage, inactive admins, OAuth scopes, event monitoring | MFA drift, dormant privileged access, broad connected-app scopes |
| Performance | Apex p95, Flow failure rate, API error rate | Automation latency, Flow failure spikes, integration drift |
| Configuration | Debug logs, metadata backup age, ownerless automation | Logs left on, stale backups, broken ownership |
| Technical debt | Unused fields, profiles, permission sets | Migration risk, AI-readiness debt, audit complexity |
| Adoption | License inactivity, feature usage, team cohorts | Renewal risk, training gaps, underused spend |

## Trust And Safety

The agent should act autonomously only when all of these are true:

- The action is reversible.
- The blast radius is small and known.
- The confidence score clears the segment threshold.
- The action is allowed by customer policy.
- A dry run finds no active exception, support case, or freeze tag.
- The rollback note can be executed quickly.

Approval is required for:

- Permission or profile changes.
- Security-control changes.
- Data retention or backup actions.
- Integration throttling or disabling.
- Any action with uncertain blast radius.

## Scaling Model

For 1 org, the system can run as a scheduled scan plus event webhook. For 50,000 orgs, it needs these separations:

- Tenant-isolated collectors that emit normalized signal events.
- Queue-backed evaluation workers with per-tenant rate limits.
- Policy configs stored separately from detection code.
- Finding fingerprints for dedupe, suppression, and trend detection.
- Stateless notification renderers for Slack/email/webhook/API payloads.
- Idempotent action runners with signed action intents and audit ledger writes.
- Observability on collector lag, false positives, action failures, and delivery failure.

## MVP Scope

Build first:

- Read-only Salesforce connector for metadata and audit signals.
- Rules engine for 10-15 high-confidence findings.
- Slack, email, webhook outputs.
- Action ledger.
- Auto-fix for one reversible action, such as expired debug logs.
- Approval workflow for security-sensitive changes.

Defer:

- Broad auto-remediation.
- Full dashboard analytics.
- Benchmark recommendations requiring large cross-customer data.
- ML-driven predictions until there is enough labeled feedback.

