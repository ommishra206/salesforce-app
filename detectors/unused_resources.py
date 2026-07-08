"""Unused resources detector: stale reports, dashboards, integrations, zero-assignment permission sets."""

from datetime import datetime, timezone
from .base import BaseDetector, Finding

UNUSED_DAYS = 180
WARN_DAYS = 90


def _days_since(iso_ts: str) -> int:
    try:
        dt = datetime.fromisoformat(iso_ts.rstrip("Z")).replace(tzinfo=timezone.utc)
        return (datetime.now(timezone.utc) - dt).days
    except Exception:
        return 999


class UnusedResourcesDetector(BaseDetector):
    category = "unused_resources"
    score_weight = 0.20

    def detect(self, org: dict) -> list[Finding]:
        findings = []
        findings.extend(self._check_reports(org))
        findings.extend(self._check_dashboards(org))
        findings.extend(self._check_unassigned_permission_sets(org))
        findings.extend(self._check_stale_permission_sets(org))
        return findings

    def _check_reports(self, org: dict) -> list[Finding]:
        findings = []
        stale = [r for r in org.get("reports", []) if r.get("run_count_30d", 0) == 0]
        if len(stale) >= 2:
            findings.append(self._finding(
                severity="info",
                title=f"{len(stale)} report(s) not run in 30+ days",
                description=(
                    f"{len(stale)} report(s) show zero usage in the past 30 days. "
                    "Unused reports clutter the environment and may contain outdated field references that break on schema changes."
                ),
                evidence={"stale_reports": [r["name"] for r in stale], "count": len(stale)},
                suggested_action="Archive reports with zero 90-day run counts after notifying report owners via Chatter.",
                confidence=0.70,
                actionable_tier=1,
            ))
        elif len(stale) == 1:
            r = stale[0]
            days = _days_since(r.get("last_run", "2020-01-01Z"))
            findings.append(self._finding(
                severity="info",
                title=f"Unused report: {r['name']} (last run {days} days ago)",
                description=f"Report '{r['name']}' has not been run in {days} days.",
                evidence={"report_name": r["name"], "days_since_run": days},
                suggested_action="Contact the report owner and archive if no longer needed.",
                confidence=0.65,
                actionable_tier=1,
            ))
        return findings

    def _check_dashboards(self, org: dict) -> list[Finding]:
        findings = []
        stale = [
            d for d in org.get("dashboards", [])
            if d.get("view_count_30d", 0) == 0
        ]
        if stale:
            findings.append(self._finding(
                severity="info",
                title=f"{len(stale)} dashboard(s) with zero views in 30 days",
                description=(
                    f"{len(stale)} dashboard(s) are not being viewed: "
                    + ", ".join(d["name"] for d in stale[:3])
                    + (f" and {len(stale)-3} more" if len(stale) > 3 else "")
                    + ". Stale dashboards consume refresh cycles and governance overhead."
                ),
                evidence={"stale_dashboards": [d["name"] for d in stale]},
                suggested_action="Archive inactive dashboards. Consolidate active ones where possible.",
                confidence=0.65,
                actionable_tier=1,
            ))
        return findings

    def _check_unassigned_permission_sets(self, org: dict) -> list[Finding]:
        findings = []
        unassigned = [ps for ps in org.get("permission_sets", []) if ps.get("assigned_users", 1) == 0]
        for ps in unassigned:
            days_stale = _days_since(ps.get("last_used", "2020-01-01Z"))
            findings.append(self._finding(
                severity="warning",
                title=f"Permission set with zero assignments: {ps['name']}",
                description=(
                    f"Permission set '{ps['name']}' has no assigned users and hasn't been used in {days_stale} days. "
                    "Unassigned permission sets with broad permissions are security risks if accidentally assigned."
                ),
                evidence={
                    "permission_set": ps["name"],
                    "assigned_users": 0,
                    "days_since_used": days_stale,
                    "system_permissions": ps.get("system_permissions", []),
                },
                suggested_action="Delete or archive this permission set. If it's a template, document its purpose clearly.",
                confidence=0.85,
                actionable_tier=1,
            ))
        return findings

    def _check_stale_permission_sets(self, org: dict) -> list[Finding]:
        findings = []
        for ps in org.get("permission_sets", []):
            if ps.get("assigned_users", 0) == 0:
                continue  # already caught above
            days = _days_since(ps.get("last_used", "2020-01-01Z"))
            if days > UNUSED_DAYS:
                findings.append(self._finding(
                    severity="warning",
                    title=f"Permission set unused for {days} days: {ps['name']}",
                    description=(
                        f"Permission set '{ps['name']}' is assigned to {ps['assigned_users']} user(s) "
                        f"but hasn't been actively used for {days} days. "
                        "Stale permission sets bloat privilege exposure without delivering value."
                    ),
                    evidence={
                        "permission_set": ps["name"],
                        "assigned_users": ps["assigned_users"],
                        "days_unused": days,
                        "last_used": ps.get("last_used"),
                        "system_permissions": ps.get("system_permissions", []),
                    },
                    suggested_action=(
                        "Review whether active users still need this permission set. "
                        "If it was created for a project, revoke and delete it."
                    ),
                    confidence=0.85,
                    actionable_tier=2,
                ))
        return findings
