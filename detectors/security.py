"""Security detector: dormant admins, MFA gaps, IP restrictions, overly broad permission sets."""

from datetime import datetime, timezone
from .base import BaseDetector, Finding

DORMANT_THRESHOLD_DAYS = 90
VERY_DORMANT_DAYS = 180
DANGEROUS_SYSTEM_PERMS = {"ModifyAllData", "ViewAllData", "ManageUsers", "ResetUserPasswords"}
BROAD_SHARING_TARGETS = {"AllInternalUsers", "AllCustomerPortalUsers", "AllPartnerUsers"}


def _days_since(iso_ts: str) -> int:
    dt = datetime.fromisoformat(iso_ts.rstrip("Z")).replace(tzinfo=timezone.utc)
    return (datetime.now(timezone.utc) - dt).days


class SecurityDetector(BaseDetector):
    category = "security"
    score_weight = 0.35  # highest weight — security is P0

    def detect(self, org: dict) -> list[Finding]:
        findings = []
        findings.extend(self._check_dormant_admins(org))
        findings.extend(self._check_mfa_and_ip(org))
        findings.extend(self._check_permission_sets(org))
        findings.extend(self._check_sharing_rules(org))
        return findings

    def _check_dormant_admins(self, org: dict) -> list[Finding]:
        findings = []
        admins = [u for u in org.get("users", []) if u.get("profile") == "System Administrator" and u.get("is_active")]
        for user in admins:
            days = _days_since(user["last_login"])
            if days >= VERY_DORMANT_DAYS:
                findings.append(self._finding(
                    severity="critical",
                    title=f"Dormant admin account: {user['name']}",
                    description=(
                        f"Admin '{user['username']}' has not logged in for {days} days but remains active. "
                        "Dormant privileged accounts are a top attack vector for credential compromise."
                    ),
                    evidence={"username": user["username"], "last_login": user["last_login"], "days_dormant": days},
                    suggested_action="Deactivate or freeze this account immediately. Verify with HR if the user has left the organization.",
                    confidence=0.95,
                    actionable_tier=2,
                ))
            elif days >= DORMANT_THRESHOLD_DAYS:
                findings.append(self._finding(
                    severity="warning",
                    title=f"Inactive admin account: {user['name']}",
                    description=f"Admin '{user['username']}' has not logged in for {days} days.",
                    evidence={"username": user["username"], "last_login": user["last_login"], "days_dormant": days},
                    suggested_action="Review account activity and confirm the user is still active in this role.",
                    confidence=0.85,
                    actionable_tier=2,
                ))
        return findings

    def _check_mfa_and_ip(self, org: dict) -> list[Finding]:
        findings = []
        admins = [u for u in org.get("users", []) if u.get("profile") == "System Administrator" and u.get("is_active")]
        no_mfa = [u for u in admins if not u.get("mfa_enabled")]
        no_ip = [u for u in admins if not u.get("ip_restrictions")]

        if no_mfa:
            findings.append(self._finding(
                severity="critical",
                title=f"MFA disabled for {len(no_mfa)} admin(s)",
                description=(
                    f"{len(no_mfa)} administrator(s) do not have MFA enabled: "
                    + ", ".join(u["username"] for u in no_mfa) + ". "
                    "Salesforce requires MFA for all users; admin accounts without it violate security baselines."
                ),
                evidence={"users_without_mfa": [u["username"] for u in no_mfa]},
                suggested_action="Enable MFA enforcement at the org level via Setup > Identity > MFA. Tag affected users for immediate remediation.",
                confidence=1.0,
                actionable_tier=1,
            ))

        if no_ip:
            findings.append(self._finding(
                severity="warning",
                title=f"No IP login restrictions for {len(no_ip)} admin(s)",
                description=(
                    f"{len(no_ip)} admin(s) can authenticate from any IP address. "
                    "IP restrictions reduce exposure if credentials are compromised."
                ),
                evidence={"users_without_ip_restrictions": [u["username"] for u in no_ip]},
                suggested_action="Define trusted IP ranges for admin profiles in Setup > Security > Network Access.",
                confidence=0.8,
                actionable_tier=2,
            ))
        return findings

    def _check_permission_sets(self, org: dict) -> list[Finding]:
        findings = []
        for ps in org.get("permission_sets", []):
            dangerous = set(ps.get("system_permissions", [])) & DANGEROUS_SYSTEM_PERMS
            if dangerous:
                findings.append(self._finding(
                    severity="critical",
                    title=f"Overly broad permission set: {ps['name']}",
                    description=(
                        f"Permission set '{ps['name']}' grants dangerous system-level permissions: "
                        + ", ".join(sorted(dangerous)) + f". Assigned to {ps['assigned_users']} user(s)."
                    ),
                    evidence={
                        "permission_set": ps["name"],
                        "dangerous_permissions": list(dangerous),
                        "assigned_users": ps["assigned_users"],
                        "last_used": ps.get("last_used"),
                    },
                    suggested_action="Audit necessity of each system permission. If the permission set was created for a project/migration, revoke it. Apply least-privilege principles.",
                    confidence=0.95,
                    actionable_tier=2,
                ))
        return findings

    def _check_sharing_rules(self, org: dict) -> list[Finding]:
        findings = []
        for rule in org.get("sharing_rules", []):
            if rule.get("shares_with") in BROAD_SHARING_TARGETS:
                findings.append(self._finding(
                    severity="warning",
                    title=f"Overly broad sharing rule on {rule['object']}",
                    description=(
                        f"A sharing rule shares {rule['object']} records (access: {rule['access_level']}) "
                        f"with '{rule['shares_with']}', which includes all internal users. "
                        "This may expose sensitive records beyond intended audiences."
                    ),
                    evidence={"object": rule["object"], "access_level": rule["access_level"], "shares_with": rule["shares_with"]},
                    suggested_action="Narrow the sharing rule to a specific role, role-and-subordinates, or territory. Review with data owner.",
                    confidence=0.85,
                    actionable_tier=3,
                ))
        return findings
