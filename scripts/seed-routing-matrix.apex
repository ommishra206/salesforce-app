// Anonymous Apex — seed the routing matrix with the "sensible defaults" preset.
// Usage: sf apex run --file scripts/seed-routing-matrix.apex --target-org devorg
List<HealthRoutingService.Cell> matrix = HealthRoutingService.applyPreset('sensible');
System.debug('=== routing matrix seeded: ' + matrix.size() + ' cells (sensible preset)');
System.debug('=== other presets: security-first, minimal — HealthRoutingService.applyPreset(name)');
