const customers = [
  {
    id: "acme-bank",
    name: "Acme Global Bank",
    segment: "Regulated enterprise",
    businessMoment: "AI Service Assistant launch in 10 days",
    momentShort: "AI launch",
    score: 28,
    band: "critical",
    orgs: 16,
    users: "32.4k",
    admins: 84,
    findingsTotal: 11,
    approvals: 5,
    executed: 6,
    policy: {
      definition: "Security posture and change readiness outweigh raw performance.",
      weights: [
        ["Security", 38],
        ["Performance", 18],
        ["Configuration", 18],
        ["Technical debt", 16],
        ["Adoption", 10]
      ],
      guardrail: "Security controls, permissions, retention, and integration-throttle changes require approval from the Salesforce admin and security owner."
    },
    findings: [
      {
        severity: "critical",
        category: "Security",
        title: "MFA coverage below segment policy",
        evidence: "Current MFA coverage is 82% vs 98% regulated-enterprise target.",
        confidence: "96%",
        owner: "Security owner",
        action: "Approval requested before auth-policy change."
      },
      {
        severity: "critical",
        category: "Security",
        title: "Connected apps use broad OAuth scopes",
        evidence: "3 connected apps request broad scopes; 14 have stale owner metadata.",
        confidence: "88%",
        owner: "App integration owners",
        action: "Scope review pushed to owners with approval gate."
      },
      {
        severity: "high",
        category: "Configuration",
        title: "Flow failure rate exceeds policy",
        evidence: "Flow failure rate is 8% vs 4% target.",
        confidence: "87%",
        owner: "Automation owner",
        action: "Owner-routed ticket opened with failure samples."
      },
      {
        severity: "medium",
        category: "Configuration",
        title: "Debug logging left on past policy window",
        evidence: "Debug logs have been enabled for 73 hours.",
        confidence: "93%",
        owner: "Platform admin",
        action: "Expired debug logs disabled automatically."
      }
    ],
    actions: [
      {
        status: "approval_required",
        title: "Requested approval for MFA policy remediation",
        type: "security-control",
        guardrails: ["Dry-run diff included", "Blast radius lists affected users", "Rollback plan required before approval"]
      },
      {
        status: "approval_required",
        title: "Requested approval for OAuth scope review",
        type: "security-control",
        guardrails: ["Owner attestation required", "No app scopes changed automatically", "Audit ledger captures approver and rationale"]
      },
      {
        status: "executed",
        title: "Opened owner-routed ticket for Flow failures",
        type: "ops-ticket",
        guardrails: ["No Salesforce mutation", "Evidence attached", "False-positive close path included"]
      },
      {
        status: "executed",
        title: "Disabled expired debug trace flags",
        type: "salesforce-mutation",
        guardrails: ["Allowed low-risk autofix", "Reversible in 15 minutes", "No active support tag found"]
      }
    ],
    channels: {
      slack: `# Customer Health Alert: Acme Global Bank
Health score: 28/100 (Regulated enterprise)
Business moment: AI Service Assistant launch in 10 days

Top findings:
1. [CRITICAL] MFA coverage below segment policy - 82% vs 98% target
2. [CRITICAL] Connected apps use broad OAuth scopes - 3 apps need review
3. [HIGH] Flow failure rate exceeds policy - 8% vs 4% target
4. [MEDIUM] Debug logging left on - auto-fixed

Autonomous actions executed: 6
Approvals required: 5`,
      email: `Subject: Acme Global Bank health drift detected - score 28

Recommended focus:
- Remediate MFA gap before AI Service Assistant launch.
- Review over-scoped connected apps and stale app ownership.
- Fix failing Flows concentrated in recent automation changes.
- Keep auto-fix policy limited to reversible debug-log cleanup.

Action ledger:
- approval_required: MFA policy remediation
- approval_required: OAuth scope review
- executed: Flow remediation ticket
- executed: Disabled expired debug logs`,
      webhook: `{
  "eventType": "customer_health.finding.created",
  "customerId": "acme-bank",
  "severity": "critical",
  "category": "security",
  "title": "MFA coverage below segment policy",
  "confidence": 0.96,
  "delivery": ["slack", "email", "webhook"],
  "approvalRequired": true
}`
    }
  },
  {
    id: "coral-cloud",
    name: "Coral Cloud Retail",
    segment: "Growth commercial",
    businessMoment: "Holiday campaign freeze begins Friday",
    momentShort: "Freeze Friday",
    score: 94,
    band: "healthy",
    orgs: 3,
    users: "4.2k",
    admins: 19,
    findingsTotal: 2,
    approvals: 0,
    executed: 2,
    policy: {
      definition: "Revenue workflow continuity and admin time saved are primary.",
      weights: [
        ["Security", 24],
        ["Performance", 24],
        ["Configuration", 20],
        ["Technical debt", 16],
        ["Adoption", 16]
      ],
      guardrail: "The agent can open tickets and clear expired debug logs; permission and security-control changes still need an admin."
    },
    findings: [
      {
        severity: "medium",
        category: "Configuration",
        title: "Flow failure rate exceeds policy",
        evidence: "Flow failure rate is 5% during a campaign freeze window.",
        confidence: "87%",
        owner: "RevOps automation owner",
        action: "Ticket opened with failing Flow runs and owners."
      },
      {
        severity: "low",
        category: "Configuration",
        title: "Debug logging left on past policy window",
        evidence: "Debug logs have been enabled for 41 hours.",
        confidence: "93%",
        owner: "Platform admin",
        action: "Expired debug logs disabled automatically."
      }
    ],
    actions: [
      {
        status: "executed",
        title: "Opened owner-routed ticket for Flow failures",
        type: "ops-ticket",
        guardrails: ["No Salesforce mutation", "Campaign-freeze context included", "Owner can mark false positive"]
      },
      {
        status: "executed",
        title: "Disabled expired debug trace flags",
        type: "salesforce-mutation",
        guardrails: ["Allowed low-risk autofix", "Reversible in 15 minutes", "No active support tag found"]
      }
    ],
    channels: {
      slack: `# Customer Health Alert: Coral Cloud Retail
Health score: 94/100 (Growth commercial)
Business moment: Holiday campaign freeze begins Friday

Top findings:
1. [MEDIUM] Flow failure rate exceeds policy - 5% during freeze window
2. [LOW] Debug logging left on - auto-fixed

Autonomous actions executed: 2
Approvals required: 0`,
      email: `Subject: Coral Cloud Retail health drift detected - score 94

Recommended focus:
- Review Flow failures before campaign freeze.
- Keep debug logging cleanup automatic for expired trace flags.

Action ledger:
- executed: Flow remediation ticket
- executed: Disabled expired debug logs`,
      webhook: `{
  "eventType": "customer_health.action.executed",
  "customerId": "coral-cloud",
  "actionType": "salesforce-mutation",
  "title": "Disabled expired debug trace flags",
  "rollback": "Re-enable trace flags from ledger snapshot"
}`
    }
  },
  {
    id: "medstart-health",
    name: "MedStart Health",
    segment: "Healthcare midmarket",
    businessMoment: "EHR integration migration next month",
    momentShort: "EHR migration",
    score: 69,
    band: "at-risk",
    orgs: 5,
    users: "8.9k",
    admins: 32,
    findingsTotal: 6,
    approvals: 5,
    executed: 1,
    policy: {
      definition: "Compliance, integration reliability, and PHI-adjacent controls define health.",
      weights: [
        ["Security", 34],
        ["Performance", 16],
        ["Configuration", 22],
        ["Technical debt", 14],
        ["Adoption", 14]
      ],
      guardrail: "Compliance owner approval is required before mutating controls tied to monitoring, access, or retention."
    },
    findings: [
      {
        severity: "high",
        category: "Security",
        title: "MFA coverage below segment policy",
        evidence: "Current MFA coverage is 89% vs 96% healthcare target.",
        confidence: "96%",
        owner: "Compliance owner",
        action: "Approval requested before policy change."
      },
      {
        severity: "high",
        category: "Configuration",
        title: "Event monitoring is disabled",
        evidence: "PHI-adjacent segment lacks event telemetry before EHR migration.",
        confidence: "92%",
        owner: "Security operations",
        action: "Enablement plan routed for approval."
      },
      {
        severity: "medium",
        category: "Configuration",
        title: "Metadata backup is stale",
        evidence: "Latest metadata backup is 16 days old vs 10-day target.",
        confidence: "86%",
        owner: "Platform admin",
        action: "Off-hours backup approval requested."
      }
    ],
    actions: [
      {
        status: "approval_required",
        title: "Requested approval for MFA remediation",
        type: "security-control",
        guardrails: ["Compliance owner required", "Dry-run diff included", "Rollback plan required"]
      },
      {
        status: "approval_required",
        title: "Requested approval to enable event monitoring",
        type: "security-control",
        guardrails: ["Telemetry cost noted", "Data access impact shown", "Change window required"]
      },
      {
        status: "executed",
        title: "Opened metadata cleanup backlog",
        type: "ops-ticket",
        guardrails: ["No metadata deleted", "Owner attestations required", "Impact analysis attached"]
      }
    ],
    channels: {
      slack: `# Customer Health Alert: MedStart Health
Health score: 69/100 (Healthcare midmarket)
Business moment: EHR integration migration next month

Top findings:
1. [HIGH] MFA coverage below segment policy - 89% vs 96% target
2. [HIGH] Event monitoring is disabled
3. [MEDIUM] Metadata backup is stale - 16 days old

Autonomous actions executed: 1
Approvals required: 5`,
      email: `Subject: MedStart Health health drift detected - score 69

Recommended focus:
- Close MFA and event-monitoring gaps before EHR migration.
- Queue off-hours metadata backup after approval.
- Start metadata cleanup backlog with owner attestations.

Action ledger:
- approval_required: MFA policy remediation
- approval_required: Enable event monitoring
- approval_required: Queue metadata backup
- executed: Metadata cleanup backlog`,
      webhook: `{
  "eventType": "customer_health.approval.requested",
  "customerId": "medstart-health",
  "approverRole": "Compliance owner",
  "changeType": "security-control",
  "finding": "Event monitoring is disabled"
}`
    }
  }
];

