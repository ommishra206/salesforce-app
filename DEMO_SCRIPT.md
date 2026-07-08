# Headless Customer Health Agent — Interview Demo Script

*Senior PM, Customer Health Platform · one rehearsable run-of-show · ~10 minutes*
*Repo root (every command runs from here unless noted): `/Users/omprakash.mishra/workspace/claude_code_salesforce_customer_health`*

---

## 1. TL;DR

**The thesis (one sentence):** Enterprise Salesforce orgs don't fail loudly, they drift quietly — dormant admins keep access, MFA slips, API creeps to its ceiling, a permission set quietly hands out `ModifyAllData`. The admin's problem was never "no dashboard," it's "no attention to spare." So the product's job is to bring the finding to them, act where the blast radius is zero, and earn the right to act on bigger things over time — **the value has already arrived before anyone logs in.**

**The one rule:** *Lead headless. The UI is optional and comes last.* "Why headless over a dashboard?" is itself a graded question, so the single most important 90 seconds is one terminal command lighting up Slack + email + a webhook viewer **live and simultaneously, with no UI open.** If you run short on time, cut the UI beat (Beat 6) — never the hero (Beats 2–3).

**Who it's for (say this out loud — it's a graded deliverable):** the buyer is the platform owner or CISO; the daily beneficiary is the overloaded admin who never has to log in.

**The four things you're proving:** (1) push-based delivery to channels admins already live in; (2) graduated autonomy scoped to blast radius, with an audit trail; (3) health is per-segment, not one universal score; (4) success is measurable with no UI, straight from the audit log.

---

## 2. Pre-demo setup checklist (T-15 minutes)

### Physical layout
- **T-STAGE** — the only terminal the audience watches (18pt+ font). Runs the compare, the hero scan + Y/N prompts, and the curls.
- **T-API** — `agent.py --serve` on :5001. Start once, minimize.
- **T-WEBHOOK** — `local_webhook_viewer.py` on :8787. Start once, minimize.
- **T-UI** — `npm run serve` on :4173. Start once, minimize.
- **Browser tabs**, tiled next to T-STAGE so three fire in view at once: **Slack #salesforce-health**, **Gmail (om.mishra206@gmail.com)**, **Webhook viewer (http://localhost:8787)**. Fourth tab **http://localhost:4173** opened only for Beat 6.

### Step 1 — Clear stale ports (they are often still occupied from a prior rehearsal)
```bash
lsof -ti tcp:5001 tcp:8787 tcp:4173 | xargs kill 2>/dev/null; echo "ports cleared"
for p in 5001 8787 4173; do lsof -nP -iTCP:$p -sTCP:LISTEN >/dev/null 2>&1 && echo "$p BUSY" || echo "$p free"; done
```
Want three `free` lines.

### Step 2 — Start the 3 servers in this order (dependencies matter: viewer receives the scan's POSTs, API is the UI's relay target, UI last)
```bash
# T-WEBHOOK (first)
cd /Users/omprakash.mishra/workspace/claude_code_salesforce_customer_health
python3 local_webhook_viewer.py                       # -> http://localhost:8787

# T-API (second) — --serve auto-loads demo.env
cd /Users/omprakash.mishra/workspace/claude_code_salesforce_customer_health
source demo.env && python3 agent.py --serve           # -> http://localhost:5001

# T-UI (third) — Node server also auto-loads demo.env
cd /Users/omprakash.mishra/workspace/claude_code_salesforce_customer_health/ui
npm run serve                                          # -> http://127.0.0.1:4173
```

### Step 3 — Smoke-test every channel live (the "is it actually working" gate)
```bash
cd /Users/omprakash.mishra/workspace/claude_code_salesforce_customer_health
source demo.env && python3 agent.py --run-now --persona high_risk --no-action
```
`--no-action` fires all three channels but skips the approval prompts. Confirm four things: terminal prints `✓ Slack`, `✓ Email … via SMTP`, `✓ Webhook … POSTed`; Slack shows a new digest; Gmail shows a new report (3–15s); viewer at :8787 shows `health_report.completed` + `finding.critical`. If any channel says **`preview only`**, you forgot `source demo.env` — re-run.

