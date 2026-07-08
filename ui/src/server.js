#!/usr/bin/env node
const fs = require("node:fs");
const http = require("node:http");
const https = require("node:https");
const path = require("node:path");
const { URL } = require("node:url");

const rootDir = path.resolve(__dirname, "..");
const outDir = path.join(rootDir, "out");
const defaultPort = 4173;

// Auto-load demo.env (export KEY="VALUE" lines) so the UI's live-send
// buttons work without remembering to `source demo.env` first — same
// pattern as the Python agent's _load_demo_env().
function loadDemoEnv() {
  const envPath = path.join(rootDir, "demo.env");
  if (!fs.existsSync(envPath)) return [];
  const loaded = [];
  const pattern = /^export\s+([A-Z_][A-Z0-9_]*)=["']?([^"'\n]*)["']?$/;
  for (const raw of fs.readFileSync(envPath, "utf8").split("\n")) {
    const match = pattern.exec(raw.trim());
    if (!match) continue;
    const [, key, value] = match;
    if (!process.env[key] && value && !value.includes("your-") && !value.includes("XXX")) {
      process.env[key] = value;
      loaded.push(key);
    }
  }
  return loaded;
}

const loadedEnvKeys = loadDemoEnv();

const slackChannelId = process.env.SLACK_CHANNEL_ID || "C0BFW4D38HY";
const slackWorkspace = "personal-olf6398";
const gmailTo = process.env.GMAIL_TO || "om.mishra206@gmail.com";

// The Python agent's REST API (agent.py --serve) already has a real SMTP
// sender and a real webhook dispatcher, tested and working. Rather than
// re-implement SMTP in Node (and put credentials in a second place), this
// UI server relays to it server-to-server — no browser secret exposure,
// no CORS concern since the call happens here, not from the page.
const AGENT_API_URL = process.env.AGENT_API_URL || "http://localhost:5001";

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml"
};

function parsePort(argv) {
  const portIndex = argv.indexOf("--port");
  if (portIndex >= 0 && argv[portIndex + 1]) {
    return Number(argv[portIndex + 1]);
  }
  return Number(process.env.PORT || defaultPort);
}

function sendJson(response, statusCode, payload) {
  response.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  response.end(JSON.stringify(payload, null, 2));
}

function externalBaseUrl(request) {
  if (process.env.PUBLIC_BASE_URL) {
    return process.env.PUBLIC_BASE_URL.replace(/\/$/, "");
  }
  return `http://${request.headers.host || `127.0.0.1:${defaultPort}`}`;
}

function buildApprovalLinks(request, payload = {}) {
  const baseUrl = externalBaseUrl(request);
  const approvalId = payload.approvalId || "health-approval-demo";
  const account = payload.account || "Acme Global Bank";

  const approveUrl = new URL("/approval", baseUrl);
  approveUrl.searchParams.set("approvalId", approvalId);
  approveUrl.searchParams.set("status", "approved");
  approveUrl.searchParams.set("account", account);

  const rejectUrl = new URL("/approval", baseUrl);
  rejectUrl.searchParams.set("approvalId", approvalId);
  rejectUrl.searchParams.set("status", "rejected");
  rejectUrl.searchParams.set("account", account);

  return {
    approveUrl: approveUrl.toString(),
    rejectUrl: rejectUrl.toString()
  };
}

function buildSlackBlocks(text, links) {
  return [
    {
      type: "section",
      text: {
        type: "mrkdwn",
        text
      }
    },
    {
      type: "actions",
      elements: [
        {
          type: "button",
          text: {
            type: "plain_text",
            text: "Approve"
          },
          style: "primary",
          url: links.approveUrl
        },
        {
          type: "button",
          text: {
            type: "plain_text",
            text: "Reject"
          },
          style: "danger",
          url: links.rejectUrl
        }
      ]
    }
  ];
}

function readBody(request) {
  return new Promise((resolve, reject) => {
    let body = "";
    request.on("data", (chunk) => {
      body += chunk;
      if (body.length > 1_000_000) {
        reject(new Error("Request body too large"));
        request.destroy();
      }
    });
    request.on("end", () => {
      if (!body) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(body));
      } catch (error) {
        reject(error);
      }
    });
    request.on("error", reject);
  });
}