const workflowSteps = [
  ["Collect", "Read metadata, setup audit trail, event logs, debug flags, and integration signals."],
  ["Assess", "Apply the customer's segment-specific definition of health and thresholds."],
  ["Prioritize", "Rank by severity, confidence, blast radius, and business moment."],
  ["Push", "Send Slack, email, webhook, and API events to the right owner."],
  ["Act", "Execute reversible fixes or request approval for sensitive changes."]
];

const state = {
  selectedId: "acme-bank",
  channel: "slack",
  running: false,
  activeStep: workflowSteps.length,
  following: false,
  approvals: {},
  config: {
    slack: {
      mode: "mock",
      channelUrl: "https://personal-olf6398.slack.com/archives/C0BFW4D38HY"
    },
    gmail: {
      to: "om.mishra206@gmail.com"
    }
  }
};

function selectedCustomer() {
  return customers.find((customer) => customer.id === state.selectedId);
}

function render() {
  renderCustomerList();
  renderRecordHeader();
  renderSummary();
  renderAlert();
  renderWorkflow();
  renderAssistant();
  renderFindings();
  renderChannels();
  renderActions();
  renderPolicy();
}

function renderCustomerList() {
  const list = document.getElementById("customer-list");
  list.innerHTML = customers.map((customer) => `
    <button class="account-button ${customer.id === state.selectedId ? "is-active" : ""}" type="button" data-customer="${customer.id}">
      <span class="account-icon">${initials(customer.name)}</span>
      <span>
        <strong>${customer.name}</strong>
        <span>${customer.segment} / ${customer.score} health score</span>
      </span>
    </button>
  `).join("");

  list.querySelectorAll("[data-customer]").forEach((button) => {
    button.addEventListener("click", () => {
      state.selectedId = button.dataset.customer;
      state.channel = "slack";
      state.activeStep = workflowSteps.length;
      render();
    });
  });
}

