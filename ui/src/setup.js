/* Customer Health Agent — admin Setup page behavior.
   Test-delivery for Slack / Email / Webhook hits the same live backend the
   workspace uses (/api/slack/post, /api/email/compose, /api/webhook/send),
   so "Test delivery" genuinely sends. Other channels simulate (no real
   endpoint wired) and say so. */

// ---- Channel catalog (from the verified design spec) ----
const CHANNELS = [
  { id: "slack",   name: "Slack",                 color: "#4a154b", type: "native",     live: true,  cfg: [["Channel / Message Destination ID", "text", "#salesforce-health"], ["Named Credential", "select", ["Slack_Health_Bot"]]] },
  { id: "email",   name: "Email",                 color: "#e8710a", type: "native",     live: true,  cfg: [["Recipients", "text", "admin@acme.com, ciso@acme.com"], ["Org-Wide Address", "select", ["no-reply@acme.com"]]] },
  { id: "notif",   name: "Custom Notifications",  color: "#0176d3", type: "native",     live: false, cfg: [["Notification type", "select", ["Health_Alert"]], ["Recipients", "text", "System Admin (role)"]] },
  { id: "webhook", name: "Webhook (generic)",     color: "#2e844a", type: "credential", live: true,  cfg: [["Endpoint URL", "text", "https://webhook.site/…"], ["Named Credential", "select", ["Generic_Webhook_Cred"]], ["Method", "select", ["POST"]]] },
  { id: "teams",   name: "Microsoft Teams",       color: "#4b53bc", type: "credential", live: false, cfg: [["Incoming webhook URL", "text", "https://acme.webhook.office.com/…"], ["Named Credential", "select", ["Teams_Cred"]]] },
  { id: "pager",   name: "PagerDuty",             color: "#06ac38", type: "native",     live: false, cfg: [["Routing / integration key", "text", "R0ABC…"], ["Page on", "select", ["Critical only", "High + Critical"]]] },
  { id: "snow",    name: "ServiceNow (ITSM)",     color: "#62d84e", type: "appexchange", live: false, cfg: [["Instance URL", "text", "https://acme.service-now.com"], ["Named Credential", "select", ["ServiceNow_Cred"]], ["Target table", "select", ["incident"]]] },
  { id: "jira",    name: "Jira",                  color: "#2684ff", type: "appexchange", live: false, cfg: [["Project key", "text", "OPS"], ["Named Credential", "select", ["Jira_Cred"]], ["Issue type", "select", ["Bug", "Task"]]] },
  { id: "siem",    name: "SIEM (Splunk/Datadog)", color: "#65707e", type: "pull",       live: false, pull: true },
  { id: "bridge",  name: "AWS EventBridge",       color: "#ff9900", type: "relay",      live: false, cfg: [["AWS account ID", "text", "123456789012"], ["Region", "select", ["us-east-1", "eu-west-1"]], ["Platform Event channel", "select", ["Health_Finding__e"]]] },
  { id: "sms",     name: "SMS / WhatsApp",        color: "#00a1e0", type: "native",     live: false, cfg: [["From number", "text", "+1…"], ["Recipients", "text", "+1…"]] },
  { id: "pe",      name: "Platform Event (bus)",  color: "#032d60", type: "native",     live: false, cfg: [["Event object", "select", ["Health_Finding__e"]]] },
];
const TYPE_LABEL = { native: "Native", credential: "Named Credential", appexchange: "AppExchange", relay: "Event Relay", pull: "Pull-based" };
const DEFAULT_ON = ["slack", "email", "webhook"];

// ---- Routing matrix model ----
const CATEGORIES = ["Security", "Config Hygiene", "Performance & Debt", "Unused Resources"];
const SEVERITIES = ["Info", "Low", "Medium", "High", "Critical"];
const PRESETS = {
  sensible: {
    "Security|Critical": ["pager", "slack", "email"], "Security|High": ["slack", "email"], "Security|Medium": ["slack"],
    "Config Hygiene|High": ["slack"], "Config Hygiene|Medium": ["slack"],
    "Performance & Debt|High": ["jira", "slack"], "Performance & Debt|Medium": ["email"],
    "Unused Resources|Medium": ["email"], "Unused Resources|Low": ["email"],
  },
  "security-first": {
    "Security|Critical": ["pager", "slack", "email", "webhook"], "Security|High": ["pager", "slack", "email"],
    "Security|Medium": ["slack", "email"], "Security|Low": ["email"],
    "Config Hygiene|High": ["slack", "email"], "Config Hygiene|Medium": ["slack"],
    "Performance & Debt|High": ["slack"], "Unused Resources|Medium": ["email"],
  },
  minimal: {
    "Security|Critical": ["slack"], "Config Hygiene|Critical": ["slack"],
    "Performance & Debt|Critical": ["slack"], "Unused Resources|Critical": ["slack"],
  },
};

