# Architecture — Salesforce Customer Health Agent

## System Diagram

```mermaid
flowchart TD
    subgraph DataSources["Data Sources"]
        MOCK["Mock Org Generator\nmock_org_generator.py\n3 personas"]
        SF["Salesforce Org API\n(simple-salesforce stub\n— swap in for prod)"]
    end

    subgraph Detectors["Detector Engine (pluggable)"]
        D1["SecurityDetector\ndormant admins · MFA · IP\npermission sets · sharing rules"]
        D2["TechnicalDebtDetector\nunused fields · orphaned flows\nApex debt · empty objects"]
        D3["PerformanceDetector\nAPI limits · storage\nunindexed objects · SOQL density"]
        D4["UnusedResourcesDetector\nstale reports/dashboards\nunassigned permission sets"]
    end

    subgraph Scoring["Scoring Engine\nscoring.py"]
        SC["Weighted health score\nSecurity 40% · Perf 25%\nDebt 20% · Unused 15%\n→ overall 0–100 + grade A–F"]
    end

    subgraph Output["Dual Output Layer"]
        SL["Slack Formatter\noutput/slack_formatter.py\nseverity-grouped digest\nimmediate critical alerts"]
        API["REST API\noutput/api_server.py\nGET /health-report/:orgId\nGET /findings/:orgId\nPOST /webhooks/subscribe\nGET /metrics\nGET /audit-log"]
    end

    subgraph Actions["Action Layer with Guardrails\naction_layer/actions.py"]
        T1["Tier 1 — Auto-execute\nfully reversible · zero blast radius\n(flag · tag · report)"]
        T2["Tier 2 — Propose + Approve\nreversible · blast radius\nagent drafts → human approves"]
        T3["Tier 3 — Never automate\nirreversible or high risk\nrecommendation only"]
    end

    AUDIT["Audit Log\naction_layer/audit_log.py\nimmutable JSONL append-only\nqueryable via /audit-log API"]

    MOCK --> D1 & D2 & D3 & D4
    SF -.->|"future: swap mock\nfor real Salesforce client"| D1 & D2 & D3 & D4

    D1 & D2 & D3 & D4 --> SC
    SC --> SL & API
    SC --> T1 & T2 & T3

    T1 -->|"auto-logs"| AUDIT
    T2 -->|"logs proposal + decision"| AUDIT
    T3 -->|"logs recommendation"| AUDIT
    AUDIT --> API
```

## Layer Descriptions

### Data Source Layer
The agent ships with a **mock org generator** producing three realistic org personas (healthy, high_risk, bloated_stable). Each persona generates deterministic but realistic org metadata: users, permission sets, flows, Apex classes, storage, API usage, and resource inventories.

**Stub for production:** `mock_org_generator.py` exports a `generate_org(persona)` → `dict` interface. Replacing it with a `salesforce_client.py` that calls the Salesforce Tooling API / Metadata API via [simple-salesforce](https://github.com/simple-salesforce/simple-salesforce) requires only swapping the input at `agent.py:scan_org()`. No detector changes needed.

### Detector Engine
Each detector is a self-contained class with a single `detect(org: dict) -> list[Finding]` method. Adding a new detection dimension is one new file + one import in `detectors/__init__.py`.

Every `Finding` carries:
- **category** · **severity** (info/warning/critical) · **title** · **description**
- **evidence** — machine-readable facts (for audit + API consumers)
- **suggested_action** — human-readable remediation
- **confidence** (0–1) — used in scoring
- **actionable_tier** (1/2/3) — routes to the correct action handler

### Scoring Engine
Weighted per-category scores are combined into a 0–100 overall score with a letter grade. Critical findings carry 10× the weight of info findings. A sigmoid-style cap prevents one bad category from zeroing the total score alone (preserving signal in adjacent categories).

### Dual Output Layer
Both Slack and the REST API consume the same `list[Finding]` and score dict. One source of truth; two delivery surfaces. The Slack formatter produces Block Kit payloads with severity-grouped sections. The REST API exposes full machine-readable findings for customer integrations, ticketing systems, and SIEM tools.

### Action Layer (Tiered Guardrails)
See `TRUST_AND_SAFETY.md` for the full trust model. At runtime, each finding's `actionable_tier` field routes it to the appropriate handler:
- **Tier 1**: executed immediately, logged.
- **Tier 2**: formatted proposal + human prompt (or `--auto-approve` in CI mode), executed only on confirmation, logged with actor.
- **Tier 3**: logged as recommendation-only, never executed.

### Audit Log
Every action event (attempted → approved/rejected → executed/skipped) is written as an immutable JSONL append. The log is queryable via `GET /audit-log?status=executed`. This log is the compliance backbone — it proves what the agent did, when, why, and who approved it.

## Multi-Tenant Scale Design (1 org → 50,000)

| Concern | Design choice |
|---|---|
| **Scheduling** | One scheduled job per org, jittered within a time window to avoid thundering-herd on the Salesforce API |
| **Isolation** | Each org scan runs in an isolated worker (Lambda/k8s pod). Failure in org A cannot affect org B |
| **Noisy-neighbor** | Per-org API rate budget enforced at the scheduler layer; orgs share no API quota |
| **Per-segment health definitions** | Detector weights and thresholds are configurable per org tier (SMB, Enterprise, ISV). E.g., ISV orgs get stricter Apex coverage thresholds |
| **Storage** | Findings persisted to a partitioned store (DynamoDB or Postgres with org_id as partition key) — the in-memory dict in this prototype maps directly to that model |
| **Fan-out** | Slack/webhook push uses an async queue (SQS/Pub-Sub) so detection latency is decoupled from notification latency |
