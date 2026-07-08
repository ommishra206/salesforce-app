# Customer Health Agent — Native Salesforce Build & Deploy Playbook

Target org user: `om.mishra206@gmail.com`. CLI binary: `sf`. Everything below is grounded in the Verified Fact Sheet; confidence tags and source URLs are carried through for load-bearing claims.

---

## 1. FEASIBILITY VERDICT

**Verdict: The org can run Agentforce ONLY if it is the "new" Developer Edition (with Agentforce + Data 360), launched March 2025. A legacy/pre-2025 gmail DE will almost certainly lack the Agentforce/Einstein toggles. Safe path: sign up fresh.** (HIGH)

**Signup / enablement path (exact):**
1. Sign up fresh at **https://developer.salesforce.com/signup** (redirects to the free-trial/developer page titled "…with Agentforce and Data 360"). This is the non-expiring DE. Do NOT use `sfdc.co/freetrial-platform` — that's the 30-day platform trial that expires. (HIGH — developer.salesforce.com/blogs/2025/03/introducing-the-new-salesforce-developer-edition-now-with-agentforce-and-data-cloud)
2. Enable in this order (Setup → Quick Find):
   - **Data Cloud Setup** → turn on (auto-provisioned in the new DE; Trust Layer depends on it).
   - **Einstein Setup** → "Turn on Einstein."
   - **Agents** (Agent Studio) → toggle **Agentforce** on; enable the default agent. Newer UI variant: **Salesforce Go** → search "Agentforce Studio" → Get Started → Turn On, then reload. Label drift between releases is the only uncertainty. (MED-HIGH — developer.salesforce.com/docs/ai/agentforce/guide/org-setup.html)
3. Limits to expect: same as legacy DE **plus 150 LLM generation requests/hour**; org terminates after **45 days of inactivity** (does NOT otherwise expire). (HIGH — help.salesforce.com/s/articleView?id=xcloud.overview_developer_edition_agentforce_datacloud.htm)

**Honest fallback if Agentforce toggles never appear:** The entire native package below still works without Agentforce. Because the health scan is exposed as an **`@InvocableMethod`**, you drive it from an **Autolaunched Flow** or **Screen Flow** (Flow invokes invocable Apex natively — no Einstein needed), with **Scheduled Apex** for cadence. Same invocable Apex powers either an Agentforce Action OR a Flow, so the agent layer is swappable. (HIGH — core platform)

---

## 2. PACKAGE MANIFEST

Project: `sf project generate --name customer-health` → package dir `force-app/main/default/`. Set `sourceApiVersion` in `sfdx-project.json` to your org's API version (use **66.0** if you intend to also deploy agent bundle metadata later; otherwise 64.0/65.0 is fine for everything in this section).

