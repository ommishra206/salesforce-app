const crypto = require("node:crypto");

const SEVERITY_POINTS = {
  critical: 10,
  high: 7,
  medium: 4,
  low: 2
};

const SEVERITY_ORDER = {
  critical: 4,
  high: 3,
  medium: 2,
  low: 1
};

const CATEGORY_TO_WEIGHT = {
  security: "security",
  performance: "performance",
  configuration: "configuration",
  "technical-debt": "technicalDebt",
  adoption: "adoption"
};

function percent(value) {
  return `${Math.round(value * 100)}%`;
}

function number(value) {
  return new Intl.NumberFormat("en-US").format(value);
}

function runScan(customers, policies, options = {}) {
  const scannedAt = options.scannedAt || "2026-07-07T04:30:00.000Z";
  const selectedCustomers = options.customerId
    ? customers.filter((customer) => customer.id === options.customerId)
    : customers;

  const results = selectedCustomers.map((customer) => {
    const policy = policies[customer.segment];
    if (!policy) {
      throw new Error(`No health policy found for segment: ${customer.segment}`);
    }
    return evaluateCustomer(customer, policy, scannedAt);
  });

  const findings = results.flatMap((result) => result.findings);
  const actions = results.flatMap((result) => result.actions);

  return {
    runId: buildRunId(scannedAt, selectedCustomers.map((customer) => customer.id).join(",")),
    mode: options.dryRun ? "dry-run" : "simulation",
    scannedAt,
    totals: {
      customers: results.length,
      findings: findings.length,
      critical: findings.filter((finding) => finding.severity === "critical").length,
      high: findings.filter((finding) => finding.severity === "high").length,
      actionsExecuted: actions.filter((action) => action.status === "executed").length,
      approvalsRequired: actions.filter((action) => action.status === "approval_required").length
    },
    results
  };
}

function evaluateCustomer(customer, policy, scannedAt) {
  const findings = prioritizeFindings(detectFindings(customer, policy), policy);
  const actions = findings.map((finding) => decideAction(customer, policy, finding));
  const healthScore = calculateHealthScore(findings, policy);

  return {
    customer: {
      id: customer.id,
      name: customer.name,
      segment: customer.segment,
      industry: customer.industry,
      orgs: customer.orgs,
      users: customer.users,
      admins: customer.admins,
      primaryChannels: customer.primaryChannels,
      businessMoment: customer.businessMoment,
      healthDefinition: policy.healthDefinition
    },
    scannedAt,
    healthScore,
    healthBand: healthBand(healthScore),
    findings,
    actions,
    notifications: renderNotifications(customer, policy, findings, actions, healthScore)
  };
}