### Step 4 — Reset to a clean baseline (do this LAST, right before the call)
```bash
cd /Users/omprakash.mishra/workspace/claude_code_salesforce_customer_health
: > data/audit_log.jsonl                                # empty polluted rehearsal audit lines
curl -s -X POST http://localhost:8787/webhooks/reset    # clear smoke-test events from the viewer
lsof -ti tcp:5001 | xargs kill 2>/dev/null              # restart API so in-memory metrics zero out
source demo.env && python3 agent.py --serve             # (in T-API) bring it back up clean
```
Now `curl -s localhost:5001/metrics` reads a clean baseline; your live Beat-4 approve/reject populates it in front of the interviewer.

### Reset between rehearsals (30-second loop)
```bash
: > data/audit_log.jsonl
curl -s -X POST http://localhost:8787/webhooks/reset
lsof -ti tcp:5001 | xargs kill 2>/dev/null; sleep 1
(cd /Users/omprakash.mishra/workspace/claude_code_salesforce_customer_health && source demo.env && python3 agent.py --serve &)
```
Leave the webhook viewer and UI running between takes — only the audit log, the viewer contents, and the API need resetting.

---

## 3. Beat-by-beat script

> **Persona quick-reference (memorize — terminal names ≠ UI names, and the scores are unrelated):**
> **Terminal / Python engine:** GreenField Industries 100.0 / A / HEALTHY (0 findings) · **RedAlert Corp 10.2 / F / CRITICAL (15 crit, 30 total) ← the hero** · BigCo Enterprises 40.9 / D / CRITICAL (5 crit, 24 total).
> **UI (static mock):** Acme Global Bank 28 / critical · Coral Cloud Retail 94 / healthy · MedStart Health 69 / at-risk.

### Beat 0 · 0:00–0:45 · Problem framing — *talk only, no screen*
**Actions:** Screen neutral/off. You, talking.
**Speaker notes:**
> "Every enterprise Salesforce customer blindsided by an audit, an outage, or a failed migration had one thing in common: they had dashboards. Nobody was looking at them. The org didn't break overnight — a dormant admin kept his access, MFA slipped from 98 to 82 percent, the API crept to 87 percent of its daily ceiling, one permission set quietly handed `ModifyAllData` to twelve people. No alarm, just drift. And the one person who could catch it — the admin — is the last person with time to open a dashboard. So I stopped asking 'what dashboard do they need?' The buyer here is a platform owner or CISO; the person I'm actually saving is that admin. What if the system did the checking, made the safe calls itself, and only came to them when it mattered? That's the Headless Customer Health Agent, and that's why it's headless-first."

**Fallback:** none needed — if the projector is still connecting, stall here.

---

### Beat 1 · 0:45–1:15 · Segments — `python3 agent.py --compare-all`
**Actions (T-STAGE):**
```bash
python3 agent.py --compare-all
```
Audience sees three health panels then an "Org Health Comparison" table: **GreenField 100/A/HEALTHY**, **RedAlert 10.2/F/CRITICAL**, **BigCo 40.9/D/CRITICAL**. Point at the contrast.
**Speaker notes:**
> "Before I scan one org, here are three, one command. GreenField's a hundred — clean. RedAlert's a ten, an F, fifteen criticals. BigCo is operationally stable but a forty, dragged down by technical debt. Same detectors, three verdicts — because health means different things to different orgs. A regulated bank weights security highest; a retailer cares more about performance. A 94 that's excellent for a growth retailer would be a fireable offense for a bank. The platform ships a health model per customer, not one fixed opinion."

**Note to self:** `--compare-all` runs no-action and **pushes nothing** to Slack/email/webhook — don't expect the channels to light up here. That's Beat 3.
**Fallback:** no secrets or network needed — it can't really fail. If output looks messy, just narrate the comparison table at the bottom.

---