| # | Component | API Name | Folder path (under `force-app/main/default/`) | Purpose |
|---|-----------|----------|-----------------------------------------------|---------|
| 1 | Apex service | `HealthScanService` | `classes/HealthScanService.cls` + `.cls-meta.xml` | Mock health scan + scoring engine. Mirrors the Python model: 4 weighted categories (security .40, performance .25, technical_debt .20, unused_resources .15), grade A≥90 / B≥75 / C≥60 / D≥40 / F<40, status CRITICAL when ≥3 criticals. Returns the 3 personas: GreenField 100/A/HEALTHY, RedAlert 10.2/F/CRITICAL, BigCo 40.9/D/AT_RISK. |
| 2 | Apex invocable wrapper | `HealthScanAction` | `classes/HealthScanAction.cls` + `.cls-meta.xml` | `@InvocableMethod(label='Run Customer Health Scan' description='…' category='Customer Health' callout=true)`. Inner `Request` class (`@InvocableVariable Id accountId` / or `String orgPersona`) and `Result` class (`Integer score`, `String grade`, `String status`, `String summary`). Bulkified: output list size/order matches input. This is the single asset both Agentforce and Flow call. |
| 3 | Apex delivery | `HealthAlertDispatcher` | `classes/HealthAlertDispatcher.cls` + `.cls-meta.xml` | Fires **Custom Notification** (`Messaging.CustomNotification` → `setNotificationTypeId/setTitle/setBody/setTargetId/send(Set<String>)`) and **Email** (`Messaging.SingleEmailMessage` + `Messaging.sendEmail(...)`). Enqueues `SlackNotifier` for the callout. |
| 4 | Apex Slack callout | `SlackNotifier` | `classes/SlackNotifier.cls` + `.cls-meta.xml` | `implements Queueable, Database.AllowsCallouts`. POSTs `{"text":"…"}` to `callout:Slack_Webhook/<path>`. Queueable because synchronous callouts aren't allowed from scheduled context and delivery is decoupled from scoring. |
| 5 | Schedulable | `HealthScanSchedule` | `classes/HealthScanSchedule.cls` + `.cls-meta.xml` | `implements Schedulable`; `execute()` runs the scan and enqueues `SlackNotifier`. Cadence via `System.schedule('Daily Health Scan','0 0 6 * * ?', new HealthScanSchedule())`. |
| 6 | Test class | `HealthScanServiceTest` | `classes/HealthScanServiceTest.cls` + `.cls-meta.xml` | Asserts the 3 persona scores/grades; wraps callouts in `Test.setMock(HttpCalloutMock…)`; `Test.startTest/stopTest` around the schedulable. Needed to clear the 75% coverage bar for any later managed/prod deploy. |
| 7 | LWC config UI | `healthAdmin` | `lwc/healthAdmin/healthAdmin.js`, `.html`, `.js-meta.xml` | Admin/config console: run-scan button, persona picker, score/grade/status display, delivery-channel toggles. `js-meta.xml`: `isExposed=true`, targets `lightning__AppPage` + `lightning__Tab`. Calls `HealthScanAction`/`HealthScanService` via `@AuraEnabled` (add a thin `@AuraEnabled` method on the service if you want cacheable wire access). |
| 8 | FlexiPage | `Customer_Health_Home` | `flexipages/Customer_Health_Home.flexipage-meta.xml` | Lightning App Page hosting `c:healthAdmin` (template `flexipage:appHomeTemplate`, `type=AppPage`). |
| 9 | Custom Tab | `Customer_Health` | `tabs/Customer_Health.tab-meta.xml` | Points at the FlexiPage (`<flexiPage>Customer_Health_Home</flexiPage>`). |
| 10 | Lightning App | `Customer_Health` | `applications/Customer_Health.app-meta.xml` | `uiType=Lightning`, `navType=Standard`, `formFactors=Large`, `<tabs>Customer_Health</tabs>`. |
| 11 | Permission Set | `Customer_Health_Admin` | `permissionsets/Customer_Health_Admin.permissionset-meta.xml` | Grants Apex class access, `tabSettings` (tab Visible), `applicationVisibilities` (app visible), and **External Credential Principal Access** for the Slack principal (callout throws without it). |
| 12 | Custom Notification Type | `Customer_Health_Alert` | `notificationtypes/Customer_Health_Alert.notiftype-meta.xml` (metadata type `CustomNotificationType`) | The bell/mobile notification channel the Apex references by `DeveloperName`. Deployable as metadata OR clickops (see §3). |
| 13 | External Credential | `Slack_Webhook_Ext_Cred` | `externalCredentials/Slack_Webhook_Ext_Cred.externalCredential-meta.xml` | Auth Protocol = **No Authentication**, one principal (e.g. `SlackWebhook`). |
| 14 | Named Credential | `Slack_Webhook` | `namedCredentials/Slack_Webhook.namedCredential-meta.xml` | URL `https://hooks.slack.com`, links the External Credential, **Generate Authorization Header = unchecked** (Slack rejects an unexpected `Authorization` header). Removes need for a Remote Site Setting. |
| 15 | (Optional) Custom Metadata | `Health_Config__mdt` | `objects/Health_Config__mdt/…` + records in `customMetadata/` | Admin-tunable config (thresholds, recipient email, which channels fire) so the UI/config isn't hardcoded. Optional for a demo. |

**Deploy-order dependency:** Apex, LWC, and the Named/External Credential must exist before the FlexiPage/Tab/App/PermissionSet that reference them; the Tab must exist before the App and PermissionSet. A single `sf project deploy start --source-dir force-app` resolves ordering within one deploy automatically.

**Apex API/method names to use (all CONFIRMED HIGH):**
- Custom Notification: `Messaging.CustomNotification` → `setNotificationTypeId(String)`, `setTitle`, `setBody`, `setTargetId`, `setSenderId`, `send(Set<String>)` (≤500 recipients). Query the type: `SELECT Id FROM CustomNotificationType WHERE DeveloperName='Customer_Health_Alert' LIMIT 1`.
- Email: `Messaging.SingleEmailMessage` → `setToAddresses(List<String>)`, `setSubject`, `setPlainTextBody`, `setHtmlBody`, `setTargetObjectId`, `setOrgWideEmailAddressId`, `setSaveAsActivity` (on base `Messaging.Email`); send via `Messaging.sendEmail(new List<Messaging.SingleEmailMessage>{m})` → `Messaging.SendEmailResult[]`.
- Slack: endpoint `callout:Slack_Webhook/services/T000/B000/XXXX` (webhook secret lives in the path).
- Cron: 7 fields `Sec Min Hr DoM Month DoW [Year]`; `0 0 6 * * ?` = daily 06:00 org time.

