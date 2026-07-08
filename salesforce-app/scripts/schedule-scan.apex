// Anonymous Apex — schedule the daily 6 AM health scan (the cadence).
// Usage: sf apex run --file scripts/schedule-scan.apex --target-org devorg
System.schedule('Daily Health Scan', '0 0 6 * * ?', new HealthScanSchedule());
System.debug('=== scheduled: Daily Health Scan at 06:00 (see Setup -> Scheduled Jobs)');