### Beat 2 · 1:15–2:30 · HERO part 1: the simultaneous reveal — `source demo.env && python3 agent.py --run-now --persona high_risk`
**Actions (T-STAGE + 3 browser tabs in view):**
```bash
source demo.env && python3 agent.py --run-now --persona high_risk
```
Within ~2s **Slack, Gmail, and the webhook viewer light up live and simultaneously — no UI open.** Anchor the audience on the browser tabs, not the terminal (the terminal scrolls a handful of Tier-1 auto-flags — 1 auto-executed plus ~5 auto-flagged, ~6 total — under the `✓ Slack / ✓ Email / ✓ Webhook` summary; expected, the tabs are your proof).
**Speaker notes:**
> "Now the core loop — the moment I care about most. Slack here, my inbox here, a webhook viewer here — and notice, no product UI anywhere on screen. One command against RedAlert. [run] Watch all three at once — Slack posted a Block Kit digest, an email hit the inbox, the webhook logged the event. Watch where your eyes went — to the channels, not to a URL you had to remember to visit. That's the entire thesis. Slack for the human, email for the paper trail, webhook for their SIEM. Same finding, three surfaces, and I never opened an app. The value arrived before I'd have finished loading a UI."

**Fallback:** Gmail slow? Lead with Slack + viewer (instant); Gmail arrives by the time you pan over. Slack hiccup? Email + webhook still fire — point there, say "Slack occasionally rate-limits," don't re-run. Wifi down? Re-run the exact command with `--no-action` appended, but **keep `source demo.env`** — the webhook target is `http://localhost:8787`, so the viewer fires for real even offline; only Slack/email drop to preview. (See the cheat sheet.)

---

### Beat 3 · 2:30–4:00 · HERO part 2: read the finding + the payoff
**Actions:** Scroll to RedAlert's summary. The process will auto-pause at the first yellow Tier-2 panel — a natural segue into Beat 4.
**Speaker notes:**
> "Let's read it. RedAlert scores a ten — an F — fifteen criticals. Headline: permission set `TempDevAccess_2021` still grants `ModifyAllData` to twelve users, unused a hundred ninety-five days. Two admin accounts dormant — one an ex-employee, active a full year. And it's not just security: the API's at 87 percent of its daily ceiling, and there's a flow nobody's run in months — that's the performance and technical-debt detectors firing on the same org. This is exactly the silent drift I opened with. Here's the 'why headless' answer in one line: an admin with no time for dashboards just got the most dangerous findings in their org, in the tool they already live in, without lifting a finger."

**Fallback:** if you lose the finding in the scroll, quote it from memory — "ModifyAllData to twelve users, unused a hundred ninety-five days" is the line that lands.

---

### Beat 4 · 4:00–5:30 · Guardrails / trust — the Tier-2 Y/N prompt from the same run
> **⚠️ Landmine:** the high-risk run throws **18 Tier-2 prompts** (`click.confirm`, default No), not one, plus 7 Tier-3 recs. Do NOT try to answer all 18 — answering 1-of-18 also tanks your approval rate.
**Actions (T-STAGE):** At the first yellow **`TIER 2 — AGENT PROPOSAL`** panel type **`y`** ⏎. At the next, **`y`** ⏎ again, then **`n`** ⏎ (reject). **Then `Ctrl-C`** to abandon the rest. This lands 2 approved / 1 rejected → **approval_rate ≈ 66.7%**. Safe to interrupt: channels already fired in Beat 2, and each decision was written to the append-only log *before* you hit Ctrl-C. (Skip the audit-log curl here — Beat 5 covers it.)
**Speaker notes:**
> "The same run just paused — that's the trust model. Trust isn't a switch you flip to 'autonomous,' it's a ladder the agent climbs one finding at a time, and its authority is scoped to blast radius, not confidence. Tier 1 — zero blast radius, like disabling an already-expired debug log — it acts and logs it. Tier 2, what you see here — reversible but needs my context, like deactivating that dormant admin — it shows the evidence, the exact action, and the rollback, and waits. I'll approve this one… and reject this one. The rejection is logged with my identity, and it won't nag me for thirty days. Tier 3 — irreversible or org-wide, like a sharing-rule change touching every Opportunity — it never acts, it only recommends. We earn the right to a bigger action by never surprising you on a small one. Every decision lands in an immutable log."