function appendEvent(event) {
  fs.mkdirSync(outDir, { recursive: true });
  fs.appendFileSync(path.join(outDir, "live-demo-events.jsonl"), `${JSON.stringify({
    ...event,
    createdAt: new Date().toISOString()
  })}\n`);
}

function mockResponse(type, payload) {
  appendEvent({ type, mode: "mock", payload });
  return {
    ok: true,
    mode: "mock",
    message: `${type} captured in mock mode`,
    artifact: "out/live-demo-events.jsonl"
  };
}

function postViaIncomingWebhook(webhookUrl, text, links) {
  return fetch(webhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      text,
      blocks: buildSlackBlocks(text, links)
    })
  }).then(async (resp) => {
    const ok = resp.ok;
    appendEvent({ type: "slack.incomingWebhook", mode: "live", payload: { status: resp.status } });
    return {
      ok,
      mode: "live",
      message: ok ? "Posted to Slack" : `Slack webhook returned ${resp.status}`,
      slack: { status: resp.status }
    };
  });
}

function postToSlack(text, links) {
  // Prefer the already-configured Incoming Webhook (simplest, no OAuth scopes
  // or channel invite needed). Falls back to a Bot Token (chat.postMessage)
  // if that's what's configured instead. Mocks if neither is set.
  const webhookUrl = process.env.SLACK_WEBHOOK_URL;
  if (webhookUrl) {
    return postViaIncomingWebhook(webhookUrl, text, links);
  }

  const token = process.env.SLACK_BOT_TOKEN;
  if (!token) {
    return Promise.resolve(mockResponse("slack.postMessage", {
      workspace: slackWorkspace,
      channelId: slackChannelId,
      text,
      blocks: buildSlackBlocks(text, links),
      approvalLinks: links
    }));
  }

  const body = JSON.stringify({
    channel: slackChannelId,
    text,
    blocks: buildSlackBlocks(text, links)
  });

  const options = {
    hostname: "slack.com",
    path: "/api/chat.postMessage",
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json; charset=utf-8",
      "Content-Length": Buffer.byteLength(body)
    }
  };

  return new Promise((resolve, reject) => {
    const request = https.request(options, (response) => {
      let responseBody = "";
      response.on("data", (chunk) => {
        responseBody += chunk;
      });
      response.on("end", () => {
        try {
          const json = JSON.parse(responseBody);
          appendEvent({ type: "slack.postMessage", mode: "live", payload: json });
          resolve({
            ok: Boolean(json.ok),
            mode: "live",
            message: json.ok ? "Posted to Slack" : json.error || "Slack API returned an error",
            slack: json
          });
        } catch (error) {
          reject(error);
        }
      });
    });
    request.on("error", reject);
    request.write(body);
    request.end();
  });
}

function gmailComposeUrl(subject, body) {
  const url = new URL("https://mail.google.com/mail/");
  url.searchParams.set("view", "cm");
  url.searchParams.set("fs", "1");
  url.searchParams.set("to", gmailTo);
  url.searchParams.set("su", subject);
  url.searchParams.set("body", body);
  return url.toString();
}

