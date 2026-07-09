/**
 * HealthScanService — the health-scan + scoring engine, ported from the Python
 * prototype (scoring.py). Deterministic mock personas stand in for a live org
 * scan; the scoring math is identical:
 *   weight     = severityWeight(info=1, warning=3, critical=10) * confidence
 *   penalty    = sum(weight) per category
 *   catScore   = max(0, 100 - min(penalty * 5, 100))
 *   overall    = sum(catScore * categoryWeight)
 *   grade      = A>=90 B>=75 C>=60 D>=40 else F
 *   status     = CRITICAL if criticalCount>=3, else by score band
 */
public with sharing class HealthScanService {

    // ---- category weights (must mirror scoring.py) ----
    static final Map<String, Decimal> CATEGORY_WEIGHTS = new Map<String, Decimal>{
        'security'         => 0.40,
        'performance'      => 0.25,
        'technical_debt'   => 0.20,
        'unused_resources' => 0.15
    };
    static final Map<String, Integer> SEVERITY_WEIGHTS = new Map<String, Integer>{
        'info' => 1, 'warning' => 3, 'critical' => 10
    };

    // ---- data shapes (annotated so the LWC can consume them) ----
    public class Finding {
        @AuraEnabled public String category;
        @AuraEnabled public String severity;      // info | warning | critical
        @AuraEnabled public String title;
        @AuraEnabled public String description;
        @AuraEnabled public String suggestedAction;
        @AuraEnabled public Decimal confidence;    // 0..1
        @AuraEnabled public Integer tier;          // 1 auto | 2 approve | 3 recommend
        public Finding(String cat, String sev, String ttl, String descr, String action, Decimal conf, Integer t) {
            this.category = cat; this.severity = sev; this.title = ttl;
            this.description = descr; this.suggestedAction = action; this.confidence = conf; this.tier = t;
        }
    }

    public class CategoryScore {
        @AuraEnabled public String category;
        @AuraEnabled public Decimal score;
        @AuraEnabled public Integer findingCount;
        @AuraEnabled public Integer criticalCount;
    }

    public class Report {
        @AuraEnabled public String persona;
        @AuraEnabled public String orgName;
        @AuraEnabled public Decimal score;
        @AuraEnabled public String grade;
        @AuraEnabled public String status;
        @AuraEnabled public Integer totalFindings;
        @AuraEnabled public Integer criticalCount;
        @AuraEnabled public Integer warningCount;
        @AuraEnabled public Integer infoCount;
        @AuraEnabled public List<CategoryScore> categoryScores;
        @AuraEnabled public List<Finding> findings;
        @AuraEnabled public String summary;
    }

    // ---- org name per persona ----
    static final Map<String, String> ORG_NAMES = new Map<String, String>{
        'GreenField' => 'GreenField Industries',
        'RedAlert'   => 'RedAlert Corp',
        'BigCo'      => 'BigCo Enterprises'
    };

    /** Public entry point used by the invocable action, schedule, and LWC. */
    public static Report scan(String persona) {
        if (String.isBlank(persona) || !ORG_NAMES.containsKey(persona)) {
            persona = 'RedAlert';
        }
        List<Finding> findings = findingsFor(persona);
        return score(persona, ORG_NAMES.get(persona), findings);
    }

    /** Score an externally-supplied finding set (e.g. a REAL live-org scan) under the
     *  exact same model, but with a real org name instead of a mock persona. All four
     *  categories evaluated — the historical behavior. */
    public static Report buildReport(String persona, String orgName, List<Finding> findings) {
        return score(persona, orgName, findings, CATEGORY_WEIGHTS.keySet());
    }

    /** Same, but only the enabled detection categories are scored — the overall score
     *  renormalizes over them and findings in disabled categories are dropped from the
     *  report. Driven by the Detection Categories toggles on the Customer Health Setup
     *  page (Health_Monitor_Config__mdt), resolved via enabledCategoriesFromConfig(). */
    public static Report buildReport(String persona, String orgName, List<Finding> findings, Set<String> enabledCategories) {
        return score(persona, orgName, findings, enabledCategories);
    }

    /** Translate the four Detect_* metadata toggles into the set of category keys the
     *  scorer understands. A null/unset toggle counts as ON — so a fresh install and the
     *  original behavior both scan everything; only an explicit false disables a category.
     *  Never returns empty (disabling all four falls back to all four), so the scorer
     *  never "scans nothing" and never divides by zero. */
    public static Set<String> enabledCategoriesFromConfig(Health_Monitor_Config__mdt cfg) {
        Set<String> enabled = new Set<String>();
        if (cfg == null || cfg.Detect_Security__c != false)         enabled.add('security');
        if (cfg == null || cfg.Detect_Performance__c != false)      enabled.add('performance');
        if (cfg == null || cfg.Detect_Technical_Debt__c != false)   enabled.add('technical_debt');
        if (cfg == null || cfg.Detect_Unused_Resources__c != false) enabled.add('unused_resources');
        return enabled.isEmpty() ? CATEGORY_WEIGHTS.keySet() : enabled;
    }

    /** LWC-callable wrapper (cacheable read). */
    @AuraEnabled(cacheable=true)
    public static Report runScan(String persona) {
        return scan(persona);
    }

    /** LWC-callable list of the three personas for the picker (non-cacheable so
     *  "Re-run scan" actually re-executes rather than serving the client cache). */
    @AuraEnabled
    public static List<Report> scanAll() {
        return new List<Report>{ scan('GreenField'), scan('RedAlert'), scan('BigCo') };
    }

    // ---- scoring (mirrors scoring.py) ----
    // 3-arg overload kept for callers that always score every category (mock personas).
    static Report score(String persona, String orgName, List<Finding> findings) {
        return score(persona, orgName, findings, CATEGORY_WEIGHTS.keySet());
    }

    static Report score(String persona, String orgName, List<Finding> findings, Set<String> enabledCategories) {
        Set<String> enabled = (enabledCategories == null || enabledCategories.isEmpty())
            ? CATEGORY_WEIGHTS.keySet() : enabledCategories;

        // A disabled category is not scored AND its findings are dropped from the report,
        // so a switched-off detector genuinely stops looking. Findings in categories the
        // engine doesn't weight (defensive) are kept so nothing silently disappears.
        List<Finding> scoped = new List<Finding>();
        for (Finding f : findings) {
            if (!CATEGORY_WEIGHTS.containsKey(f.category) || enabled.contains(f.category)) {
                scoped.add(f);
            }
        }

        Map<String, List<Finding>> byCat = new Map<String, List<Finding>>();
        for (String cat : CATEGORY_WEIGHTS.keySet()) { byCat.put(cat, new List<Finding>()); }
        for (Finding f : scoped) {
            if (byCat.containsKey(f.category)) { byCat.get(f.category).add(f); }
        }

        List<CategoryScore> catScores = new List<CategoryScore>();
        Decimal weightedSum = 0;   // Σ (categoryScore × weight) over enabled categories
        Decimal weightTotal = 0;   // Σ (weight) over enabled categories — the renormalizer
        Integer critTotal = 0, warnTotal = 0, infoTotal = 0;

        for (String cat : CATEGORY_WEIGHTS.keySet()) {
            if (!enabled.contains(cat)) { continue; }   // detection disabled — omit entirely
            List<Finding> fs = byCat.get(cat);
            Decimal penalty = 0;
            Integer c = 0, w = 0, i = 0;
            for (Finding f : fs) {
                penalty += SEVERITY_WEIGHTS.get(f.severity) * f.confidence;
                if (f.severity == 'critical') c++;
                else if (f.severity == 'warning') w++;
                else i++;
            }
            Decimal capped = (penalty * 5) > 100 ? 100 : (penalty * 5);
            Decimal raw = 100 - capped;
            if (raw < 0) raw = 0;
            raw = raw.setScale(1);

            CategoryScore cs = new CategoryScore();
            cs.category = cat; cs.score = raw; cs.findingCount = fs.size(); cs.criticalCount = c;
            catScores.add(cs);
            weightedSum += raw * CATEGORY_WEIGHTS.get(cat);
            weightTotal += CATEGORY_WEIGHTS.get(cat);
            critTotal += c; warnTotal += w; infoTotal += i;
        }
        // Renormalize over the enabled categories so switching one off doesn't silently
        // inflate the score (with all four on, weightTotal == 1.0 → identical to before).
        Decimal overall = (weightTotal == 0) ? 0 : (weightedSum / weightTotal);
        overall = overall.setScale(1);

        Report r = new Report();
        r.persona = persona;
        r.orgName = orgName;
        r.score = overall;
        r.grade = grade(overall);
        r.status = status(overall, critTotal);
        r.totalFindings = scoped.size();
        r.criticalCount = critTotal;
        r.warningCount = warnTotal;
        r.infoCount = infoTotal;
        r.categoryScores = catScores;
        r.findings = scoped;
        r.summary = r.orgName + ' — health ' + overall + '/100 (Grade ' + r.grade + '), status ' + r.status
            + '. ' + critTotal + ' critical, ' + warnTotal + ' warning, ' + infoTotal + ' info.';
        return r;
    }

    static String grade(Decimal s) {
        if (s >= 90) return 'A';
        if (s >= 75) return 'B';
        if (s >= 60) return 'C';
        if (s >= 40) return 'D';
        return 'F';
    }
    static String status(Decimal s, Integer crit) {
        if (crit >= 3) return 'CRITICAL';
        if (s >= 85) return 'HEALTHY';
        if (s >= 65) return 'NEEDS_ATTENTION';
        if (s >= 40) return 'AT_RISK';
        return 'CRITICAL';
    }

    // ---- deterministic mock findings per persona (stands in for a live org scan) ----
    static List<Finding> findingsFor(String persona) {
        List<Finding> f = new List<Finding>();
        if (persona == 'GreenField') {
            return f; // clean org — no findings → 100 / A / HEALTHY
        }
        if (persona == 'RedAlert') {
            // security → 0 (many criticals)
            f.add(new Finding('security','critical','Dormant admin account: Charlie Diaz','Privileged user inactive 210 days but still holds System Administrator.','Deactivate or downgrade the account.',0.96,2));
            f.add(new Finding('security','critical','Dormant admin account: Dana Fox','Ex-employee, inactive 365 days, still active with admin rights.','Deactivate immediately — top attack vector.',0.98,2));
            f.add(new Finding('security','critical','Overly broad permission set: TempDevAccess_2021','Grants ModifyAllData + ManageUsers to 12 users; unused 195 days.','Revoke; apply least privilege.',0.95,2));
            f.add(new Finding('security','critical','Overly broad permission set: MigrationAccess_Q2','Grants ModifyAllData to 8 users; unused 250 days.','Audit and revoke.',0.95,2));
            f.add(new Finding('security','critical','MFA disabled for 2 admins','Violates Salesforce security baseline.','Enforce MFA for all admins.',0.90,1));
            f.add(new Finding('security','warning','3 connected apps request broad OAuth scopes','Full access scopes with stale owner metadata.','Review and scope down.',0.85,2));
            // performance → 0
            f.add(new Finding('performance','critical','Daily API usage at 87% of limit','870,000 of 1,000,000 calls consumed.','Investigate top consumers before saturation.',0.90,3));
            f.add(new Finding('performance','critical','Governor limit breaches in Apex','Recurring SOQL-101 and CPU-timeout errors in production logs.','Refactor bulkification hot spots.',0.88,3));
            f.add(new Finding('performance','warning','Data storage at 82%','Approaching storage limit.','Archive or purge stale data.',0.80,3));
            // technical_debt → low
            f.add(new Finding('technical_debt','warning','14 unused custom fields','Fields with no reads in 180 days.','Deprecate after owner review.',0.80,3));
            f.add(new Finding('technical_debt','warning','Orphaned flow: Lead_Legacy_Router','No runs in 240 days; no active trigger.','Deactivate and archive.',0.80,2));
            f.add(new Finding('technical_debt','warning','40 unused Apex classes','No references or invocations detected.','Remove dead code.',0.80,3));
            f.add(new Finding('technical_debt','warning','Hardcoded record IDs in Apex','Environment-specific IDs baked into 9 classes.','Externalize to Custom Metadata.',0.75,3));
            f.add(new Finding('technical_debt','warning','Circular flow dependencies','Two flows invoke each other recursively.','Break the cycle.',0.75,2));
            f.add(new Finding('technical_debt','warning','Duplicate validation rules on Account','Conflicting rules raise maintenance cost.','Consolidate.',0.70,3));
            f.add(new Finding('technical_debt','warning','No change tracking / source control','Direct-in-prod changes, no deployment trail.','Adopt source-driven deployment.',0.80,3));
            f.add(new Finding('technical_debt','info','Apex without assertions','Test classes assert nothing in 6 classes.','Add meaningful assertions.',0.70,3));
            // unused_resources → moderate
            f.add(new Finding('unused_resources','warning','9 stale reports','Not viewed in 200+ days.','Archive.',0.75,1));
            f.add(new Finding('unused_resources','warning','12 stale list views','Not used in 200+ days.','Remove.',0.70,3));
            f.add(new Finding('unused_resources','warning','20 inactive users holding licenses','No login in 90+ days, licenses consumed.','Reclaim licenses.',0.80,2));
            f.add(new Finding('unused_resources','info','4 unused dashboards','No views in 180 days.','Review with owners.',0.70,3));
            return f;
        }
        // BigCo — bloated but operationally stable
        f.add(new Finding('security','critical','Legacy integration user with broad access','Service account with ModifyAllData, password never expires.','Rotate and scope down.',0.88,2));
        f.add(new Finding('security','critical','Guest user profile over-permissioned','Community guest can read sensitive objects.','Tighten guest sharing.',0.85,2));
        f.add(new Finding('security','critical','Sharing rule exposes all Opportunities org-wide','Public read/write on Opportunity.','Restrict — Tier-3 human decision.',0.90,3));
        f.add(new Finding('security','warning','12 profiles with View All Data','Excess broad-visibility profiles.','Consolidate with permission sets.',0.80,2));
        f.add(new Finding('technical_debt','warning','340 unused custom fields','Large tech-debt surface slows audits.','Bulk-deprecate after review.',0.85,3));
        f.add(new Finding('technical_debt','warning','22 orphaned flows','Inactive automations lingering.','Archive.',0.80,2));
        f.add(new Finding('technical_debt','warning','Duplicate validation rules on Account','Conflicting rules increase maintenance.','Consolidate.',0.75,3));
        f.add(new Finding('unused_resources','warning','60 stale reports','Unviewed 200+ days.','Archive in bulk.',0.80,1));
        f.add(new Finding('unused_resources','warning','15 unused permission sets','Assigned to nobody.','Remove.',0.80,2));
        f.add(new Finding('unused_resources','info','8 unused dashboards','No recent views.','Review.',0.70,3));
        f.add(new Finding('performance','info','Batch jobs cluster at midnight','Scheduling contention risk.','Stagger schedules.',0.65,3));
        return f;
    }
}