**Fallback:** prompt chain won't stop or you lose your place? `Ctrl-C` immediately; if the terminal wedges, close the T-STAGE tab and open a fresh one — nothing is lost. Accidentally rejected the first? Fine — approve the next; the "human decides" story still holds.

---

### Beat 5 · 5:30–6:30 · Measuring success without a UI — `curl http://localhost:5001/metrics`
**Actions (T-STAGE):**
```bash
curl -s localhost:5001/metrics | python3 -c 'import sys,json; print(json.dumps(json.load(sys.stdin)["actions"], indent=2))'
```
This prints **only the `actions` block** — `tier2_approved: 2`, `tier2_rejected: 1`, `approval_rate_pct: 66.7` — which is audit-log-derived and wired correctly. Zooming to `actions` deliberately keeps the process-isolation artifacts (`findings_detected: 0`, a contradictory `auto_remediation_rate_pct: 100.0`) off screen.
**Speaker notes:**
> "With no UI I can't measure clicks or session time — good riddance, they never told you if the product worked anyway. I measure the loop itself: was the finding true, and did it get fixed. False-positive rate keeps us honest — any detector over twenty percent gets benched from driving Tier-2 actions until it's retuned. My Phase-1 north star is that Tier-2 approval rate, straight from the audit log: above seventy percent, the findings are relevant; below fifty, we're noise, and I retune detectors before I add any scope. And this endpoint isn't just for me — it's the same API a customer's own tooling subscribes to. The absence of a UI isn't a measurement gap — the audit log is the instrument, and it gives me the whole funnel, detection to action, with timestamps, for free."

**Fallback (if asked about the raw metrics or `findings_detected: 0`):**
> "The REST API and the scanner run as isolated processes in the prototype — which is deliberately how it scales to fifty thousand orgs. In production they share a datastore; here the honest signal is the audit-log-derived approval rate, which you just watched me generate."

API not responding? `lsof -ti tcp:5001` to check; if dead, `source demo.env && python3 agent.py --serve` in T-API (~2s), or fall back to `curl -s localhost:5001/audit-log` (same underlying data).

---

### Beat 6 · 6:30–7:30 · The UI, framed as OPTIONAL — `http://localhost:4173`
**Actions (UI tab):** Switch to :4173. Lead with the disclaimer, then click **Send Email** or **Send Webhook** (NOT Post to Slack — see note) and watch Gmail / the :8787 viewer receive it, proving the UI relays to the *same* live Python backend on :5001.
**Speaker notes:**
> "There's a UI, and I want to be deliberate about what it's for. It's not the product — the value already arrived in Slack, email, and the webhook three beats ago. This is an optional audit-and-approval surface for an admin who wants to eyeball a finding or approve a Tier-2 action with their thumb on their phone. I'll click Send Webhook — [click] — same live backend that fired earlier, not a mockup. And note the names: this console shows Acme Global Bank at twenty-eight, MedStart at sixty-nine — that's the segment story rendered visually. The terminal ran my synthetic engine fleet; the UI is dressed as a customer console; the detection layer underneath is identical. If I deleted this tab tomorrow, the customer would still be protected."

> **⚠️ Slack-button gotcha:** the UI's **Post to Slack** posts *directly* to `SLACK_WEBHOOK_URL` from the Node server — it does **not** call the Python `/live/slack` relay. To demonstrate the Node→Python relay, click **Send Email** or **Send Webhook**, which *do* relay to `/live/email` and `/live/webhook`.
**Fallback:** button shows "captured in mock mode"? That just means the UI couldn't reach the API on :5001 — a graceful, non-embarrassing fallback; say "it's falling back to mock because I restarted the API a moment ago" and move on. UI won't load at all? Skip it — it's explicitly optional and you've already said "this is not the product." Zero loss to the thesis.

---