function initials(name) {
  return name
    .split(" ")
    .map((word) => word[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

function renderRecordHeader() {
  const customer = selectedCustomer();
  document.getElementById("record-title").textContent = customer.name;
  document.getElementById("follow-button").textContent = state.following ? "Following" : "Follow";
}

function renderSummary() {
  const customer = selectedCustomer();
  const summary = document.getElementById("summary");
  summary.innerHTML = [
    metric("Health score", `${customer.score}`, `${customer.band} / ${customer.segment}`),
    metric("Findings", `${customer.findingsTotal}`, `${customer.approvals} approvals / ${customer.executed} executed`),
    metric("Scale", `${customer.orgs}`, `${customer.users} users / ${customer.admins} admins`),
    metric("Business moment", customer.momentShort, customer.businessMoment)
  ].join("");
}

function metric(label, value, helper) {
  return `
    <article class="highlight-card">
      <span>${label}</span>
      <strong>${value}</strong>
      <p>${helper}</p>
    </article>
  `;
}

function renderAlert() {
  const customer = selectedCustomer();
  const alert = document.getElementById("alert-card");
  const topFinding = customer.findings[0];
  const isHealthy = customer.band === "healthy";
  const isCritical = customer.band === "critical";
  alert.className = `sf-alert ${isHealthy ? "healthy" : ""} ${isCritical ? "critical" : ""}`;
  alert.innerHTML = `
    <div class="alert-icon">${isHealthy ? "OK" : "!"}</div>
    <div>
      <h2>${isHealthy ? "Customer health is within policy" : `${topFinding.severity.toUpperCase()} health drift detected`}</h2>
      <p>${isHealthy ? `${customer.name} has no critical findings. Agentforce completed ${customer.executed} autonomous actions and continues monitoring.` : `${topFinding.title}. ${topFinding.evidence} Agentforce pushed the finding to the right owner and applied configured guardrails.`}</p>
    </div>
    <button class="sf-button" type="button" data-alert-action="${customer.approvals ? "approvals" : "run-log"}">${customer.approvals ? `Review ${customer.approvals} Approvals` : "View Run Log"}</button>
  `;
}

function renderWorkflow() {
  const workflow = document.getElementById("workflow");
  workflow.innerHTML = workflowSteps.map(([title, text], index) => {
    const complete = index < state.activeStep;
    const active = index === state.activeStep && state.running;
    return `
      <article class="path-step ${complete ? "is-complete" : ""} ${active ? "is-active" : ""}">
        <span class="path-dot">${complete ? "OK" : index + 1}</span>
        <strong>${title}</strong>
        <p>${text}</p>
      </article>
    `;
  }).join("");

  document.getElementById("run-status").textContent = state.running
    ? `Running step ${Math.min(state.activeStep + 1, workflowSteps.length)} of ${workflowSteps.length}`
    : "Continuous health monitoring is active";
  const badge = document.getElementById("run-badge");
  badge.textContent = state.running ? "Running" : "Completed";
  badge.className = `sf-badge ${state.running ? "running" : "success"}`;
}

function renderAssistant() {
  const customer = selectedCustomer();
  const topFinding = customer.findings[0];
  document.getElementById("assistant-summary").textContent = customer.band === "healthy"
    ? `${customer.name} is healthy. Continue monitoring through configured channels.`
    : `${customer.name} needs attention before ${customer.businessMoment.toLowerCase()}.`;

  document.getElementById("assistant-next-best").innerHTML = `
    <article class="recommendation">
      <strong>Next Best Action</strong>
      <p>${topFinding ? topFinding.action : "No action required. Keep monitoring customer health signals."}</p>
    </article>
    <article class="recommendation">
      <strong>Why it matters</strong>
      <p>${customer.policy.definition}</p>
    </article>
  `;
}

function renderFindings() {
  const customer = selectedCustomer();
  const findings = document.getElementById("findings");
  findings.innerHTML = customer.findings.map((finding) => `
    <tr>
      <td>
        <span class="finding-title">${finding.title}</span>
        <span class="finding-evidence">${finding.evidence}</span>
        <span class="finding-evidence">${finding.category} / Confidence ${finding.confidence}</span>
      </td>
      <td><span class="severity-pill ${finding.severity}">${finding.severity}</span></td>
      <td>${finding.owner}</td>
      <td>${finding.action}</td>
    </tr>
  `).join("");
}

function renderChannels() {
  const customer = selectedCustomer();
  document.querySelectorAll("[data-channel]").forEach((button) => {
    button.classList.toggle("is-active", button.dataset.channel === state.channel);
  });
  document.getElementById("channel-output").textContent = customer.channels[state.channel];
  document.getElementById("post-slack-button").textContent = state.config.slack.mode === "live"
    ? "Post to Slack"
    : "Mock Slack Post";
}

function renderActions() {
  const customer = selectedCustomer();
  const actions = document.getElementById("actions");
  actions.innerHTML = customer.actions.map((action, index) => {
    const actionId = `${customer.id}-${index}`;
    const overriddenStatus = state.approvals[actionId];
    const status = overriddenStatus || action.status;
    return `
    <article class="approval-card">
      <div class="approval-top">
        <div>
          <h3>${action.title}</h3>
          <p>${action.type}</p>
        </div>
        <span class="action-pill ${status}">${status.replace("_", " ")}</span>
      </div>
      <div class="guardrail-list">
        ${action.guardrails.map((guardrail) => `<div class="guardrail">${guardrail}</div>`).join("")}
      </div>
      ${action.status === "approval_required" && !overriddenStatus ? `
        <div class="delivery-actions">
          <button class="sf-button" type="button" data-approval="${actionId}" data-status="approved">Approve</button>
          <button class="sf-button" type="button" data-approval="${actionId}" data-status="rejected">Reject</button>
        </div>
      ` : ""}
    </article>
  `;
  }).join("");
}

function renderPolicy() {
  const customer = selectedCustomer();
  const policy = document.getElementById("policy");
  policy.innerHTML = `
    <article class="policy-card">
      <h3>${customer.segment}</h3>
      <p>${customer.policy.definition}</p>
    </article>
    <article class="policy-card">
      <h3>Risk Weights</h3>
      <div class="weight-list">
        ${customer.policy.weights.map(([label, value]) => `
          <div class="weight-row">
            <span>${label}</span>
            <div class="weight-track"><div class="weight-fill" style="width: ${value}%"></div></div>
            <strong>${value}%</strong>
          </div>
        `).join("")}
      </div>
    </article>
    <article class="policy-card">
      <h3>Guardrail Policy</h3>
      <p>${customer.policy.guardrail}</p>
    </article>
  `;
}

function runAnimatedScan() {
  if (state.running) return;
  const button = document.getElementById("run-button");
  state.running = true;
  state.activeStep = 0;
  button.disabled = true;
  render();

  const interval = window.setInterval(() => {
    state.activeStep += 1;
    if (state.activeStep >= workflowSteps.length) {
      window.clearInterval(interval);
      state.running = false;
      button.disabled = false;
      state.activeStep = workflowSteps.length;
    }
    render();
  }, 520);
}

async function postJson(url, payload) {
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify(payload)
    });
    return await response.json();
  } catch (error) {
    return {
      ok: true,
      mode: "client-mock",
      message: "Captured locally because the localhost server is not running",
      error: error.message
    };
  }
}