---

## 3. EXACT DEPLOY COMMANDS

```bash
# 0. Install CLI (no Java/JDK needed; Node Active LTS only)
npm install @salesforce/cli --global
sf --version

# 1. Authorize the dev org (browser; sign in as om.mishra206@gmail.com → Allow)
sf org login web --alias devorg --set-default
#   (Standard DE logs in at login.salesforce.com by default — no --instance-url needed.)

# 2. Scaffold the project (if not already created)
sf project generate --name customer-health
cd customer-health
#   …author the 15 components from §2 under force-app/main/default/…

# 3. Deploy the whole package (ordering resolved automatically)
sf project deploy start --source-dir force-app --target-org devorg

# 4. Assign the permission set to the running user
sf org assign permset --name Customer_Health_Admin --target-org devorg

# 5. Run a test scan via anonymous Apex from a file
sf apex run --file scripts/run-scan.apex --target-org devorg

# 6. (Cadence) schedule the daily scan — also anonymous Apex
sf apex run --file scripts/schedule-scan.apex --target-org devorg

# 7. Open the app
sf org open --target-org devorg --path lightning
#   → App Launcher → "Customer Health"
#   Or open the LWC page directly once you have the FlexiPage URL.
```

`scripts/run-scan.apex` (example):
```apex
HealthScanAction.Request req = new HealthScanAction.Request();
req.orgPersona = 'RedAlert';                     // GreenField | RedAlert | BigCo
List<HealthScanAction.Result> res =
    HealthScanAction.run(new List<HealthScanAction.Request>{ req });
System.debug(res[0].score + ' / ' + res[0].grade + ' / ' + res[0].status);
new HealthAlertDispatcher().dispatch(res[0]);    // fires notification + email + enqueues Slack
```

`scripts/schedule-scan.apex`:
```apex
System.schedule('Daily Health Scan', '0 0 6 * * ?', new HealthScanSchedule());
```

**CLICKOPS vs DEPLOYABLE — be precise:**

| Item | Deployable via CLI? | Recommendation |
|------|--------------------|----------------|
| Apex classes, LWC, FlexiPage, Tab, App, PermissionSet | Yes | Deploy in the single `project deploy start`. |
| **CustomNotificationType** (`Customer_Health_Alert`) | Yes (metadata type `CustomNotificationType`) — but it's a small, fiddly type | Either deploy it OR create clickops: **Setup → Notification Builder → Custom Notifications → New** (Name `Customer_Health_Alert`, channels Desktop + Mobile). Clickops is the low-risk demo path. |
| **Named Credential + External Credential** | Yes (metadata) — but the **secret webhook URL/path and the principal are org-specific** | Recommended clickops: **Setup → Named Credentials → External Credentials → New** (No Authentication, principal `SlackWebhook`) → **Named Credentials → New** (`Slack_Webhook`, URL `https://hooks.slack.com`, link the ext cred, uncheck Generate Authorization Header). Then grant **External Credential Principal Access** in the perm set and assign it to the user. |
| **Email Deliverability** | Not metadata — org setting | **MUST DO before demo:** Setup → Email → Deliverability → **Access to Send Email = "All email"**, or Apex email is silently dropped in a new DE. (HIGH) |
| **Agentforce agent** | Deployable as metadata (`AiAuthoringBundle` → auto-generates `Bot`+`GenAiPlannerBundle`, API v66.0) | For a single dev org, do it **clickops** in Agent Builder (§4). Metadata round-tripping has real gotchas ("don't edit retrieved metadata," Asset-Library/GenAiPlannerBundle deploy errors). |

---

## 4. AGENTFORCE STUDIO CLICKOPS

**Step 0 — Register the action asset FIRST (the Apex must be deployed already):**
- Setup → Quick Find → **Agentforce Assets** (labeled "Agent Assets"/"Agentforce Asset" in some releases) → **Actions** → **New Agent Action**.
- **Reference Action Type = Apex**, **Reference Action Category = Invocable Methods**, select `HealthScanAction.run`.
- Set **Loading Text** = "Running health scan…"; on inputs check **Collect data from user**; on outputs check **Show in conversation**.
- The `@InvocableMethod` `label`/`description` and every `@InvocableVariable` `description` are **load-bearing** — the LLM planner reads them to decide when/how to call the action. Write them for the model, e.g. action description: "Use when the user asks to run a health scan, check org health, or score customer health for an account." (HIGH — developer.salesforce.com/docs/ai/agentforce/guide/agent-invocablemethod.html)

