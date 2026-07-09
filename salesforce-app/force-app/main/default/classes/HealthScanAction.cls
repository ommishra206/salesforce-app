/**
 * HealthScanAction — the single asset both an Agentforce Action and a Flow call.
 * Exposes the health scan as an @InvocableMethod. The label/description strings
 * are load-bearing: the Agentforce planner reads them to decide when to invoke.
 */
public with sharing class HealthScanAction {

    public class Request {
        @InvocableVariable(label='Org persona' description='Which org to scan: GreenField, RedAlert, or BigCo.' required=false)
        public String orgPersona;
    }

    public class Result {
        @InvocableVariable(label='Score' description='Overall health score from 0 to 100.') public Decimal score;
        @InvocableVariable(label='Grade' description='Letter grade: A, B, C, D, or F.') public String grade;
        @InvocableVariable(label='Status' description='Overall status: HEALTHY, NEEDS_ATTENTION, AT_RISK, or CRITICAL.') public String status;
        @InvocableVariable(label='Critical count' description='Number of critical findings detected.') public Integer criticalCount;
        @InvocableVariable(label='Summary' description='One-sentence summary of the scan result.') public String summary;
    }

    @InvocableMethod(
        label='Run Customer Health Scan'
        description='Use when the user asks to run a health scan, check org health, or score customer health. Returns the health score, letter grade, status, critical-finding count, and a summary.'
        category='Customer Health'
    )
    public static List<Result> run(List<Request> requests) {
        List<Result> results = new List<Result>();
        for (Request req : requests) {
            HealthScanService.Report rpt = HealthScanService.scan(req == null ? null : req.orgPersona);
            Result res = new Result();
            res.score = rpt.score;
            res.grade = rpt.grade;
            res.status = rpt.status;
            res.criticalCount = rpt.criticalCount;
            res.summary = rpt.summary;

            // Push to the configured channels so an agent-driven scan actually DELIVERS.
            // NOTE: no approval sync here — the agent scans Portfolio personas (RedAlert…),
            // and the approvals queue is THIS org's Tier-2 guardrail (populated only by the
            // real My Org scan + the scheduled job). Defensive: a delivery hiccup must never
            // fail the agent's reply.
            try {
                Health_Monitor_Config__mdt cfg = Health_Monitor_Config__mdt.getInstance('Default_Config');
                HealthAlertDispatcher.dispatchWithConfig(rpt, cfg);
            } catch (Exception e) {
                System.debug(LoggingLevel.WARN, 'Agent scan dispatch skipped: ' + e.getMessage());
            }

            results.add(res);
        }
        return results;
    }
}
