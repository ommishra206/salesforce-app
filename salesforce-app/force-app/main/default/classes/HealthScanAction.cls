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
        @InvocableVariable(label='Score') public Decimal score;
        @InvocableVariable(label='Grade') public String grade;
        @InvocableVariable(label='Status') public String status;
        @InvocableVariable(label='Critical count') public Integer criticalCount;
        @InvocableVariable(label='Summary') public String summary;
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
            results.add(res);
        }
        return results;
    }
}