async function loadConfig() {
  try {
    const response = await fetch("/api/config");
    if (!response.ok) return;
    state.config = await response.json();
  } catch (error) {
    state.config = state.config;
  }
}

function showToast(title, message) {
  const region = document.getElementById("toast-region");
  const toast = document.createElement("div");
  toast.className = "toast";
  toast.innerHTML = `
    <div class="toast-icon">i</div>
    <div>
      <strong>${title}</strong>
      <span>${message}</span>
    </div>
  `;
  region.appendChild(toast);
  window.setTimeout(() => {
    toast.remove();
  }, 4200);
}

function scrollToSelector(selector) {
  const element = document.querySelector(selector);
  if (element) {
    element.scrollIntoView({ behavior: "smooth", block: "start" });
  }
}

async function createTask(source) {
  const customer = selectedCustomer();
  const result = await postJson("/api/task/create", {
    account: customer.name,
    subject: source === "global" ? "Follow up on Customer Health workspace" : `Review ${customer.name} health findings`
  });
  showToast("Task Created", `${result.taskId || "TASK-MOCK"} was added for ${customer.name}.`);
}

async function toggleFollow() {
  const customer = selectedCustomer();
  state.following = !state.following;
  renderRecordHeader();
  await postJson("/api/follow/toggle", {
    account: customer.name,
    following: state.following
  });
  showToast(state.following ? "Following Account" : "Unfollowed Account", `${customer.name} follow state updated.`);
}

