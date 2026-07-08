"""Technical debt detector: unused fields/objects, orphaned flows, deprecated Apex, old API versions."""

from datetime import datetime, timezone
from .base import BaseDetector, Finding

UNUSED_FIELD_DAYS = 180
STALE_API_VERSION = 50  # anything below this is considered stale (current is ~58)
CRITICAL_OLD_API = 40
LOW_TEST_COVERAGE = 40
NO_COVERAGE = 10


def _days_since(iso_ts: str) -> int:
    dt = datetime.fromisoformat(iso_ts.rstrip("Z")).replace(tzinfo=timezone.utc)
    return (datetime.now(timezone.utc) - dt).days


def _api_ver(s: str) -> int:
    try:
        return int(float(s))
    except (ValueError, TypeError):
        return 0


class TechnicalDebtDetector(BaseDetector):
    category = "technical_debt"
    score_weight = 0.25

    def detect(self, org: dict) -> list[Finding]:
        findings = []
        findings.extend(self._check_unused_fields(org))
        findings.extend(self._check_orphaned_flows(org))
        findings.extend(self._check_apex_debt(org))
        findings.extend(self._check_empty_objects(org))
        return findings

    def _check_unused_fields(self, org: dict) -> list[Finding]:
        findings = []
        for obj in org.get("custom_objects", []):
            stale_fields = [
                f for f in obj.get("fields", [])
                if not f.get("in_use") and _days_since(f["last_modified"]) > UNUSED_FIELD_DAYS
            ]
            if stale_fields:
                findings.append(self._finding(
                    severity="warning",
                    title=f"{len(stale_fields)} unused custom field(s) on {obj['api_name']}",
                    description=(
                        f"Object '{obj['api_name']}' has {len(stale_fields)} custom field(s) "
                        f"with no recorded usage for >{UNUSED_FIELD_DAYS} days. "
                        "These add schema clutter, slow validation rules, and confuse new developers."
                    ),
                    evidence={
                        "object": obj["api_name"],
                        "stale_fields": [f["api_name"] for f in stale_fields],
                        "oldest_last_modified": max(_days_since(f["last_modified"]) for f in stale_fields),
                    },
                    suggested_action=f"Archive or delete unused fields after confirming with field owners. Document the decision in the org's change log.",
                    confidence=0.80,
                    actionable_tier=2,
                ))
        return findings

    def _check_orphaned_flows(self, org: dict) -> list[Finding]:
        findings = []
        for flow in org.get("flows", []):
            is_old_api = _api_ver(flow.get("api_version", "58")) < STALE_API_VERSION
            is_inactive_and_old = flow.get("status") == "Inactive" and _days_since(flow.get("last_run", flow.get("last_modified", "2020-01-01Z"))) > UNUSED_FIELD_DAYS
            high_errors = flow.get("error_rate", 0) > 0.1
            unused = flow.get("run_count_30d", 0) == 0

            if is_inactive_and_old:
                findings.append(self._finding(
                    severity="info",
                    title=f"Inactive flow candidate for deletion: {flow['name']}",
                    description=(
                        f"Flow '{flow['name']}' is inactive and has not run in over {UNUSED_FIELD_DAYS} days. "
                        "Orphaned flows bloat the org and can confuse migration tooling."
                    ),
                    evidence={"flow_name": flow["name"], "status": flow["status"], "api_version": flow.get("api_version"), "last_run": flow.get("last_run")},
                    suggested_action="Review whether this flow was replaced by another automation. If confirmed obsolete, delete it.",
                    confidence=0.75,
                    actionable_tier=1,
                ))

            if is_old_api and flow.get("status") == "Active":
                severity = "critical" if _api_ver(flow.get("api_version", "58")) < CRITICAL_OLD_API else "warning"
                findings.append(self._finding(
                    severity=severity,
                    title=f"Active flow on deprecated API version: {flow['name']} (v{flow.get('api_version')})",
                    description=(
                        f"Flow '{flow['name']}' runs on API version {flow.get('api_version')} "
                        f"(current: 58.0). Old API versions may lose support and lack security patches."
                    ),
                    evidence={"flow_name": flow["name"], "api_version": flow.get("api_version"), "error_rate": flow.get("error_rate")},
                    suggested_action="Upgrade the flow API version in the Flow Builder. Test in sandbox before deploying.",
                    confidence=0.90,
                    actionable_tier=2,
                ))

            if high_errors and flow.get("status") == "Active":
                findings.append(self._finding(
                    severity="warning",
                    title=f"High error rate on active flow: {flow['name']} ({flow['error_rate']*100:.0f}%)",
                    description=(
                        f"Flow '{flow['name']}' has an error rate of {flow['error_rate']*100:.1f}% — "
                        "errors this high typically indicate unhandled edge cases or broken field references."
                    ),
                    evidence={"flow_name": flow["name"], "error_rate": flow["error_rate"], "run_count_30d": flow.get("run_count_30d")},
                    suggested_action="Open the flow's fault path logs in Setup > Apex Exception Log. Add error handling or fix the root cause.",
                    confidence=0.92,
                    actionable_tier=3,
                ))

        return findings

    def _check_apex_debt(self, org: dict) -> list[Finding]:
        findings = []
        for cls in org.get("apex_classes", []):
            api_ver = _api_ver(cls.get("api_version", "58"))
            coverage = cls.get("test_coverage", 100)
            deprecated = cls.get("is_deprecated", False)

            if deprecated and cls.get("status") == "Active":
                findings.append(self._finding(
                    severity="warning",
                    title=f"Deprecated Apex class still active: {cls['name']}",
                    description=(
                        f"Apex class '{cls['name']}' is marked deprecated but still compiled as Active. "
                        f"API version: {cls.get('api_version')}. Last modified: {_days_since(cls['last_modified'])} days ago."
                    ),
                    evidence={"class_name": cls["name"], "api_version": cls.get("api_version"), "test_coverage": coverage},
                    suggested_action="Identify callers, migrate to the replacement class, then mark as Inactive.",
                    confidence=0.85,
                    actionable_tier=2,
                ))

            if coverage < LOW_TEST_COVERAGE and cls.get("status") == "Active":
                sev = "critical" if coverage <= NO_COVERAGE else "warning"
                findings.append(self._finding(
                    severity=sev,
                    title=f"Low test coverage: {cls['name']} ({coverage}%)",
                    description=(
                        f"Apex class '{cls['name']}' has only {coverage}% test coverage "
                        f"(Salesforce minimum: 75%). Low coverage increases deployment risk and masks bugs."
                    ),
                    evidence={"class_name": cls["name"], "test_coverage": coverage, "api_version": cls.get("api_version")},
                    suggested_action="Write unit tests targeting uncovered branches. Focus on error paths and bulk scenarios.",
                    confidence=1.0,
                    actionable_tier=3,
                ))

            if api_ver < CRITICAL_OLD_API and cls.get("status") == "Active":
                findings.append(self._finding(
                    severity="critical",
                    title=f"Apex class on critically old API: {cls['name']} (v{cls.get('api_version')})",
                    description=(
                        f"'{cls['name']}' uses API version {cls.get('api_version')}, which is >18 major versions behind. "
                        "Old API versions miss governor limit changes and security improvements."
                    ),
                    evidence={"class_name": cls["name"], "api_version": cls.get("api_version")},
                    suggested_action="Update the API version header and re-test. Engage a developer if the class uses retired API constructs.",
                    confidence=0.90,
                    actionable_tier=2,
                ))

        return findings

    def _check_empty_objects(self, org: dict) -> list[Finding]:
        findings = []
        for obj in org.get("custom_objects", []):
            if obj.get("is_empty") or obj.get("record_count", 1) == 0:
                findings.append(self._finding(
                    severity="info",
                    title=f"Empty custom object: {obj['api_name']}",
                    description=(
                        f"Custom object '{obj['api_name']}' has zero records and appears unused. "
                        "Empty objects consume schema slots and complicate migration."
                    ),
                    evidence={"object": obj["api_name"], "record_count": obj.get("record_count", 0)},
                    suggested_action="Confirm this object is not referenced in flows, triggers, or integrations, then archive or delete.",
                    confidence=0.70,
                    actionable_tier=1,
                ))
        return findings