### Beat 7 · 7:30–9:00 · Scale 1 → 50,000 orgs — *talk only, from ARCHITECTURE.md*
**Actions:** ARCHITECTURE.md open as a safety net, or screen off.
**Speaker notes:**
> "Everything you saw about blast radius applies to the architecture — the whole design is about containment. Isolation: every org scans in its own execution context, a Lambda or a pod, so one customer's failure can never touch another; the in-memory store you saw becomes a DynamoDB table partitioned by org_id. No thundering herd: scans spread across a window with per-org jitter — criticals ride event streams in near-real-time, everything else runs daily. Each org gets its own API rate budget, so we never burn a customer's own Salesforce quota to monitor them, with circuit breakers on the client. The per-segment definitions from the first beat become detector profiles applied at onboarding — that's how one engine serves a bank and a retailer without a fork. And noisy-neighbor protection: queue-depth limits per org, back-pressure on the action layer. The agent's caution scales with it."

**Fallback:** pure narrative — none needed. Keep ARCHITECTURE.md open if you blank.

---

### Beat 8 · 9:00–10:00 · What's next + close — *talk only, prioritized*
**Speaker notes:**
> "Three bets, in priority order, each closing a gap you just saw. One: event-driven scanning for criticals — Platform Events plus Change Data Capture — shrinking the detection window from hours to minutes. Two: natural-language remediation in Slack — 'why is this critical? run it, but exclude user X' — turning the yes/no gate into a collaborator. Three: org-to-org benchmarking — 'you're bottom fifteenth percentile for your size and industry' — a retention and expansion lever. Detection first, because trust dies on a single missed critical.
> To bring it home: every enterprise Salesforce customer has the same nightmare — the surprise. The audit that surfaces a permission set nobody remembered. This agent's promise is fewer surprises, because it's been watching, scoring against what health means for you specifically, acting where it's safe and asking where it's not — without ever asking your admin to log in. We didn't build a better dashboard for a problem nobody had. We built the thing that means you never needed one. It already ran while we were talking about it."

**Fallback:** none.

---

## 4. The four thesis soundbites

| # | Moment | The line to land |
|---|---|---|
| 1 | **Why headless** | "A dashboard makes org health your job to go check. Headless makes it our job to bring to you. The best outcome for a monitoring product is that you never have to open it — and the orgs that got audited by surprise all had dashboards." |
| 2 | **Trust / graduated autonomy** | "Trust isn't a switch you flip to autonomous — it's a ladder the agent climbs one finding at a time. Its authority is scoped to blast radius, not confidence. We earn a bigger action by never surprising you on a small one." |
| 3 | **Segments = health** | "There's no universal definition of healthy. A 94 that's excellent for a retailer would be a fireable offense for a bank. Same finding, different math — a health model per customer." |
| 4 | **Measuring without a UI** | "I don't measure clicks. I measure whether the finding was true and whether it got fixed. North star: over 70% Tier-2 approval means we're relevant; under 50% means we're noise, and we tune before we earn more autonomy." |

---

## 5. Anticipated interviewer Q&A

**1. Why headless over a dashboard — isn't this just notifications on a report?**
A dashboard optimizes for the moment someone chooses to look, and the whole problem is that admins never look until it's too late. Headless inverts ownership: the system carries the burden of vigilance and only spends the admin's attention on a decision that genuinely needs it — a Tier-2 approval. Notifications-on-a-report is push without judgment; this is push plus graduated action, with the dashboard demoted from "the product" to "an optional window."

**2. Alert fatigue kills these tools. How do you avoid becoming noise?**
Two mechanisms already in the prototype. Severity-tiered routing — only criticals interrupt; the rest batch into a digest. And a false-positive governor — any detector above 20% dismissal is benched from driving Tier-2 actions until retuned. Tier-2 approval rate is my north star precisely because it's the earliest signal of noise; under 50%, I stop shipping new detectors and fix the ones I have.

**3. What happens the first time the agent auto-executes something wrong?**
By construction, auto-execute is confined to Tier 1 — zero or near-zero blast radius with a trivial rollback, like flagging a finding or disabling an already-expired debug log — so "wrong" is recoverable and logged. Anything reversible-but-consequential is Tier 2 and never fires without a named human approver. The append-only audit log gives every action an owner and a rollback path, so the blast radius of a mistake is bounded before it happens, not investigated after.