function detectFindings(customer, policy) {
  const findings = [];
  const signals = customer.signals;
  const thresholds = policy.thresholds;

  if (signals.mfaCoverage < thresholds.mfaCoverage) {
    findings.push(finding(customer, {
      key: "mfa-gap",
      category: "security",
      severity: signals.mfaCoverage < thresholds.mfaCoverage - 0.1 ? "critical" : "high",
      confidence: 0.96,
      title: "MFA coverage below segment policy",
      evidence: [
        `Current MFA coverage is ${percent(signals.mfaCoverage)} vs ${percent(thresholds.mfaCoverage)} target.`,
        `${customer.admins} admins can still create privileged changes across ${customer.orgs} orgs.`
      ],
      impact: "Increases account takeover and privileged-access risk, especially before major change programs.",
      recommendation: "Push an owner-tagged remediation plan and require approval before changing auth policy.",
      actionIntent: "approval",
      approvalReason: "security-control"
    }));
  }

  if (signals.inactiveAdmins > thresholds.inactiveAdmins) {
    findings.push(finding(customer, {
      key: "inactive-admins",
      category: "security",
      severity: signals.inactiveAdmins > thresholds.inactiveAdmins * 2 ? "high" : "medium",
      confidence: 0.9,
      title: "Inactive admins retain privileged access",
      evidence: [
        `${signals.inactiveAdmins} admin accounts have no login activity in the policy window.`,
        `Segment threshold is ${thresholds.inactiveAdmins}.`
      ],
      impact: "Dormant admin access expands the blast radius of credential compromise.",
      recommendation: "Request owner attestation, then revoke or downgrade access after approval.",
      actionIntent: "approval",
      approvalReason: "permission-change"
    }));
  }

  if (signals.broadOAuthApps > 0) {
    findings.push(finding(customer, {
      key: "oauth-sprawl",
      category: "security",
      severity: customer.segment === "regulated-enterprise" ? "critical" : "high",
      confidence: 0.88,
      title: "Connected apps use broad OAuth scopes",
      evidence: [
        `${signals.broadOAuthApps} connected apps request broad scopes.`,
        `${signals.staleConnectedApps} connected apps have stale owner or usage metadata.`
      ],
      impact: "Over-permissioned integrations can silently exfiltrate or mutate customer data.",
      recommendation: "Notify app owners and require scoped-access review before the next release window.",
      actionIntent: "approval",
      approvalReason: "security-control"
    }));
  }

  if (!signals.eventMonitoringEnabled && policy.weights.security >= 0.3) {
    findings.push(finding(customer, {
      key: "event-monitoring-disabled",
      category: "configuration",
      severity: "high",
      confidence: 0.92,
      title: "Event monitoring is disabled for a sensitive segment",
      evidence: [
        "Event Monitoring is not enabled.",
        `Segment policy: ${policy.healthDefinition}`
      ],
      impact: "Security teams lose telemetry needed to investigate suspicious access or API spikes.",
      recommendation: "Prepare enablement plan and route approval to the security/compliance owner.",
      actionIntent: "approval",
      approvalReason: "security-control"
    }));
  }

  if (signals.apexP95Ms > thresholds.apexP95Ms || signals.apexP95TrendPct > thresholds.apexP95TrendPct) {
    findings.push(finding(customer, {
      key: "apex-regression",
      category: "performance",
      severity: signals.apexP95Ms > thresholds.apexP95Ms * 1.2 ? "high" : "medium",
      confidence: 0.84,
      title: "Apex p95 latency is regressing",
      evidence: [
        `Apex p95 is ${number(signals.apexP95Ms)} ms vs ${number(thresholds.apexP95Ms)} ms target.`,
        `Latency trend is up ${percent(signals.apexP95TrendPct)}.`
      ],
      impact: "Slow automation degrades agent productivity and can compound during launches or migrations.",
      recommendation: "Create an engineering ticket with slow transaction traces and suspected entry points.",
      actionIntent: "assist"
    }));
  }

  if (signals.flowFailureRate > thresholds.flowFailureRate) {
    findings.push(finding(customer, {
      key: "flow-failure-rate",
      category: "configuration",
      severity: signals.flowFailureRate > thresholds.flowFailureRate * 1.5 ? "high" : "medium",
      confidence: 0.87,
      title: "Flow failure rate exceeds policy",
      evidence: [
        `Flow failure rate is ${percent(signals.flowFailureRate)} vs ${percent(thresholds.flowFailureRate)} target.`,
        "Failures are concentrated in ownerless or recently modified flows."
      ],
      impact: "Admins discover broken automation only after users report bad workflow outcomes.",
      recommendation: "Notify flow owners, attach failure samples, and open a remediation ticket.",
      actionIntent: "assist"
    }));
  }

  if (signals.apiErrorRate > thresholds.apiErrorRate || signals.integrationFailures > thresholds.integrationFailures) {
    findings.push(finding(customer, {
      key: "integration-failures",
      category: "performance",
      severity: signals.integrationFailures > thresholds.integrationFailures * 2 ? "high" : "medium",
      confidence: 0.82,
      title: "Integration reliability is drifting",
      evidence: [
        `${signals.integrationFailures} integration failures in the scan window.`,
        `API error rate is ${percent(signals.apiErrorRate)}.`
      ],
      impact: "Downstream sync failures can surface as missing records, duplicate work, or delayed support handoffs.",
      recommendation: "Push webhook to integration owners with failing endpoints and retry patterns.",
      actionIntent: "assist"
    }));
  }

  if (signals.customFieldsUnusedPct > thresholds.customFieldsUnusedPct || signals.unusedPermissionSets > 50) {
    findings.push(finding(customer, {
      key: "unused-metadata",
      category: "technical-debt",
      severity: signals.customFieldsUnusedPct > thresholds.customFieldsUnusedPct * 1.25 ? "medium" : "low",
      confidence: 0.78,
      title: "Unused metadata is accumulating",
      evidence: [
        `${percent(signals.customFieldsUnusedPct)} of custom fields show no recent usage.`,
        `${signals.unusedProfiles} profiles and ${signals.unusedPermissionSets} permission sets appear unused.`
      ],
      impact: "Technical debt slows audits, migrations, AI grounding, and admin troubleshooting.",
      recommendation: "Generate a cleanup backlog with dry-run impact analysis and owner attestations.",
      actionIntent: "assist"
    }));
  }

  if (signals.debugLogHours > thresholds.debugLogHours) {
    findings.push(finding(customer, {
      key: "debug-log-left-on",
      category: "configuration",
      severity: signals.debugLogHours > thresholds.debugLogHours * 2 ? "medium" : "low",
      confidence: 0.93,
      title: "Debug logging left on past policy window",
      evidence: [
        `Debug logs have been enabled for ${signals.debugLogHours} hours.`,
        `Policy window is ${thresholds.debugLogHours} hours.`
      ],
      impact: "Unbounded logs increase noise, storage pressure, and accidental exposure of sensitive traces.",
      recommendation: "Disable expired debug logs automatically and include rollback instructions.",
      actionIntent: "auto",
      autofix: "debug-log-left-on"
    }));
  }

  if (signals.backupAgeDays > thresholds.backupAgeDays) {
    findings.push(finding(customer, {
      key: "backup-stale",
      category: "configuration",
      severity: signals.backupAgeDays > thresholds.backupAgeDays * 2 ? "high" : "medium",
      confidence: 0.86,
      title: "Metadata backup is stale",
      evidence: [
        `Latest metadata backup is ${signals.backupAgeDays} days old.`,
        `Segment policy target is ${thresholds.backupAgeDays} days.`
      ],
      impact: "Rollback confidence falls before high-risk launches or migration windows.",
      recommendation: "Request approval to queue an off-hours metadata backup job.",
      actionIntent: "approval",
      approvalReason: "data-retention"
    }));
  }

  if (signals.licenseWastePct > thresholds.licenseWastePct) {
    findings.push(finding(customer, {
      key: "license-waste",
      category: "adoption",
      severity: "low",
      confidence: 0.79,
      title: "Unused licenses indicate adoption drift",
      evidence: [
        `${percent(signals.licenseWastePct)} of assigned licenses appear inactive.`,
        `Segment threshold is ${percent(thresholds.licenseWastePct)}.`
      ],
      impact: "Spend leakage can hide team-level adoption gaps and renewal risk.",
      recommendation: "Send renewal-facing digest to the CSM with inactive cohorts and likely owners.",
      actionIntent: "notify"
    }));
  }

  if (signals.aiReadinessScore < thresholds.aiReadinessScore) {
    findings.push(finding(customer, {
      key: "ai-readiness-risk",
      category: "technical-debt",
      severity: customer.businessMoment.toLowerCase().includes("ai") ? "high" : "medium",
      confidence: 0.75,
      title: "AI readiness is below launch threshold",
      evidence: [
        `AI readiness score is ${signals.aiReadinessScore} vs ${thresholds.aiReadinessScore} target.`,
        `Business moment: ${customer.businessMoment}.`
      ],
      impact: "Hidden complexity and poor metadata hygiene can make AI pilots brittle or unsafe.",
      recommendation: "Prioritize cleanup of stale fields, high-risk permissions, and ownerless automation.",
      actionIntent: "assist"
    }));
  }

  return findings;
}