const state = {
  channels: Object.fromEntries(CHANNELS.map((c) => [c.id, DEFAULT_ON.includes(c.id)])),
  routing: JSON.parse(JSON.stringify(PRESETS.sensible)),
  active: false,
};

// ---------- render: channel cards ----------
function renderChannels() {
  const grid = document.getElementById("channel-grid");
  grid.innerHTML = CHANNELS.map((c) => {
    const on = state.channels[c.id];
    const cfgHtml = c.pull
      ? `<div class="chan-cfg"><span class="help">Pull-based — your SIEM ingests via the Event Monitoring / EventLogFile API. Requires Shield.</span><button class="btn small" type="button" data-copy>Copy Event Monitoring endpoint</button></div>`
      : `<div class="chan-cfg">
          ${(c.cfg || []).map(([label, kind, opt]) => kind === "select"
            ? `<div class="field"><label>${label}</label><select>${opt.map((o) => `<option>${o}</option>`).join("")}</select></div>`
            : `<div class="field"><label>${label}</label><input type="text" placeholder="${opt}" value="${opt}"></div>`).join("")}
          <div class="test-row">
            <button class="btn small" type="button" data-test="${c.id}">Test delivery</button>
            ${c.live ? '<span class="live-tag">● wired live</span>' : '<span class="sim-tag">simulated</span>'}
          </div>
        </div>`;
    return `
      <div class="chan ${on ? "on" : ""}" data-chan="${c.id}">
        <div class="chan-head">
          <span class="chan-ico" style="background:${c.color}">${c.name.slice(0, 2).toUpperCase()}</span>
          <span class="cn">${c.name}</span>
          <label class="toggle"><input type="checkbox" data-toggle="${c.id}" ${on ? "checked" : ""}><span class="track"></span></label>
        </div>
        <div class="chan-sub"><span class="chip ${c.type}">${TYPE_LABEL[c.type]}</span></div>
        ${cfgHtml}
      </div>`;
  }).join("");

  grid.querySelectorAll("[data-toggle]").forEach((el) =>
    el.addEventListener("change", () => { state.channels[el.dataset.toggle] = el.checked; renderChannels(); renderMatrix(); updateChecks(); }));
  grid.querySelectorAll("[data-test]").forEach((el) =>
    el.addEventListener("click", () => testDelivery(el.dataset.test)));
  grid.querySelectorAll("[data-copy]").forEach((el) =>
    el.addEventListener("click", () => toast("Endpoint copied", "/services/data/vXX.X/sobjects/EventLogFile", "success")));
}

// ---------- render: routing matrix ----------
function renderMatrix() {
  const enabledIds = CHANNELS.filter((c) => state.channels[c.id]).map((c) => c.id);
  const name = (id) => (CHANNELS.find((c) => c.id === id) || {}).name || id;
  const table = document.getElementById("matrix");
  table.innerHTML = `
    <thead><tr><th>Category ╲ Severity</th>${SEVERITIES.map((s) => `<th>${s}</th>`).join("")}</tr></thead>
    <tbody>
      ${CATEGORIES.map((cat) => `<tr><td>${cat}</td>${SEVERITIES.map((sev) => {
        const key = `${cat}|${sev}`;
        const chans = (state.routing[key] || []).filter((id) => state.channels[id]);
        const inner = chans.length
          ? chans.map((id) => `<span class="route-chip">${name(id)}</span>`).join("")
          : "—";
        return `<td class="cell ${chans.length ? "" : "empty"}" data-key="${key}">${inner}</td>`;
      }).join("")}</tr>`).join("")}
    </tbody>`;

  table.querySelectorAll("td.cell").forEach((td) =>
    td.addEventListener("click", () => openCellPicker(td.dataset.key, enabledIds)));
}

