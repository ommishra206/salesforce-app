# Headless Customer Health Agent — Slide-by-Slide Speaker Script
*Senior PM, Customer Health Platform · case-study walkthrough (~10 min). Each slide: what's on screen, then what to say.*

**Timing guide:** Slides 2–3 (problem + why headless) ≈ 2 min · Slides 4–7 (who / detect / surface / act) ≈ 3.5 min · Slides 8–12 (trust / architecture / segments / scale / metrics) ≈ 3 min · Slides 13–15 (honesty / demo / close) ≈ 1.5 min. If short on time, the cuttable slides are 9 (architecture) and 14 (demo flow, if you're demoing live anyway).

---

## Slide 1 — Title
**On screen:** Headless Customer Health Agent · "delivers value with no UI to log into" · built native on Salesforce, 60 tests / 89% coverage, live in an org.

**Say:** "Hi, I'm Om. Over the next ten minutes I'll cover the four things the brief asks for — what the agent detects, how it surfaces findings, whether and how it takes action under guardrails, and who it's for plus how I'd measure success without a UI — then trust, segments, and scale. The one thing to know up front: this is not a mockup. Everything runs inside a live Salesforce Agentforce org — real Apex, real Lightning components, a real Agentforce agent, real scheduled jobs, 60 passing tests. And I'll be explicit about what's real versus the productionization step, because drawing that line is part of the product judgment."

## Slide 2 — The Problem
**On screen:** Orgs drift silently; discovered reactively; the verbatim case quote — "Admins don't have time to check dashboards."

**Say:** "The core problem: enterprise Salesforce environments degrade silently. The failure mode isn't a crash — it's slow drift that's invisible until something expensive forces you to look. And here's the binding constraint, straight from the brief: admins don't have time to check dashboards. That single line rules out an entire class of solutions — anything that requires someone to remember to look has already lost. So the design question isn't 'what's the best dashboard.' It's 'what delivers value when nobody is looking.'"

## Slide 3 — Why headless, not a dashboard
**On screen:** Two columns — Dashboard (pull) vs Headless agent (push + act). Tagline: "a place you have to go" vs "a colleague who tells you."

**Say:** "The brief explicitly asks: why headless over a traditional dashboard? My answer is from first principles. The scarce resource isn't information — it's admin attention. A dashboard adds one more thing to check; it doesn't remove the need to check. Headless inverts that: the system spends its own attention so the human doesn't have to. Push the finding to where they already are, and — where it's safe — act on it. The dashboard becomes optional, an audit surface, not the product. The line I'd leave you with: a dashboard is a place you have to go; this is a colleague who tells you."

## Slide 4 — Who it's for + the actor model
**On screen:** My Org (customer admin, single-tenant, ships) vs Portfolio (vendor CS, internal). Distribution = managed package per org.

**Say:** "Two audiences, and getting this right drove a real architecture decision. The customer's own admin sees a single-tenant view — only their org, ever. That's what ships. Separately, our own Customer Success team needs a cross-customer view for renewals and at-risk triage — but a customer must never see another customer's data. So the product is two distinct surfaces, not one screen with a dropdown. And the distribution model makes isolation real: it's a managed package installed inside each customer's org — the way AppOmni or Salesforce's own Security Center ship — so isolation is enforced by the org boundary, not by our code being careful."

## Slide 5 — What it detects
**On screen:** Four weighted categories — Security 40% · Performance 25% · Technical debt 20% · Unused resources 15% → 0–100 score → grade → status.

**Say:** "What does it detect? Four categories from the brief, each weighted by how much it moves real enterprise risk — security at forty percent down to unused resources at fifteen. Those roll up into a single score, a letter grade, and a status. Two things I'd stress. First, it's deterministic and explainable — not a black-box number; every point traces to a named finding, so an admin sees exactly why they're a B. Second, the weights aren't universal — they're the per-segment knob I'll come back to, because a bank and a startup don't agree on what 'healthy' means."

## Slide 6 — How it surfaces findings
**On screen:** Push channels 1–5 (bell/mobile, email, Slack, generic webhook, self-service) + the routing matrix (category × severity → channel).

**Say:** "The brief lists Slack, email, API, webhooks — I cover all of them plus one extension. In-app and mobile via a native Custom Notification, email digests, real-time Slack, and a single generic webhook that reaches anything speaking JSON — Teams, PagerDuty, ServiceNow, a SIEM. The fifth matters: admins add their own channel from the UI, no deploy. But push only works if it's trusted, and trust dies with noise. So there's a routing matrix — category by severity maps to channels — so a critical security finding pages Slack and email, while a low-severity cleanup item never wakes anyone. That routing is what earns the product the right to be push-based."

## Slide 7 — Can it take action? (tiers)
**On screen:** Tier 1 Auto · Tier 2 Approve · Tier 3 Recommend. Honest boundary banner at the bottom.

**Say:** "Can it act? Yes — but authority is scoped to blast radius, which is the heart of the trust model. Tier 1 is zero-risk and reversible, so it just does it and logs it. Tier 2 is reversible but consequential — deactivating a dormant admin — so it proposes and waits for a named human, and the decision is recorded with who and when. Tier 3 is irreversible or org-wide, so it only recommends. Now the honest part, and I'd say this out loud: today Tier-2 approval captures the governed decision and the audit trail, but wiring 'approved' to the actual live mutation is a deliberate productionization step — I didn't fire destructive actions against synthetic data. Drawing that line on purpose is the point, not a gap."

## Slide 8 — Trust & safety
**On screen:** Five points — authority scales with reversibility · human-in-the-loop · auditable · governed AI (Einstein Trust Layer) · least privilege.

**Say:** "The brief asks directly: how do you handle trust when an agent acts autonomously? Five answers. One — authority scales with reversibility; that's what the tiers encode. Two — anything consequential requires a named human, and that decision happens in Salesforce with full evidence, not a one-tap Slack button with no context and no real audit. Three — everything is auditable: who decided what, when, and every push logged. Four — the AI itself is governed; Agentforce runs inside the Einstein Trust Layer, so no training on customer data, with PII and toxicity guardrails. Five — least privilege: it's a permission set you can read and revoke. Trust isn't a feature here; it's the architecture."

## Slide 9 — Architecture (cuttable if short)
**On screen:** Pipeline Scheduled Apex → Scan → Findings → Router → Channels. One @InvocableMethod called by both Agentforce AND Flow. Config as data.

**Say:** "On feasibility: I built this on the platform's own primitives, not a bolt-on. A scheduled Apex job runs the scan on a cadence; the scan produces findings; a router applies the matrix; native channels deliver. The keystone decision is that the scan is one invocable action called by both an Agentforce agent and a plain Flow — so the AI is the brain and the natural-language layer, but it's swappable: a customer with no Agentforce license still gets the entire product through Flow. And all the behavior is config-as-data — Custom Metadata, a Custom Setting, Custom Objects — so admins tune it in Setup with no code, and the job re-reads config every run, so changes take effect with no redeploy."

## Slide 10 — Different segments, different "health"
**On screen:** Bank vs startup weighting; same engine, per-segment weight profiles; routing presets. Principle: "Don't fork the product per segment. Parameterize it."

**Say:** "The brief flags that different segments define health differently, and that's right. A bank cares about security posture far more than whether config is tidy; a startup cares about velocity and not drowning in tech debt. The wrong move is to build a different product per segment. The right move is one universal detection engine, with the scoring weights and routing posture as configuration — applied as a profile at onboarding. So a retailer's 94 and a bank's 94 mean different things by design. And I give admins presets — security-first, minimal, sensible — so they choose a posture rather than hand-tuning twelve routing cells."

## Slide 11 — Scale: 1 → 50,000 orgs
**On screen:** Big "100" = max scheduled Apex jobs per org → one lightweight self-gating job per org. Jitter · per-org API budget · package install.

**Say:** "Scale is where the platform pushes back, and I love this part because the constraint writes the design for you. Salesforce caps you at a hundred scheduled Apex jobs per org. So one central job per customer is impossible — not hard, impossible. The only thing that scales is what I built: one lightweight job inside each installed org, reading its own config each run, acting only if it's due. That gives natural isolation, it runs inside each customer's own API budget so we never burn their quota, you jitter the schedules so 50,000 orgs don't stampede, and rollout is just package installs — linear and isolated. The scale answer isn't 'add infrastructure'; it's that the platform's limits force the correct architecture."

## Slide 12 — Measuring success without a UI
**On screen:** Outcome metrics (score trend, MTTA, % criticals resolved, repeat-finding rate) vs Adoption metrics (automation-enabled %, deep-link CTR, approved vs recommended, retention/expansion).

**Say:** "Last of the four brief questions: how do you measure success with no UI? You reframe the metric. You can't count logins or time-on-page — that's the whole point. So I split it. Outcome metrics: is the median health score trending up, how fast do criticals get acknowledged, what percent get resolved in SLA, is the same finding recurring. Adoption metrics: what percent of orgs leave automation enabled — that's the real trust signal — click-through on the deep links we push, the ratio of actions approved versus merely recommended, and ultimately retention and expansion of monitored orgs. The north star: a headless product succeeds when value gets acknowledged and acted on, and when people trust it enough to leave it running."

## Slide 13 — What's real vs. productionization
**On screen:** Two columns — Real & live (scoring, push, self-service channels, scheduling, agent+Flow, approvals+audit, routing, Setup config page, 60 tests) vs Productionization (live Tooling/Metadata scan, wire Tier-2 execution, per-segment profiles, package hardening).

**Say:** "I lead with this because it's the truth and it's disarming. Everything about the mechanism is real and running in a live org — scoring, native push across four channel types, self-service channels, real scheduled automation, an Agentforce agent with a Flow fallback, tiered approvals with an audit trail, the routing matrix, a native Setup config page, 60 passing tests at 89 percent coverage. What's deliberately not real yet: the scanned dataset is synthetic personas rather than a live Tooling-API scan, and Tier-2 execution stops at the recorded decision. Those are two clearly-scoped hops, and I can tell you exactly what each takes. Naming that boundary precisely is a product-judgment signal — the opposite of a demo that overclaims."

## Slide 14 — The live demo, in four beats
**On screen:** 1) Customer Health Setup → toggle a policy setting, Save writes real Custom Metadata · 2) My Org Run Scan Now → pushes to Slack/email · 3) Agentforce "Run a health scan for RedAlert Corp" · 4) Approve a Tier-2 finding → Recent Decisions.