function approvalConfirmationPage({ approvalId, status, account }) {
  const safeStatus = status === "approved" ? "Approved" : "Rejected";
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${safeStatus} - Customer Health Agent</title>
    <style>
      body { margin: 0; background: #f3f3f3; color: #181818; font-family: Arial, Helvetica, sans-serif; }
      main { max-width: 720px; margin: 64px auto; background: #fff; border: 1px solid #dddbda; border-radius: 4px; box-shadow: 0 2px 4px rgba(0,0,0,.12); padding: 28px; }
      .badge { display: inline-flex; padding: 4px 10px; border-radius: 999px; background: ${status === "approved" ? "#acf3c3" : "#feded8"}; color: ${status === "approved" ? "#2e844a" : "#ba0517"}; font-weight: 700; }
      h1 { margin: 14px 0 8px; font-size: 24px; }
      p { line-height: 1.5; color: #444; }
      a { display: inline-flex; margin-top: 16px; min-height: 32px; align-items: center; border: 1px solid #0176d3; border-radius: 4px; padding: 0 12px; color: #0176d3; text-decoration: none; font-weight: 700; }
    </style>
  </head>
  <body>
    <main>
      <span class="badge">${safeStatus}</span>
      <h1>${account} approval updated</h1>
      <p>Approval <strong>${approvalId}</strong> was marked <strong>${status}</strong>. This was written to the local demo ledger at <code>out/live-demo-events.jsonl</code>.</p>
      <a href="/">Return to Customer Health workspace</a>
    </main>
  </body>
</html>`;
}

function handleApprovalLink(request, response, url) {
  const approvalId = url.searchParams.get("approvalId") || "health-approval-demo";
  const status = url.searchParams.get("status") === "rejected" ? "rejected" : "approved";
  const account = url.searchParams.get("account") || "Acme Global Bank";
  appendEvent({
    type: "salesforce.approval.link",
    mode: "mock",
    payload: {
      approvalId,
      status,
      account
    }
  });
  response.writeHead(200, {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store"
  });
  response.end(approvalConfirmationPage({ approvalId, status, account }));
}

// Relays to the Python agent's /live/email (real SMTP send via smtplib).
// Returns null if the agent API isn't reachable or isn't configured with
// SMTP credentials — caller falls back to the Gmail-compose-draft path.
async function sendEmailLive(subject, message) {
  try {
    const resp = await fetch(`${AGENT_API_URL}/live/email`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(8000),
      body: JSON.stringify({ subject, message })
    });
    if (resp.status === 424) return null; // agent up but SMTP_* not configured
    const json = await resp.json();
    return { ok: resp.ok && json.status === "sent" };
  } catch {
    return null; // agent not running — not an error, just fall back
  }
}

// Relays to the Python agent's /live/webhook (real outbound POST). Returns
// null if the agent API isn't reachable or WEBHOOK_URL isn't configured.
async function sendWebhookLive(event) {
  try {
    const resp = await fetch(`${AGENT_API_URL}/live/webhook`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(8000),
      body: JSON.stringify({ event })
    });
    if (resp.status === 424) return null; // agent up but WEBHOOK_URL not configured
    const json = await resp.json();
    return { ok: resp.ok && json.status === "sent" };
  } catch {
    return null;
  }
}

async function handleApi(request, response, pathname) {
  if (request.method === "GET" && pathname === "/api/config") {
    sendJson(response, 200, {
      ok: true,
      slack: {
        workspace: slackWorkspace,
        channelId: slackChannelId,
        channelUrl: `https://${slackWorkspace}.slack.com/archives/${slackChannelId}`,
        mode: (process.env.SLACK_WEBHOOK_URL || process.env.SLACK_BOT_TOKEN) ? "live" : "mock"
      },
      gmail: {
        to: gmailTo,
        mode: "compose"
      }
    });
    return;
  }

  if (request.method !== "POST") {
    sendJson(response, 405, { ok: false, message: "Method not allowed" });
    return;
  }

  const body = await readBody(request);

  if (pathname === "/api/slack/post") {
    const links = buildApprovalLinks(request, body);
    const result = await postToSlack(body.text || "Customer Health Agent test message", links);
    sendJson(response, result.ok ? 200 : 502, {
      ...result,
      approvalLinks: links
    });
    return;
  }

  if (pathname === "/api/email/compose") {
    const subject = body.subject || "Salesforce Customer Health Alert";
    const links = buildApprovalLinks(request, body);
    const message = [
      body.body || "Customer Health Agent generated a health alert.",
      "",
      "Approval actions:",
      `Approve: ${links.approveUrl}`,
      `Reject: ${links.rejectUrl}`
    ].join("\n");

    const live = await sendEmailLive(subject, message);
    if (live && live.ok) {
      appendEvent({ type: "email.sent", mode: "live", payload: { to: gmailTo, subject } });
      sendJson(response, 200, { ok: true, mode: "live", message: `Email sent to ${gmailTo}` });
      return;
    }

    // Fall back to a real Gmail compose draft — no SMTP relay reachable.
    const result = mockResponse("gmail.compose", {
      to: gmailTo,
      subject,
      body: message,
      approvalLinks: links
    });
    sendJson(response, 200, {
      ...result,
      approvalLinks: links,
      composeUrl: gmailComposeUrl(subject, message)
    });
    return;
  }

  if (pathname === "/api/webhook/send") {
    const raw = body.payload || "{}";
    let event;
    try {
      event = JSON.parse(raw);
    } catch {
      event = { raw };
    }

    const live = await sendWebhookLive(event);
    if (live && live.ok) {
      appendEvent({ type: "webhook.sent", mode: "live", payload: event });
      sendJson(response, 200, { ok: true, mode: "live", message: "Webhook event sent" });
      return;
    }

    const result = mockResponse("webhook.send", event);
    sendJson(response, 200, {
      ...result,
      message: "Agent API not reachable on :5001, or WEBHOOK_URL not configured — captured in mock mode"
    });
    return;
  }

  if (pathname === "/api/task/create") {
    const taskId = `TASK-${Date.now().toString().slice(-6)}`;
    const result = mockResponse("salesforce.task.create", {
      taskId,
      subject: body.subject || "Review Customer Health finding",
      account: body.account || "Selected account"
    });
    sendJson(response, 200, { ...result, taskId });
    return;
  }

  if (pathname === "/api/approval/update") {
    const result = mockResponse("salesforce.approval.update", {
      approvalId: body.approvalId || "approval-demo",
      status: body.status || "approved"
    });
    sendJson(response, 200, result);
    return;
  }

  if (pathname === "/api/follow/toggle") {
    const result = mockResponse("salesforce.follow.toggle", {
      account: body.account || "Selected account",
      following: Boolean(body.following)
    });
    sendJson(response, 200, result);
    return;
  }

  sendJson(response, 404, { ok: false, message: "API route not found" });
}