function openCellPicker(key, enabledIds) {
  if (!enabledIds.length) { toast("No channels enabled", "Turn on a delivery channel first.", "error"); return; }
  const current = new Set(state.routing[key] || []);
  const name = (id) => (CHANNELS.find((c) => c.id === id) || {}).name || id;
  const picked = [];
  // lightweight picker via sequential prompt-free toggling: build a small inline dialog
  const menu = document.createElement("div");
  menu.className = "cfg-card";
  menu.style.cssText = "position:fixed;z-index:60;box-shadow:0 8px 24px rgba(0,0,0,.25);padding:10px;max-width:260px";
  menu.innerHTML = `<div style="font-weight:700;margin-bottom:6px">${key.replace("|", " · ")}</div>
    <div class="opt-group" style="flex-direction:column;align-items:stretch">
    ${enabledIds.map((id) => `<label><input type="checkbox" value="${id}" ${current.has(id) ? "checked" : ""}> ${name(id)}</label>`).join("")}
    </div>
    <div style="display:flex;gap:6px;margin-top:8px;justify-content:flex-end">
      <button class="btn small" data-cancel>Cancel</button><button class="btn small brand" data-ok>Apply</button></div>`;
  document.body.appendChild(menu);
  const ev = window.event;
  const x = Math.min((ev && ev.clientX) || 200, window.innerWidth - 280);
  const y = Math.min((ev && ev.clientY) || 200, window.innerHeight - 220);
  menu.style.left = x + "px"; menu.style.top = y + "px";
  const close = () => menu.remove();
  menu.querySelector("[data-cancel]").onclick = close;
  menu.querySelector("[data-ok]").onclick = () => {
    state.routing[key] = [...menu.querySelectorAll("input:checked")].map((i) => i.value);
    close(); renderMatrix(); updateChecks();
  };
}

// ---------- test delivery (live for slack/email/webhook) ----------
async function testDelivery(id) {
  const ch = CHANNELS.find((c) => c.id === id);
  const sample = `🧪 Test from Customer Health Agent Setup — Acme Global Bank, health 28/100. Critical: MFA coverage 82% vs 98% target.`;
  if (!ch.live) { toast(`${ch.name} test (simulated)`, "No live endpoint wired for this channel in the prototype — config captured.", "success"); return; }
  toast(`Sending test to ${ch.name}…`, "Contacting the live backend.", null);
  try {
    let res;
    if (id === "slack") res = await postJson("/api/slack/post", { text: sample });
    else if (id === "email") res = await postJson("/api/email/compose", { subject: "Customer Health Agent — test delivery", body: sample });
    else if (id === "webhook") res = await postJson("/api/webhook/send", { payload: JSON.stringify({ eventType: "health.test", org: "Acme Global Bank", score: 28, severity: "critical" }) });
    const live = res && res.mode === "live";
    toast(`${ch.name} — ${live ? "delivered live ✓" : "captured (mock)"}`,
      live ? "Check the channel — a real test finding just arrived." : "Backend reachable but running in mock mode.",
      live ? "success" : null);
  } catch (e) {
    toast(`${ch.name} test failed`, "Couldn't reach the backend on :5001 — start the agent API and retry.", "error");
  }
}

async function postJson(url, payload) {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
  return r.json();
}

// ---------- validation / completion checks ----------
function sectionValid() {
  const domains = [...document.querySelectorAll('[data-group="domains"] input:checked')].length;
  const anyChannel = Object.values(state.channels).some(Boolean);
  const agent = document.getElementById("agent-select").value;
  const runas = document.getElementById("runas").value.trim();
  return {
    enable: !!agent && !!runas,
    scope: domains > 0,
    cadence: true,
    channels: anyChannel,
    routing: Object.values(state.routing).some((a) => (a || []).some((id) => state.channels[id])),
    guardrails: true,
  };
}
function updateChecks() {
  const v = sectionValid();
  document.querySelectorAll("[data-check]").forEach((el) => el.classList.toggle("done", !!v[el.dataset.check]));
  const ok = v.enable && v.scope && v.channels && v.routing;
  document.getElementById("btn-activate").disabled = !ok;
  document.getElementById("btn-activate-2").disabled = !ok;
  return v;
}