**Say:** "If I'm demoing live, this is the run of show. Beat one: on the Customer Health Setup page I flip a setting and click Save — that's a real Metadata API write to Health_Monitor_Config__mdt, not a mock form, and I'll prove it in Setup under Custom Metadata Types a few seconds later. Beat two: in My Org I click Run Scan Now — the score and findings come back from Apex, and it genuinely pushes to Slack and email; I'll show the message land. Beat three: I ask the Agentforce agent in plain English to scan RedAlert Corp, and you watch the trace call my Apex and return real JSON. Beat four: I approve a Tier-2 finding and it moves into Recent Decisions with my name and a timestamp. Four beats, all live. Keep Setup's Custom Metadata Types and Scheduled Jobs tabs pre-opened as the receipts."

## Slide 15 — Close
**On screen:** "We didn't build a better dashboard. We built the thing that means you never needed one." · "It already ran — in a live org — while we were talking about it."

**Say:** "To land it: the binding constraint was never information — it was attention. A dashboard asks for more of the scarce thing. A headless agent removes the need for it. It detects across four weighted dimensions, pushes signal to where admins already are, acts within blast-radius tiers, governs itself with a real audit trail and the Trust Layer, and scales precisely because the platform's limits force a per-org self-gating design. And it's not a slide — it ran in a live org while we talked. Happy to go deeper on trust, the scale math, or the productionization plan. Thank you."

