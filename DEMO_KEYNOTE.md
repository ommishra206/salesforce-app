# The Agent That Was Already Watching
### A ~10-minute keynote demo — Headless Customer Health Agent
*Senior PM, Customer Health Platform*

> How to read this: **plain paragraphs are what you say**, close to word for word. *Italic lines in brackets are stage directions* — what you type, click, or point at. Minute markers keep you honest; spoken at a calm pace this runs ~10–11 minutes with the live actions, so if you're over, cut the scaling beat (7:30) to sixty seconds. The golden rule: **be honest about what's built vs. what's next** — every "here's the roadmap" line below is deliberate, because over-claiming and getting caught is the only way to lose this.

---

## Curtain up — before the room

Set the stage so the performance never touches plumbing. You need **one terminal the room watches** (font ≥18pt) and **three you start once and minimize**: the API, the webhook viewer, the UI. Tile **three browser tabs in view**: Slack `#salesforce-health`, Gmail, and the webhook viewer at `localhost:8787`. A fourth tab — the UI at `localhost:4173` — stays closed until the end.

*Clear stale ports, then start the three background servers (viewer first so it's listening, API before the UI that relays to it):*
```bash
lsof -ti tcp:5001 tcp:8787 tcp:4173 | xargs kill 2>/dev/null; echo "ports cleared"
cd /Users/omprakash.mishra/workspace/claude_code_salesforce_customer_health
python3 local_webhook_viewer.py                       # viewer   → :8787
source demo.env && python3 agent.py --serve           # REST API → :5001
cd ui && npm run serve                                # UI       → :4173
```
*Dress-rehearse all channels (skips the prompts). Do this in the API/background terminal — NOT the stage terminal:*
```bash
source demo.env && python3 agent.py --run-now --persona high_risk --no-action
```
*Ready only when you see `✓ Slack`, `✓ Email … via SMTP`, `✓ Webhook … POSTed` and all three tabs received something. `preview only` means you forgot `source demo.env`.*

*Right before they walk in, wipe rehearsal residue so your live approvals are the only story the numbers tell — again, in the background terminal:*
```bash
: > data/audit_log.jsonl
curl -s -X POST http://localhost:8787/webhooks/reset
lsof -ti tcp:5001 | xargs kill 2>/dev/null; source demo.env && python3 agent.py --serve
```

> **Two setup landmines — read these twice:**
> 1. **Keep the STAGE terminal "clean" — do NOT `source demo.env` in it until Beat 2.** The opener (`--compare-all`) only stays silent because credentials aren't loaded in that shell; `scan_org` always *tries* to send. If you've sourced `demo.env` in the stage terminal, `--compare-all` will fire 9 real messages. Do all sourcing in the background terminal.
> 2. Once you run Beat 2's `source demo.env` in the stage terminal, it stays sourced — so don't re-run `--compare-all` there afterward.

The one rule that governs everything: **lead headless, let the terminal be the star, keep the UI closed until you've already won.** "Why headless over a dashboard?" is the graded question — and your answer isn't a sentence, it's the moment three tabs light up and nobody had to log in.

---

## The performance

### 0:00 — The quiet failure
*[Screen neutral. Just you and the room. Slow down.]*

Every enterprise Salesforce customer that's ever been blindsided — by an audit, an outage, a migration gone sideways — had one thing in common. They had dashboards. Nobody was looking at them.

The org didn't break overnight. It drifted. A dormant admin kept his access a full year after he left. A permission set built for some migration three years ago quietly kept handing twelve people the keys to everything. No alarm went off. Nothing crashed. It just… drifted — until the day it was suddenly, expensively obvious.

And here's the cruel part: the one person who could have caught it — the admin — is the last person alive with a spare hour to go read a dashboard.

So I stopped asking, "what dashboard do they need?" The buyer here is a platform owner or a CISO — but the person I'm actually saving is that admin. The real question is: **what if the system did the watching itself, made the safe calls on its own, and only came to a human when it genuinely needed one?**

That's the Headless Customer Health Agent. Let me show you — because it's already running.

---

### 0:45 — Three orgs, one truth
*[Stage terminal. Type it; let the table render.]*
```bash
python3 agent.py --compare-all
```

Three orgs, one command. Four detector families run against every one of them — security, performance, technical debt, and unused resources. GreenField comes back a hundred — spotless. RedAlert, a ten. An F. Fifteen criticals. BigCo in the middle — operationally fine, but a forty, dragged under by years of debt.

*[Point across the three rows.]*

Same engine, three very different verdicts — and that's the point, because "healthy" doesn't mean one thing. A ninety-four that earns a retailer a gold star would get someone at a bank fired. Today that contrast comes from the orgs themselves; the next step — and it's a small one architecturally — is a per-segment weight profile applied at onboarding, so a bank dials security up and a retailer dials adoption up. Same engine, different lens.

*[Do NOT expect Slack/email/webhook to move here — they stay dark because you haven't sourced credentials in this terminal yet. The fireworks are next.]*

---

### 1:15 — The moment
*[The beat that wins it. Three tabs in view — Slack, Gmail, webhook viewer. No UI. Type the command, then STOP TALKING and let it happen.]*
```bash
source demo.env && python3 agent.py --run-now --persona high_risk
```

Scoring is the quiet half. Here's the half you feel.

Slack, here. My inbox, here. A webhook viewer, here. And notice what is *not* on screen: no product. No app. No dashboard. One command, against RedAlert.

*[Run it. Within ~2s all three tabs move. Let the silence work — don't narrate over it.]*

Watch all three at once. Slack posted the digest. An email hit my inbox. The webhook logged the event into their SIEM feed. Now — watch where your own eyes went. They went to the channels. Not to a URL you had to remember to visit.

That's the whole thesis. Slack for the human who acts, email for the paper trail, webhook for the systems that ingest it. One finding, three surfaces — and I never opened an app. The value arrived before I'd have finished loading a dashboard.

---

### 2:30 — Reading the wound
*[Scroll to RedAlert's summary. The run pauses on its own at the first yellow proposal panel — that pause is your bridge to the next beat.]*

Let's read what it found. RedAlert scores a ten. An F. Fifteen criticals.

Here's the headline. That permission set — Temp-Dev-Access, from 2021 — still grants Modify-All-Data to twelve users. Untouched for a hundred and ninety-five days. Two admin accounts sitting dormant — one an ex-employee, still active a full year later. And it isn't only security: the API's at eighty-seven percent of its daily ceiling, and there's a flow nobody's run in months. That's the performance detector and the technical-debt detector firing on the same org, in the same breath.

This is the silent drift I opened with — made loud, on demand. And there's the "why headless" answer in one sentence: an admin with no time for dashboards just got the most dangerous findings in their org, in the tool they already live in, without lifting a finger.

*[If you lose it in the scroll, quote from memory — "Modify-All-Data to twelve users, untouched for a hundred and ninety-five days" is the line that lands.]*

---

### 4:00 — Can you trust it?
*[Paused on a yellow `TIER 2 — AGENT PROPOSAL` panel. Heads up: this org throws EIGHTEEN of these. You answer exactly three, then walk away — do NOT try to clear all eighteen.]*

That pause is the whole trust story in one gesture.

The instant an agent can *act* in someone's org, trust is the only question that matters. And trust isn't a switch you flip to "autonomous." It's a ladder the agent climbs one finding at a time — and its authority is scoped to blast radius, not to how confident it is.

Tier one — zero blast radius. Flagging a finding, tagging a resource. It changes nothing risky, so it just does it and logs it. Tier two — this, right here. Reversible, but it needs my context, like deactivating that dormant admin. So it shows me the evidence, the exact action, and the rollback — and it waits.

*[Type `y` ⏎, then `y` ⏎, then `n` ⏎ to reject the third. Then `Ctrl-C` to abandon the rest — you're safe: channels already fired, and every decision was written to the log before you interrupted.]*

I'll approve this one. Approve this one. And reject this one. That rejection is now logged, with my name on it — a decision, on the record. And tier three — irreversible or org-wide, like a sharing rule touching every Opportunity — it will *never* do on its own. It recommends, and it stops.

The whole philosophy is one line: we earn the right to a bigger action by never once surprising you on a small one. Every decision lands in an append-only log — and in production that's a tamper-evident, hash-chained store for compliance.

*[If the prompts won't stop, `Ctrl-C`; if the terminal wedges, close the tab and open a fresh one — nothing's lost. Rejected the wrong one? Fine — approve the next; the "a human decides" story holds either way.]*

---

### 5:30 — How do you know it's working?
*[Stage terminal. Prints just the part you want them to see.]*
```bash
curl -s localhost:5001/metrics | python3 -c 'import sys,json; print(json.dumps(json.load(sys.stdin)["actions"], indent=2))'
```
*[On screen: `tier2_approved: 2`, `tier2_rejected: 1`, `approval_rate_pct: 66.7` — the decisions you made moments ago, live.]*

With no UI, I don't measure clicks or time-on-page. Clicks were always a proxy anyway — headless lets me measure the outcome directly instead: was the finding true, and did it get fixed.

My Phase-one north star is that approval rate, pulled straight from the audit log — above seventy percent and the findings are relevant; below fifty and we're noise, so I stop shipping detectors and fix the ones I have. I'd pair it with coverage and a false-positive rate so the agent can't juice the number by only proposing easy wins. That governor is the policy the audit log is instrumented to drive next.

And one honest note: in this prototype the scanner and the API run as separate processes, so the number I trust live is the approval rate. Wiring the full funnel — detection to dismissal to action — is what a shared datastore gives you, and it's the same design that scales to fifty thousand orgs.

*[If the API's down: relaunch in the background terminal (~2s), or fall back to `curl -s localhost:5001/audit-log`.]*

---

### 6:30 — The window you don't need
*[Only now open the UI at `localhost:4173`. Lead with the disclaimer before touching anything.]*

There is a UI, and I want to be deliberate about what it is — and isn't.

It is not the product. The product already did its job ninety seconds ago, in Slack, in email, in that webhook. This is an *optional* window — an audit-and-approval surface for the admin who wants to eyeball a finding or approve a change with their thumb, on their phone.

*[Click **Send Email** or **Send Webhook** — NOT Post to Slack — and let Gmail or the viewer receive it.]*

I'll click Send Webhook. Same live backend that fired at the start — not a mockup. And notice the names: Acme Global Bank at twenty-eight, MedStart at sixty-nine — that's the segment story, rendered so a buyer can see it. To be straight with you: this console is a static illustration; the engine is the terminal. Same product idea, two surfaces built for two audiences. And the point stands — if I deleted this tab tomorrow, the customer would still be completely protected.

*[Gotchas: use Send Email / Send Webhook to prove the relay — Post-to-Slack posts straight from the UI's own server, so it doesn't exercise the Python backend. "captured in mock mode" just means the UI couldn't reach the API — say "it's falling back because I restarted the API" and move on. UI won't load? Skip it — it's explicitly optional.]*

---

### 7:30 — One org, then fifty thousand
*[Talk only. Keep `ARCHITECTURE.md` open as a net. If you're over time, this is the beat to compress.]*

Everything you saw about blast radius shapes the architecture too — the whole design is containment. Every org scans in its own execution context — a Lambda, a pod — so one customer's failure can't touch another's; that in-memory store becomes a table partitioned by org ID.

We're ruthless about the customer's own limits: each org gets its own API rate budget, so we never burn their Salesforce quota just to monitor them, with a circuit breaker if things go wrong. Scans spread across a window so there's no thundering herd — criticals ride event streams in near-real-time, everything else runs daily. And each org gets its own queue, so one busy customer can't starve the rest. The agent's caution scales right alongside it.

---

### 9:00 — What comes next, and the promise
*[Talk only. Three bets, fast — then land the plane, slower than feels natural.]*

Three bets, in priority order, each closing a gap you saw tonight. One: event-driven scanning for criticals — Platform Events and Change Data Capture — shrinking detection from hours to minutes. Two: natural-language remediation in Slack — "why is this critical? run it, but exclude user X" — turning the yes-or-no gate into a collaborator. Three: org-to-org benchmarking — "you're bottom fifteenth percentile for your size and industry." Detection first, because trust dies on a single missed critical.

*[Beat.]*

So let me bring it home. Every enterprise Salesforce customer has the same nightmare — the surprise. The audit that surfaces a permission set nobody remembered granting. This agent's whole promise is *fewer surprises* — because it's been watching the entire time, scoring against what health means for you, acting where it's safe and asking where it isn't, and never once making your admin log in.

We didn't build a better dashboard for a problem nobody had. We built the thing that means you never needed one.

And the proof is the demo itself — it already ran, while we were still talking about it.

---

## If the demo fights back

- **Wifi drops.** Re-run the hero with `--no-action`, and *keep* `source demo.env`. The webhook still fires into the local viewer; Slack and email fall back to full previews in the terminal. Drop `source demo.env` and the webhook goes dark too — the one failure you're trying to survive.
- **A send hangs.** `Ctrl-C`, re-run in `--no-action` mode. Don't wait on it live.
- **Slack misbehaves.** Email and webhook still fire — point there, "Slack rate-limits sometimes," move on. Don't re-run.
- **Gmail slow.** Don't stare — lead with Slack and the viewer; email lands within ~15s.
- **Tier-2 prompts won't stop.** `Ctrl-C`. If wedged, new tab — everything already fired and logged.
- **Port in use.** `lsof -ti tcp:<port> | xargs kill`, restart. Don't switch ports live — `:8787` breaks the webhook target, `:5001` breaks the UI relay.
- **Metrics look empty** (`findings_detected: 0`). That's the process-isolation artifact — it's why Beat 5 prints only the `actions` block. Narrate it as the scale story.

**Persona gotcha — say it once, early:** terminal shows **RedAlert / GreenField / BigCo** (10.2 / 100 / 40.9); UI shows **Acme / Coral Cloud / MedStart** (28 / 94 / 69). Different names, different data — never compare a UI number to a terminal number. One-liner: *"The terminal is the engine; the UI is a static illustration dressed as a customer console."* (Best fix if you have time before the interview: rename the UI personas to match the engine and delete this whole apparatus.)

---

## The questions you'll get

**"Why headless over a dashboard — isn't this just notifications on a report?"**
A dashboard optimizes for the moment someone chooses to look — and the whole problem is that admins never look until it's too late. Headless inverts who carries the burden: the system does the vigilance and only spends the admin's attention on a decision that needs a human. Notifications-on-a-report is push without judgment; this is push *plus* graduated action, with the dashboard demoted to an optional window.

**"Has this ever run against a real Salesforce org?"**
Not yet — and I'll be upfront: this is a detection-logic and product-model prototype on synthetic orgs, modeled on real Salesforce metadata shapes. The first production milestone is one design-partner org, read-only, to calibrate false-positive rate before any action fires.

**"How do you get read *and write* access into 50,000 orgs — who consents to an agent that can deactivate admins?"**
A connected app with OAuth per org, least-privilege scopes — and critically, write access is opt-in per tier at onboarding. A customer can run us read-only forever; Tier-1 and Tier-2 write is a separate grant they flip on per detector as trust accrues.

**"Your agent deactivates a 'dormant' admin — what if it's a break-glass or service account? You just broke production."**
Exactly why deactivation is Tier 2, never Tier 1 — a named human sees the evidence and the rollback before anything fires. And service and break-glass accounts are allow-listed at onboarding so they never generate the proposal in the first place.

**"RedAlert has 15 criticals — which does the admin fix first? Haven't you recreated alert fatigue inside the digest?"**
Findings are ranked by blast-radius times exploitability, and the digest leads with the single most dangerous one, not fifteen equal ones. The roadmap tightens this further: only criticals interrupt in real time; the rest batch into a daily digest.

**"Alert fatigue kills these tools. How do you not become noise?"**
The north-star metric is the guard: Tier-2 approval rate is the earliest signal of noise, and under fifty percent I stop shipping detectors and fix what I have. The false-positive governor — benching any detector above twenty percent dismissal — is the policy I'd wire on top of the metric the audit log already exposes.

**"Approval rate as a north star is gameable — the agent juices it by only proposing easy wins."**
Right, which is why it's never measured alone. The real gate is a triad: high approval, high coverage, low false-positive. Approval rate by itself rewards timidity; the triad rewards being right about things that matter.

**"How do you prove value to a VP with no usage dashboard?"**
Outcomes, not activity: reduction in security incidents attributable to findings we surfaced, MTTR on criticals, and the percentage of orgs moving from CRITICAL to NEEDS_ATTENTION within thirty days. The metrics endpoint exposes the leading indicators that predict those. Adoption without a UI is measured in decisions accelerated.

**"Segments define health differently — is that real, or a slide?"**
Honest answer: today the engine ships one weight profile — security forty percent, performance twenty-five, debt twenty, unused fifteen — and I demonstrate the segment story through the persona contrast. The extension is deliberate and small: those weights plus per-detector thresholds become a named profile at onboarding. I'd rather show one profile working end to end than fake three, and the architecture doesn't change to add them.

**"Why won't Salesforce just ship this in Security Center and kill you?"**
Their tools are single-org, pull-based, security-scoped, and report-only. The wedge is the three things they structurally won't prioritize: cross-org and segment benchmarking, an action layer with guardrails, and push-first delivery. If they build the checks, we're still the layer that acts and compares.

**"Continuous scanning of 50,000 orgs — won't you blow through API limits?"**
That's the constraint I designed the scheduler around. Each org gets its own API rate budget, scans spread across a window with per-org jitter, and there's a circuit breaker on the client. Criticals get near-real-time event streams; everything else runs daily. We spend the customer's quota as carefully as if it were our own.

**"What does it cost, and what's the ROI?"**
Priced per-org, per-month. One prevented audit finding, or one admin-hour a day given back, pays for it. You land on security posture — the finding class with the clearest cost of inaction — and expand on benchmarking.

**"You called the log 'immutable' — immutable how?"**
Append-only today, by convention — I truncate it in setup, so it's not literally immutable yet. In production it's a hash-chained, WORM-backed store — QLDB or S3 Object Lock — so it's tamper-evident for compliance. I won't oversell what's running.

---

## Command quick-reference
*Everything runs from `/Users/omprakash.mishra/workspace/claude_code_salesforce_customer_health` unless noted.*

| Beat | Command |
|---|---|
| Compare (opener; silent only if `demo.env` NOT sourced in this shell) | `python3 agent.py --compare-all` |
| **Hero** (all channels + Tier-2 prompts) | `source demo.env && python3 agent.py --run-now --persona high_risk` |
| Offline / no-prompt fallback | `source demo.env && python3 agent.py --run-now --persona high_risk --no-action` |
| Metrics (actions block only) | `curl -s localhost:5001/metrics | python3 -c 'import sys,json; print(json.dumps(json.load(sys.stdin)["actions"], indent=2))'` |
| REST API (auto-loads demo.env) | `source demo.env && python3 agent.py --serve` → `:5001` |
| Webhook viewer | `python3 local_webhook_viewer.py` → `:8787` (reset: `curl -s -X POST localhost:8787/webhooks/reset`) |
| UI (auto-loads demo.env) | `cd ui && npm run serve` → `:4173` |

*Reminders: `--run-now` needs explicit `source demo.env`; `--serve` and the UI load it themselves. Keep the stage terminal un-sourced until Beat 2 so the opener stays silent. In the UI, prove the relay with Send Email / Send Webhook, not Post to Slack.*
