# 10-Minute Walkthrough

## 0:00-1:00 - Frame The Problem

Enterprise Salesforce orgs degrade quietly. Admins usually learn about risk after an outage, audit, migration, or AI initiative exposes hidden complexity. The product bet is that customer health should work like an agent, not a dashboard: always monitoring, pushing findings, and taking bounded action.

## 1:00-2:00 - Target Users And Health Definition

Primary users:

- Salesforce admins and platform owners who need fewer surprises.
- Security/compliance owners who need evidence-backed control drift alerts.
- CSMs and architects who need renewal, migration, and AI-readiness context.

Health is not one universal score. Regulated enterprises weight security and change readiness. Growth customers weight revenue workflow continuity. Healthcare customers weight compliance and integration reliability.

## 2:00-4:00 - Salesforce Workspace Demo

Open `index.html`.

1. Select Acme Global Bank.
2. Click `Run Health Scan`.
3. Narrate the workflow: Collect, Assess, Prioritize, Push, Act.
4. Point out that the Salesforce workspace is the control and audit surface. The core product value is the pushed Slack/email/webhook/action output.

Key message: the admin does not need to check a dashboard. The agent finds risk, explains why it matters, and moves the workflow to the owner.

## 4:00-5:30 - What The Agent Detects

Use the `Health Findings` table:

- MFA drift and connected-app OAuth sprawl show security posture degradation.
- Flow failures and Apex latency show operational performance risk.
- Debug logs, stale backups, unused metadata, and inactive admins show configuration and technical debt drift.
- AI readiness connects platform hygiene to an upcoming business initiative.

Explain prioritization: severity, confidence, blast radius, segment weight, and business moment.

## 5:30-7:00 - Channels And Trust

Switch the `Delivery Preview` tabs:

- Slack: urgent, owner-routed triage.
- Email: digest and stakeholder communication.
- Webhook: API/ITSM/SIEM integration.

Then move to the `Approval Queue`:

- Low-risk reversible fixes can execute automatically.
- Sensitive changes require approval.
- Every action includes evidence, dry-run context, blast radius, approvers, audit ledger, and rollback path.

This is how we handle trust when an agent acts autonomously.

## 7:00-8:00 - Why Headless Over Dashboard

Dashboards shift work to admins: remember to log in, interpret data, decide priority, and chase owners. A headless agent shifts the product from passive visibility to active workflow. A UI can exist for setup and audit, but value delivery should not depend on UI usage.

## 8:00-9:00 - Scaling From 1 Org To 50,000

The architecture separates data collection, policy evaluation, prioritization, delivery, and action execution.

- Per-org scans are event-driven and incremental.
- Segment policies are reusable config, not hardcoded logic.
- Findings dedupe by fingerprint and suppress noisy repeats.
- Delivery is asynchronous through a queue.
- Actions are idempotent and ledgered.
- Tenant isolation keeps customer data scoped by org and customer.

## 9:00-10:00 - Success Metrics And Roadmap

Success without a UI:

- Time to detect and time to owner acknowledgment.
- Critical findings found before incident/audit discovery.
- Low-risk auto-remediation success rate.
- False-positive rate and appeal rate by segment.
- Admin hours saved.
- Reduction in stale metadata and security drift.
- Renewal/CSM health lift for monitored accounts.

Roadmap:

- MVP: signal ingestion, policy engine, Slack/email/webhook delivery, action ledger.
- Next: customer-specific policies, approval integrations, managed package connector.
- Later: predictive drift, change-risk simulation, and benchmark-based recommendations.