---

## Likely interviewer questions — quick answers
- **"Is it scanning a real org?"** Scoring, delivery, scheduling, agent, and UI are all real Salesforce mechanics in a live org. The scanned *dataset* is deterministic synthetic personas; swapping in live Tooling/Metadata API queries is the productionization step.
- **"Does approving actually deactivate the user?"** Today it records the governed decision + audit trail; it does not execute the mutation. In production, Approve enqueues a remediation Apex action keyed to the finding type. I deliberately didn't fire destructive actions against synthetic records.
- **"Why not Approve/Reject buttons in Slack?"** A plain incoming webhook is one-way; interactive buttons need a Slack app + public callback + signature verification — and, more importantly, a blind one-tap chat approval has no evidence or audit at decision time. Slack signals; Salesforce is where you decide, with your name on it.
- **"Why Agentforce and not just Apex?"** Apex is the deterministic engine; Agentforce adds the natural-language layer and planner, governed by the Trust Layer. I kept the action reusable so a Flow drives identical logic without Agentforce.
- **"How does it scale to 50,000 orgs?"** 100 scheduled-jobs-per-org cap makes one-job-per-customer impossible; the only pattern that scales is one lightweight per-org job that reads its own config and self-gates — which is what's built.
- **"Why is routing a Custom Setting, not Custom Metadata?"** CMDT can't take runtime DML; the routing matrix needs live click-to-save writes, so it's a List Custom Setting. Right storage type per how each piece is actually edited.