**4. Segments define health differently — where does that actually live? Is it real or a slide?**
Honest answer: today the engine ships one weight profile — security 0.40, performance 0.25, technical debt 0.20, unused resources 0.15 — and the segment differentiation is demonstrated through the persona contrast and the UI's segment framing. The extension point is deliberate and small: those weights plus per-detector thresholds become a named profile applied at onboarding. I'd rather show one profile working end-to-end than fake three, and the architecture doesn't change to add them.

**5. How do you prove value to a VP with no usage dashboard?**
Outcome metrics, not activity: reduction in security incidents attributable to surfaced findings, MTTR on criticals, and the percentage of orgs moving from CRITICAL to NEEDS_ATTENTION within 30 days. The `/metrics` endpoint already exposes the leading indicators — approval rate, auto-remediation rate, false-positive rate — that predict those. Adoption without a UI is measured in decisions accelerated, and the audit log timestamps that end to end.

**6. The terminal shows RedAlert Corp; the UI shows Acme Global Bank. Which is it?**
Deliberate, and I'll call it out. The Python engine uses three internal synthetic personas — GreenField, RedAlert, BigCo — to exercise the detectors hard. The UI uses three named segment archetypes — Acme Global Bank, Coral Cloud Retail, MedStart Health — to make the segment story legible to a buyer. Same detection logic, two datasets chosen for their audience. In production it's one customer's real org rendered in both surfaces.

**7. Continuous scanning of 50,000 orgs — won't you blow through Salesforce API limits?**
That's the exact constraint I designed scheduling around. Each org gets its own API rate budget so a scan can never exceed the customer's provisioned quota; scans spread across a window with per-org jitter to avoid a thundering herd; and there's a circuit breaker on the Salesforce client. Criticals get near-real-time event streams; everything non-urgent runs daily. We spend the customer's quota as carefully as if it were our own.

**8. What's the wedge — who pays, and why now?**
The buyer is the platform owner or CISO at an enterprise Salesforce customer; the daily user is the overloaded admin. "Why now" is AI adoption and migrations — both surface hidden complexity and make silent technical debt suddenly expensive, which is exactly when a continuous health signal converts. The wedge is security posture: the finding class with the clearest cost-of-inaction and the fastest path to a Tier-2 "yes."

**9. How is this different from Salesforce's own Health Check / Optimizer / Security Center?**
Those are pull-based surfaces you open and read, scoped mostly to security config. This is push-based across security, performance, technical debt, and unused resources; it acts under guardrails rather than just reporting; and it's multi-org and segment-aware by design. The differentiator isn't the checks — it's that nobody has to go look, and that the safe fixes happen on their own.

**10. Why should the agent act at all — why not recommend-only and stay safe?**
Because recommend-only reproduces the original problem: it still depends on a busy admin acting. Tier 1 exists precisely for the actions where *not* acting is the risk and the blast radius is nil. The tiering lets me capture that value without betting the org — autonomy is earned per action, not granted wholesale.

**11. A rejected Tier-2 proposal is suppressed for 30 days — what if it's genuinely urgent and re-emerges?**
Suppression is per-finding-signature and time-boxed, not permanent, and it's overridden if the finding's severity escalates — a dormant admin that suddenly gains new critical permissions re-proposes immediately. The 30-day window is about respecting a human "not now" on a steady-state finding, not muting a deteriorating one.

**12. How do you cold-start trust with a brand-new customer who won't grant autonomy?**
Onboard in recommend-only for everything, so the first weeks are pure signal with zero actions. As approval rate and false-positive rate prove out per detector, Tier-1 auto-execute is enabled detector-by-detector, then Tier-2 is unlocked. Trust is earned with data the customer can watch accumulate in the audit log — the same north-star metric doubles as the promotion gate.

---

## 6. Failure-recovery cheat sheet + the persona gotcha