// ---------- toast ----------
function toast(title, msg, kind) {
  const region = document.getElementById("toast-region");
  const t = document.createElement("div");
  t.className = "toast" + (kind ? " " + kind : "");
  t.innerHTML = `<div><strong>${title}</strong><br><span style="font-weight:400">${msg || ""}</span></div>`;
  region.appendChild(t);
  setTimeout(() => t.remove(), 4200);
}

// ---------- save / activate ----------
function save() { toast("Configuration saved", "Stored to Custom Metadata (draft) — agent not yet activated.", "success"); document.getElementById("footer-meta").textContent = "Saved just now · not yet activated"; }
function activate() {
  const v = updateChecks();
  const missing = [];
  if (!v.enable) missing.push(["Agent Enablement", "#sec-enable"]);
  if (!v.scope) missing.push(["Monitoring Scope", "#sec-scope"]);
  if (!v.channels) missing.push(["at least one Delivery Channel", "#sec-channels"]);
  if (!v.routing) missing.push(["at least one Event Routing rule", "#sec-routing"]);
  if (missing.length) {
    toast("Can't activate yet", "Missing: " + missing.map((m) => m[0]).join(", "), "error");
    document.querySelector(missing[0][1]).scrollIntoView({ behavior: "smooth", block: "start" });
    return;
  }
  state.active = true;
  const env = document.getElementById("env").value;
  const pill = document.getElementById("status-pill");
  pill.className = "status-pill " + (env === "sandbox" ? "dryrun" : "active");
  pill.textContent = env === "sandbox" ? "Active · Dry-run" : "Active";
  const freq = document.getElementById("freq").value;
  const time = document.getElementById("runtime").value;
  document.getElementById("footer-meta").textContent = `Activated · scheduled job created (Setup → Scheduled Jobs) · next run ${freq} at ${time}`;
  toast("Customer Health Agent activated ✓", `Scheduled Flow provisioned — first run ${freq} at ${time}.`, "success");
}

// ---------- wiring ----------
function wire() {
  renderChannels();
  renderMatrix();
  updateChecks();

  // env dry-run note
  document.getElementById("env").addEventListener("change", (e) =>
    document.getElementById("dryrun-note").style.display = e.target.value === "sandbox" ? "flex" : "none");

  // cadence engine toggle
  document.querySelectorAll('input[name="engine"]').forEach((r) => r.addEventListener("change", () => {
    const apex = document.querySelector('input[name="engine"]:checked').value === "apex";
    document.getElementById("freq-apex").style.display = apex ? "flex" : "none";
    document.getElementById("freq-flow").style.display = apex ? "none" : "flex";
  }));

  // tier caption
  const tierCaps = {
    recommend: "Recommend-only: the agent explains the finding and stops. A human acts.",
    approve: "Approve-then-act: the agent proposes; a named human approves before anything changes.",
    auto: "Auto-remediate: the agent fixes it and logs it — only for allow-listed, reversible actions.",
  };
  document.querySelectorAll('input[name="tier"]').forEach((r) => r.addEventListener("change", () =>
    document.getElementById("tier-caption").textContent = tierCaps[document.querySelector('input[name="tier"]:checked').value]));

  // preset switch
  document.getElementById("preset").addEventListener("change", (e) => {
    state.routing = JSON.parse(JSON.stringify(PRESETS[e.target.value] || {}));
    renderMatrix(); updateChecks();
    toast("Preset applied", e.target.selectedOptions[0].text, "success");
  });

  // revalidate on core field changes
  ["agent-select", "runas"].forEach((id) => document.getElementById(id).addEventListener("input", updateChecks));
  document.querySelectorAll('[data-group="domains"] input').forEach((el) => el.addEventListener("change", updateChecks));

  // buttons
  document.getElementById("btn-save").onclick = save;
  document.getElementById("btn-save-2").onclick = save;
  document.getElementById("btn-activate").onclick = activate;
  document.getElementById("btn-activate-2").onclick = activate;
  document.getElementById("btn-test-run").onclick = () => toast("Dry-run started", "One monitoring cycle running against mock data — findings logged, not delivered.", "success");

  // nav highlight
  const links = [...document.querySelectorAll(".setup-nav a")];
  window.addEventListener("scroll", () => {
    let cur = links[0];
    for (const a of links) {
      const el = document.querySelector(a.getAttribute("href"));
      if (el && el.getBoundingClientRect().top < 120) cur = a;
    }
    links.forEach((a) => a.classList.toggle("is-active", a === cur));
  }, { passive: true });
}

wire();