function serveStatic(request, response, pathname) {
  const requestedPath = pathname === "/" ? "/index.html" : pathname;
  const filePath = path.normalize(path.join(rootDir, requestedPath));

  if (!filePath.startsWith(rootDir)) {
    response.writeHead(403);
    response.end("Forbidden");
    return;
  }

  fs.readFile(filePath, (error, data) => {
    if (error) {
      response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      response.end("Not found");
      return;
    }

    const ext = path.extname(filePath);
    response.writeHead(200, {
      "Content-Type": mimeTypes[ext] || "application/octet-stream",
      "Cache-Control": "no-store"
    });
    response.end(data);
  });
}

function createServer() {
  return http.createServer(async (request, response) => {
    const url = new URL(request.url, `http://${request.headers.host || "localhost"}`);
    try {
      if (url.pathname === "/approval") {
        handleApprovalLink(request, response, url);
        return;
      }
      if (url.pathname.startsWith("/api/")) {
        await handleApi(request, response, url.pathname);
        return;
      }
      serveStatic(request, response, decodeURIComponent(url.pathname));
    } catch (error) {
      sendJson(response, 500, {
        ok: false,
        message: error.message
      });
    }
  });
}

if (require.main === module) {
  const port = parsePort(process.argv.slice(2));
  createServer().listen(port, "127.0.0.1", () => {
    console.log(`Salesforce Customer Health Agent running at http://127.0.0.1:${port}`);
    if (loadedEnvKeys.length) console.log(`Loaded from demo.env: ${loadedEnvKeys.join(", ")}`);
    console.log(`Slack: ${(process.env.SLACK_WEBHOOK_URL || process.env.SLACK_BOT_TOKEN) ? "LIVE — will post for real" : "mock mode (set SLACK_WEBHOOK_URL in demo.env to go live)"}`);
    console.log(`Gmail: compose window opens addressed to ${gmailTo} — click Send in Gmail to make it real`);
  });
}

module.exports = { createServer };