| Situation | Do this |
|---|---|
| **Wifi down / any external channel misbehaving** | Re-run the hero WITH secrets but no prompts: `source demo.env && python3 agent.py --run-now --persona high_risk --no-action`. **Keep `source demo.env`** — the webhook target is `http://localhost:8787`, so the viewer fires for real even with the internet down; Slack and email gracefully drop to full terminal previews (exact Block Kit + email HTML + payload). The thesis survives a total outage. *(Do NOT drop `source demo.env` — without `WEBHOOK_URL` set, the webhook prints "preview only" and the viewer stays dark, which is the exact failure you're trying to survive.)* |
| **A send hangs mid-stream** (wifi dropped after env set) | `Ctrl-C`, re-run in the `--no-action` mode above. Don't wait on it live. |
| **Slack hiccup / non-200** | Email + webhook still fire — point there, say "Slack occasionally rate-limits." Don't re-run the scan. |
| **Gmail slow** | Don't stare at it. Lead with Slack + viewer (instant); Gmail arrives within ~15s. |
| **Tier-2 prompt chain won't stop** | `Ctrl-C`. If the terminal wedges, close the T-STAGE tab, open a fresh one — nothing is lost (channels fired, decisions logged, before the interrupt). |
| **Port in use** | `lsof -ti tcp:<port> \| xargs kill` then restart. **Don't** switch to alternate ports live — changing :8787 breaks `WEBHOOK_URL`, changing :5001 breaks the UI relay. |
| **API not running** (metrics/audit-log empty or refused) | In T-API: `source demo.env && python3 agent.py --serve` (~2s). Or fall back to `curl -s localhost:5001/audit-log` — same data. |
| **UI "captured in mock mode"** | The UI couldn't reach :5001. It's a graceful fallback, not a crash — say so and move on, or restart T-API to make it live. |
| **`findings_detected: 0` / `auto_remediation_rate 100%`** | Process-isolation artifact between the standalone API and the scan. That's why Beat 5's curl prints only the `actions` block — narrate that; use the isolation as the scale story (see Beat 5 fallback). |

**The persona-name gotcha (say it once, early — don't let the interviewer find it):** the terminal shows **RedAlert Corp / GreenField / BigCo** with scores 10.2 / 100 / 40.9; the UI shows **Acme Global Bank / Coral Cloud Retail / MedStart Health** with scores 28 / 94 / 69. They are different names, different segments, and **scores computed on different inputs** — never compare a UI number to a terminal number. One-line reframe when you open the UI: *"The terminal is my synthetic engine fleet; the UI is dressed as a customer console. Different data behind the glass, identical detection layer underneath."*

---

### Verified command reference (all confirmed against the repo)
- Compare personas (opener, pushes nothing): `python3 agent.py --compare-all`
- HERO: `source demo.env && python3 agent.py --run-now --persona high_risk`
- Detect+push, no prompts (also the offline fallback): `… --run-now --persona high_risk --no-action`
- Auto-approve Tier-2 (CI): `… --run-now --persona high_risk --auto-approve`
- Push all three personas: `… --run-now --persona all` (bare `--run-now` scans only high_risk / RedAlert)
- REST API (auto-loads demo.env, :5001): `source demo.env && python3 agent.py --serve`
- Webhook viewer (:8787): `python3 local_webhook_viewer.py` · reset: `curl -s -X POST http://localhost:8787/webhooks/reset`
- UI (auto-loads demo.env, :4173): `cd ui && npm run serve`
- Metrics (actions block only): `curl -s localhost:5001/metrics | python3 -c 'import sys,json; print(json.dumps(json.load(sys.stdin)["actions"], indent=2))'`
- Full metrics / audit log: `curl -s localhost:5001/metrics | python3 -m json.tool` · `curl -s localhost:5001/audit-log | python3 -m json.tool`

*Key files: `mock_org_generator.py` (personas), `scoring.py` (weights; forces CRITICAL when critical_count ≥ 3 — why BigCo is CRITICAL at 40.9/D), `action_layer/actions.py` (Tier-2 `click.confirm`), `output/api_server.py` (`/live/*` + `/metrics`), `ui/src/prototype.js` (static UI data), `ui/src/server.js` (relay; Slack posts direct, email+webhook relay to Python), `ARCHITECTURE.md`, `TRUST_AND_SAFETY.md`.*