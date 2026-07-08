// Anonymous Apex — run one scan and push findings to all channels.
// Usage: sf apex run --file scripts/run-scan.apex --target-org devorg
HealthScanService.Report rpt = HealthScanService.scan('RedAlert');   // GreenField | RedAlert | BigCo
System.debug('=== ' + rpt.summary);
HealthAlertDispatcher.DispatchResult res = HealthAlertDispatcher.dispatch(rpt, null);
System.debug('=== delivery: ' + res.message);
