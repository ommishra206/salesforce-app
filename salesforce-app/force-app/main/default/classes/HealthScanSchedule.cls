/**
 * HealthScanSchedule — the cadence. Schedule with:
 *   System.schedule('Daily Health Scan', '0 0 6 * * ?', new HealthScanSchedule());
 * Runs the scan on the high-risk org and dispatches to all channels.
 */
public with sharing class HealthScanSchedule implements Schedulable {
    public void execute(SchedulableContext ctx) {
        HealthScanService.Report rpt = HealthScanService.scan('RedAlert');
        HealthAlertDispatcher.dispatch(rpt, null);
    }
}