function primaryApprovalId(customer) {
  const approvalIndex = customer.actions.findIndex((action) => action.status === "approval_required");
  return `${customer.id}-${approvalIndex >= 0 ? approvalIndex : 0}`;
}

async function postSlackMessage() {
  const customer = selectedCustomer();
  const result = await postJson("/api/slack/post", {
    text: customer.channels.slack,
    account: customer.name,
    approvalId: primaryApprovalId(customer)
  });
  const mode = result.mode === "live" ? "posted to Slack" : "captured in mock mode";
  showToast("Slack Message", `${customer.name} alert ${mode} with Approve/Reject CTAs. Channel: #salesforce-health.`);
}

async function openGmailDraft() {
  const customer = selectedCustomer();
  const result = await postJson("/api/email/compose", {
    subject: `${customer.name} health drift detected - score ${customer.score}`,
    body: customer.channels.email,
    account: customer.name,
    approvalId: primaryApprovalId(customer)
  });
  const to = state.config.gmail?.to || "om.mishra206@gmail.com";
  if (result.mode === "live") {
    // Sent for real via the agent's SMTP relay — nothing left to open.
    showToast("Email Sent", `${customer.name} health alert sent to ${to} with Approve/Reject links.`);
    return;
  }
  if (result.composeUrl) {
    window.open(result.composeUrl, "_blank", "noopener,noreferrer");
  }
  showToast("Gmail Draft", `Draft prepared for ${to} with Approve/Reject links.`);
}

