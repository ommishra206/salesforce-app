# Interview Demo Guide

## What To Demonstrate

Use this order:

1. Open `http://127.0.0.1:4173`.
2. Start on Acme Global Bank.
3. Say: "This is the Salesforce Customer Health workspace. It is not where the admin has to live every day. It is the control, audit, and approval surface for a headless agent."
4. Click `Run Health Scan`.
5. Walk through the Agent Run path: Collect, Assess, Prioritize, Push, Act.
6. Show `Agentforce Summary` and `Health Findings`.
7. Open `Delivery Preview`, then click `Mock Slack Post`. The Slack payload includes `Approve` and `Reject` CTAs.
8. Click `Open Gmail Draft`. The Gmail draft includes `Approve` and `Reject` links.
9. Show `Approval Queue`, then approve or reject one item.
10. Click `New Task` and show the toast confirmation.

## When They Ask: What Is This UI?

Answer:

"This is a Salesforce-native workspace for the Customer Health Agent. Think of it like an admin and operations console inside Salesforce. It is used to configure policies, review health runs, inspect evidence, approve sensitive actions, and audit what the agent did."

## Where Would This Be Seen?

Answer:

"Inside Salesforce, as part of a Customer Health or Agentforce workspace. It could appear as a Lightning app, an Account record tab, a Setup page, or an embedded Agentforce operations console. The day-to-day value is still delivered outside this screen through Slack, email, webhooks, approvals, tasks, and tickets."

## Who Accesses This UI?

Primary users:

- Salesforce admins
- Platform owners
- Security and compliance owners
- CSMs or TAMs who monitor customer risk
- Enterprise architects preparing migrations, audits, or AI launches

They access this UI for setup, audit, approvals, and investigation. They do not need to open it every day for the product to work.

## What The UI Elements Mean

- Global Salesforce header: shows this belongs in the Salesforce ecosystem.
- App nav: standard Salesforce workspace navigation.
- Account record header: the agent is contextual to a Salesforce customer/account.
- Health score: summarized state of the customer's Salesforce org health.
- Health Findings: prioritized issues detected by the agent.
- Delivery Preview: what the agent pushes to Slack, Gmail, webhook, or API.
- Approval Queue: guardrail layer for sensitive actions.
- Health Policy: segment-specific definition of health.

## How To Explain Headless In The Demo

Say:

"Headless does not mean no UI exists. It means the customer value does not depend on someone checking a UI. The agent works in the background, detects drift, pushes the finding to the right owner, and takes safe action or asks for approval. This Salesforce workspace is for control and audit."

## Live Demo Script

Short version:

"I will show Acme Global Bank. The agent sees this account has an AI launch coming up, so it weights security and readiness heavily. I run the scan. The agent collects Salesforce signals, applies the regulated-enterprise policy, prioritizes MFA and OAuth risk, pushes the alert to Slack and email, opens tickets for safe follow-up, and requires approval before changing sensitive security controls."