**Step 1 — Create the agent:**
- Setup → Quick Find → **Agentforce Agents** → **+ New Agent** → **Agentforce Employee Agent** template (correct for an internal admin tool) → Next.
- Keep **General FAQ**, deselect the rest → Next. Fill Agent Details (name e.g. "Customer Health Agent", role, description, company — `agentType`, `companyName`, `role` are required) → Save → **Open in Builder**.

**Step 2 — Add the Topic (a.k.a. "subagent" in April-2026+ UI):**
- In Agent Builder → **Topics** sidebar → **New**.
- **Label:** "Customer Health".
- **Classification description / scope:** "Route here when the user wants to run a customer/org health scan, check a health score or grade, or find at-risk accounts."
- **Instructions:** "When the user asks to check health, call the Run Customer Health Scan action, then report the score, grade, status, and the top red signals. If status is CRITICAL, tell the user an alert was sent to the CSM."

**Step 3 — Attach the action to the Topic:**
- **Deactivate the agent first** (required to edit).
- Select the "Customer Health" topic → **This Topic's Actions** → **New** → **Add from Asset Library** → check the `Run Customer Health Scan` action → **Finish**.

**Step 4 — Test:**
- There is **no utterance list to train** — invocation is planner-driven off the three description fields. Just prompt naturally.
- **Conversation Preview** panel in Agent Builder → type "Run a health scan for RedAlert" → the reasoning trace shows the topic + action selected and the returned score/summary.
- Headless option: `sf agent preview` (interactive), or `sf agent preview start|send|end`; regression via `sf agent test create` → `sf agent test run` → `sf agent test results`. (HIGH — CLI agent command reference)

---

## 5. WHAT WORKS vs. WHAT'S STUBBED (in a dev org)

**Works natively and instantly (no external dependency):**
- **Health scan + scoring** — pure Apex; the three personas (GreenField 100/A, RedAlert 10.2/F, BigCo 40.9/D) are deterministic mock data mirroring the Python engine. Real.
- **Custom Notification** (bell + mobile) — fires immediately once `Customer_Health_Alert` type exists. Real. (≤500 recipients/send)
- **Email from Apex** — real, **but** requires **Deliverability = "All email"** (default in a new DE silently drops it). ≤100 recipients per message; external email capped at 1,000/day/org.
- **LWC admin UI + Tab + Lightning App** — fully native, real.
- **Scheduled Apex cadence** — real; `System.schedule` daily cron, ≤100 active scheduled jobs/org.
- **`@InvocableMethod`** — real; works as Flow action today regardless of Agentforce.

**Needs one setup step (works, but not zero-config):**
- **Slack** — real HTTP POST, but requires the **Named + External Credential** and the **External Credential Principal Access** perm assigned to the running user. Without the principal grant the callout throws; without unchecking Generate Authorization Header, Slack rejects it. The webhook secret is org-specific config, not deployable code.

**May require the special org / is genuinely gated:**
- **Agentforce agent** — only in the new (2025+) Agentforce-enabled DE; a legacy DE has no toggles → sign up fresh. Subject to 150 LLM requests/hour. If unavailable, the **Flow fallback** (Autolaunched/Screen Flow calling the same `HealthScanAction`) gives an "agent-like" experience with zero AI licensing. Agent **activation** is a runtime state (`sf agent activate` / UI toggle), never a deploy artifact.

**Honestly stubbed / mock (not connected to a real customer org):**
- The "org data" being scanned is **mock JSON personas**, not a live Salesforce org scan. The scoring, delivery, scheduling, UI, and agent wiring are all real Salesforce mechanics — only the scanned dataset is simulated. Swapping the mock source for real Tooling API / org-metadata queries is the productionization step, not part of this demo package.

---

**Key source URLs (HIGH unless noted):** new DE with Agentforce — developer.salesforce.com/blogs/2025/03/introducing-the-new-salesforce-developer-edition-now-with-agentforce-and-data-cloud; DE limits/enablement — help.salesforce.com/s/articleView?id=xcloud.overview_developer_edition_agentforce_datacloud.htm; CLI deploy/login/permset/apex/open — developer.salesforce.com/docs/platform/salesforce-cli-reference/guide/*; CustomNotification — .../apexref/apex_class_Messaging_CustomNotification.htm; Email — .../apex_classes_email_outbound_single.htm; Named Credential callouts — .../apexcode/apex_callouts_named_credentials.htm; InvocableMethod (Agentforce) — developer.salesforce.com/docs/ai/agentforce/guide/agent-invocablemethod.html; agent metadata/deploy — .../guide/agent-dx-deploy-metadata.html; agent CLI — .../sfdx_cli_reference/cli_reference_agent_commands_unified.htm.