async function sendWebhookEvent() {
  const customer = selectedCustomer();
  const result = await postJson("/api/webhook/send", {
    payload: customer.channels.webhook
  });
  const mode = result.mode === "live" ? "delivered live" : "captured in mock mode";
  showToast("Webhook Event", `${customer.name} event ${mode}.`);
}

async function copyPayload() {
  const customer = selectedCustomer();
  const payload = customer.channels[state.channel];
  try {
    await navigator.clipboard.writeText(payload);
    showToast("Payload Copied", `${state.channel} payload copied to clipboard.`);
  } catch (error) {
    showToast("Payload Ready", "Clipboard was unavailable; select the text in Delivery Preview to copy it.");
  }
}

async function updateApproval(approvalId, status) {
  state.approvals[approvalId] = status;
  renderActions();
  await postJson("/api/approval/update", {
    approvalId,
    status
  });
  showToast("Approval Updated", `${approvalId} marked ${status}.`);
}

document.getElementById("run-button").addEventListener("click", runAnimatedScan);
document.getElementById("follow-button").addEventListener("click", toggleFollow);
document.getElementById("new-task-button").addEventListener("click", () => createTask("record"));
document.getElementById("global-action-button").addEventListener("click", () => createTask("global"));
document.getElementById("app-launcher-button").addEventListener("click", () => {
  showToast("App Launcher", "Customer Health, Service Console, Setup, and Reports are available.");
});
document.getElementById("help-button").addEventListener("click", () => {
  showToast("Help", "Presenter note: explain that this Salesforce workspace is for setup, audit, and approvals.");
});
document.getElementById("setup-button").addEventListener("click", () => {
  scrollToSelector("#policy");
  showToast("Setup", "Health Policy settings are in focus.");
});
document.getElementById("post-slack-button").addEventListener("click", postSlackMessage);
document.getElementById("send-email-button").addEventListener("click", openGmailDraft);
document.getElementById("send-webhook-button").addEventListener("click", sendWebhookEvent);
document.getElementById("copy-payload-button").addEventListener("click", copyPayload);

document.querySelectorAll("[data-channel]").forEach((button) => {
  button.addEventListener("click", () => {
    state.channel = button.dataset.channel;
    renderChannels();
  });
});

document.querySelectorAll("[data-nav]").forEach((link) => {
  link.addEventListener("click", (event) => {
    event.preventDefault();
    document.querySelectorAll("[data-nav]").forEach((item) => item.classList.remove("is-active"));
    link.classList.add("is-active");
    showToast("Navigation", `${link.dataset.nav} selected in the Salesforce app nav.`);
  });
});

document.querySelectorAll("[data-section]").forEach((link) => {
  link.addEventListener("click", (event) => {
    event.preventDefault();
    document.querySelectorAll("[data-section]").forEach((item) => item.classList.remove("is-active"));
    link.classList.add("is-active");
    showToast("Workspace Section", `${link.dataset.section} selected.`);
  });
});

document.addEventListener("click", (event) => {
  const alertButton = event.target.closest("[data-alert-action]");
  if (alertButton) {
    scrollToSelector(alertButton.dataset.alertAction === "approvals" ? "#actions" : "#workflow");
    showToast("Navigation", alertButton.textContent.trim());
  }

  const approvalButton = event.target.closest("[data-approval]");
  if (approvalButton) {
    updateApproval(approvalButton.dataset.approval, approvalButton.dataset.status);
  }
});

loadConfig().finally(render);