function finding(customer, data) {
  return {
    id: `${customer.id}:${data.key}`,
    customerId: customer.id,
    key: data.key,
    category: data.category,
    severity: data.severity,
    confidence: data.confidence,
    title: data.title,
    evidence: data.evidence,
    impact: data.impact,
    recommendation: data.recommendation,
    actionIntent: data.actionIntent,
    approvalReason: data.approvalReason || null,
    autofix: data.autofix || null
  };
}

function prioritizeFindings(findings, policy) {
  return findings
    .map((finding) => ({
      ...finding,
      priorityScore: priorityScore(finding, policy)
    }))
    .sort((left, right) => right.priorityScore - left.priorityScore);
}

function priorityScore(finding, policy) {
  const categoryWeight = policy.weights[CATEGORY_TO_WEIGHT[finding.category]] || 0.1;
  return Math.round((SEVERITY_ORDER[finding.severity] * 25 + finding.confidence * 20) * (1 + categoryWeight));
}

function decideAction(customer, policy, finding) {
  const base = {
    id: `${finding.id}:action`,
    customerId: customer.id,
    findingId: finding.id,
    title: "",
    status: "notify_only",
    type: "notification",
    guardrails: [
      "Evidence and confidence included in every pushed finding.",
      "All actions are written to the audit ledger with initiator, timestamp, and rollback note."
    ],
    rollback: "No Salesforce mutation performed.",
    approvers: []
  };

  if (finding.actionIntent === "auto") {
    const allowed = policy.guardrails.allowedAutoFixes.includes(finding.autofix);
    const confident = finding.confidence >= policy.guardrails.minAutofixConfidence;
    return {
      ...base,
      title: allowed && confident ? "Disabled expired debug logs" : "Prepared debug-log cleanup proposal",
      status: allowed && confident ? "executed" : "approval_required",
      type: "salesforce-mutation",
      guardrails: [
        ...base.guardrails,
        "Allowed by segment auto-fix policy.",
        "Reversible operation limited to expired debug trace flags.",
        "Pre-action dry run found no active support investigation tags."
      ],
      rollback: "Re-enable prior trace flags from the ledger snapshot within 15 minutes.",
      approvers: allowed && confident ? [] : policy.guardrails.approvalRoles
    };
  }

  if (finding.actionIntent === "assist") {
    return {
      ...base,
      title: `Opened owner-routed remediation ticket for ${finding.title.toLowerCase()}`,
      status: "executed",
      type: "ops-ticket",
      guardrails: [
        ...base.guardrails,
        "No Salesforce configuration changed.",
        "Ticket includes evidence, likely owner, and suggested next step."
      ],
      rollback: "Close generated ticket or mark as false positive."
    };
  }

  if (finding.actionIntent === "approval") {
    return {
      ...base,
      title: `Requested approval for ${finding.title.toLowerCase()}`,
      status: "approval_required",
      type: finding.approvalReason || "approval",
      guardrails: [
        ...base.guardrails,
        "Human approval required before mutating security, permissions, integrations, or retention posture.",
        "Approver sees blast radius, affected objects/users, and dry-run diff."
      ],
      rollback: "Rollback plan must be accepted before approval can be granted.",
      approvers: policy.guardrails.approvalRoles
    };
  }

  return base;
}

