/**
 * HealthOrgScanService — a REAL scan of the org this package is installed in, using
 * live SOQL + OrgLimits (no mock personas). This is what powers the "My Org" tab and
 * the scheduled job, so the demo can show the scan actually ran in *this* org
 * (real name + Org Id + real findings).
 *
 * The checks are intentionally the low-false-positive, standard-SOQL ones — dormant /
 * never-logged users, standalone Modify-All-Data permission sets, API + storage
 * headroom. Deeper detection (unused fields, orphaned flows, deprecated API versions)
 * needs the Tooling/Metadata API — that's the same productionization step noted for
 * swapping the mock personas; the mechanism here is fully real.
 */
public with sharing class HealthOrgScanService {

    public static HealthScanService.Report scanThisOrg() {
        Organization org = [SELECT Id, Name FROM Organization LIMIT 1];
        // Which detection categories are switched on (Customer Health Setup page).
        Set<String> enabledCategories = HealthScanService.enabledCategoriesFromConfig(
            HealthMonitoringAdmin.getConfig());
        List<HealthScanService.Finding> findings = new List<HealthScanService.Finding>();

        // Unused resources — active users that have never logged in (licenses at risk)
        Integer neverLogged = [SELECT COUNT() FROM User WHERE IsActive = true AND LastLoginDate = null];
        if (neverLogged > 0) {
            findings.add(new HealthScanService.Finding('unused_resources', 'warning',
                neverLogged + ' active user(s) have never logged in',
                'Active users consuming licenses with no login on record.',
                'Review; deactivate or reclaim the licenses.', 0.90, 2));
        }

        // Security — dormant active accounts (no login in 90+ days)
        Integer dormant = [SELECT COUNT() FROM User WHERE IsActive = true AND LastLoginDate < LAST_N_DAYS:90];
        if (dormant > 0) {
            findings.add(new HealthScanService.Finding('security', 'warning',
                dormant + ' active user(s) inactive 90+ days',
                'Stale active accounts widen the attack surface.',
                'Review and deactivate dormant accounts.', 0.90, 2));
        }

        // Security — standalone permission sets granting Modify All Data
        Integer modAll = [SELECT COUNT() FROM PermissionSet WHERE PermissionsModifyAllData = true AND IsOwnedByProfile = false];
        if (modAll > 0) {
            findings.add(new HealthScanService.Finding('security', 'critical',
                modAll + ' permission set(s) grant Modify All Data',
                'Broad data access via standalone permission sets.',
                'Audit assignments; apply least privilege.', 0.85, 2));
        }

        // Performance — daily API headroom
        System.OrgLimit api = OrgLimits.getMap().get('DailyApiRequests');
        if (api != null && api.getLimit() > 0) {
            Decimal pct = ((Decimal) api.getValue() / api.getLimit()) * 100;
            if (pct >= 80) {
                findings.add(new HealthScanService.Finding('performance', 'critical',
                    'Daily API usage at ' + pct.setScale(0) + '% of limit',
                    api.getValue() + ' of ' + api.getLimit() + ' calls consumed today.',
                    'Investigate top consumers before saturation.', 0.90, 3));
            } else if (pct >= 60) {
                findings.add(new HealthScanService.Finding('performance', 'warning',
                    'Daily API usage at ' + pct.setScale(0) + '% of limit',
                    api.getValue() + ' of ' + api.getLimit() + ' calls consumed today.',
                    'Monitor API consumption.', 0.85, 3));
            }
        }

        // Performance — data storage headroom
        System.OrgLimit storage = OrgLimits.getMap().get('DataStorageMB');
        if (storage != null && storage.getLimit() > 0) {
            Decimal pct = ((Decimal) storage.getValue() / storage.getLimit()) * 100;
            if (pct >= 75) {
                findings.add(new HealthScanService.Finding('performance', 'warning',
                    'Data storage at ' + pct.setScale(0) + '% of limit',
                    storage.getValue() + ' of ' + storage.getLimit() + ' MB used.',
                    'Archive or purge stale data.', 0.80, 3));
            }
        }

        return HealthScanService.buildReport('MyOrg', org.Name, findings, enabledCategories);
    }
}
