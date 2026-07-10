@IsTest
private class HealthOrgScanServiceTest {

    @IsTest static void scanReturnsThisOrgReport() {
        Test.startTest();
        HealthScanService.Report r = HealthOrgScanService.scanThisOrg();
        Test.stopTest();

        System.assertNotEquals(null, r, 'a report is returned');
        System.assertEquals('MyOrg', r.persona, 'real scan uses the MyOrg persona key');
        System.assert(String.isNotBlank(r.orgName), 'reports the real org name');
        System.assert(r.score >= 0 && r.score <= 100, 'score in range');
        System.assertNotEquals(null, r.grade);
        System.assertNotEquals(null, r.status);
        // Every finding uses the real taxonomy so routing + scoring work unchanged.
        for (HealthScanService.Finding f : r.findings) {
            System.assert(new Set<String>{ 'security','performance','technical_debt','unused_resources' }.contains(f.category), 'valid category: ' + f.category);
            System.assert(new Set<String>{ 'info','warning','critical' }.contains(f.severity), 'valid severity: ' + f.severity);
        }
    }
}