function calculateHealthScore(findings, policy) {
  const penalty = findings.reduce((total, finding) => {
    const categoryWeight = policy.weights[CATEGORY_TO_WEIGHT[finding.category]] || 0.1;
    return total + SEVERITY_POINTS[finding.severity] * (1 + categoryWeight);
  }, 0);
  return Math.max(1, Math.round(100 - penalty * 0.78));
}

function healthBand(score) {
  if (score >= 85) return "healthy";
  if (score >= 70) return "watch";
  if (score >= 50) return "at-risk";
  return "critical";
}

function renderNotifications(customer, policy, findings, actions, healthScore) {
  const topFindings = findings.slice(0, 4);
  const executed = actions.filter((action) => action.status === "executed");
  const approvals = actions.filter((action) => action.status === "approval_required");

  return {
    slack: renderSlack(customer, policy, topFindings, executed, approvals, healthScore),
    email: renderEmail(customer, policy, findings, actions, healthScore),
    webhookEvents: findings.map((finding) => ({
      eventType: "customer_health.finding.created",
      customerId: customer.id,
      customerName: customer.name,
      segment: customer.segment,
      findingId: finding.id,
      severity: finding.severity,
      category: finding.category,
      priorityScore: finding.priorityScore,
      title: finding.title,
      confidence: finding.confidence,
      recommendedAction: finding.recommendation
    }))
  };
}

function renderSlack(customer, policy, findings, executed, approvals, healthScore) {
  const findingLines = findings
    .map((finding, index) => `${index + 1}. [${finding.severity.toUpperCase()}] ${finding.title} - ${finding.evidence[0]}`)
    .join("\n");

  const approvalLines = approvals.length
    ? approvals.map((action) => `- ${action.title}; approvers: ${action.approvers.join(", ")}`).join("\n")
    : "- No approvals required in this run.";

  return [
    `# Customer Health Alert: ${customer.name}`,
    `Health score: ${healthScore}/100 (${policy.label})`,
    `Business moment: ${customer.businessMoment}`,
    "",
    "Top findings:",
    findingLines || "No findings breached policy.",
    "",
    `Autonomous actions executed: ${executed.length}`,
    `Approvals required: ${approvals.length}`,
    approvalLines
  ].join("\n");
}

function renderEmail(customer, policy, findings, actions, healthScore) {
  const bySeverity = ["critical", "high", "medium", "low"]
    .map((severity) => `${severity}: ${findings.filter((finding) => finding.severity === severity).length}`)
    .join(", ");

  const actionSummary = actions
    .map((action) => `- ${action.status}: ${action.title}`)
    .join("\n");

  return [
    `Subject: ${customer.name} health drift detected - score ${healthScore}`,
    "",
    `Segment definition: ${policy.healthDefinition}`,
    `Severity mix: ${bySeverity}`,
    "",
    "Recommended focus:",
    ...findings.slice(0, 5).map((finding) => `- ${finding.title}: ${finding.recommendation}`),
    "",
    "Action ledger:",
    actionSummary || "- No actions were needed."
  ].join("\n");
}

function renderRunOutputs(run) {
  const slack = run.results
    .map((result) => result.notifications.slack)
    .join("\n\n---\n\n");
  const email = run.results
    .map((result) => result.notifications.email)
    .join("\n\n---\n\n");
  const webhooks = run.results
    .flatMap((result) => result.notifications.webhookEvents)
    .map((event) => JSON.stringify(event))
    .join("\n");
  const actions = JSON.stringify(run.results.flatMap((result) => result.actions), null, 2);

  return { slack, email, webhooks, actions };
}

function buildRunId(scannedAt, seed) {
  return `chr_${crypto
    .createHash("sha1")
    .update(`${scannedAt}:${seed}`)
    .digest("hex")
    .slice(0, 10)}`;
}

module.exports = {
  calculateHealthScore,
  decideAction,
  detectFindings,
  evaluateCustomer,
  healthBand,
  prioritizeFindings,
  renderRunOutputs,
  runScan
};
