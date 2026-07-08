"""Performance detector: governor limits, API usage, storage, unindexed large objects."""

from .base import BaseDetector, Finding

# Thresholds (% of limit)
CRITICAL_LIMIT_PCT = 85
WARNING_LIMIT_PCT = 70


def _pct(used: int, limit: int) -> float:
    if limit == 0:
        return 0.0
    return round(used / limit * 100, 1)


class PerformanceDetector(BaseDetector):
    category = "performance"
    score_weight = 0.20

    def detect(self, org: dict) -> list[Finding]:
        findings = []
        findings.extend(self._check_api_limits(org))
        findings.extend(self._check_storage(org))
        findings.extend(self._check_large_unindexed(org))
        findings.extend(self._check_soql_density(org))
        return findings

    def _check_api_limits(self, org: dict) -> list[Finding]:
        findings = []
        api = org.get("api_usage", {})

        checks = [
            ("daily_api_requests", "daily_api_limit", "Daily API request", "daily-api"),
            ("concurrent_api_requests", "concurrent_api_limit", "Concurrent API request", "concurrent-api"),
            ("bulk_api_batches_24h", "bulk_api_limit", "Bulk API batch", "bulk-api"),
        ]

        for used_key, limit_key, label, limit_id in checks:
            used = api.get(used_key, 0)
            limit = api.get(limit_key, 1)
            pct = _pct(used, limit)

            if pct >= CRITICAL_LIMIT_PCT:
                findings.append(self._finding(
                    severity="critical",
                    title=f"{label} limit at {pct}% ({used:,}/{limit:,})",
                    description=(
                        f"The org is consuming {pct}% of its {label.lower()} limit. "
                        "At 100%, all API calls fail — this can cascade across integrations and automation."
                    ),
                    evidence={"used": used, "limit": limit, "pct": pct, "limit_type": limit_id},
                    suggested_action=(
                        "Immediately identify the top API consumers via Setup > System Overview. "
                        "Throttle or batch non-critical integrations. Consider a limit increase via Salesforce Support."
                    ),
                    confidence=1.0,
                    actionable_tier=2,
                ))
            elif pct >= WARNING_LIMIT_PCT:
                findings.append(self._finding(
                    severity="warning",
                    title=f"{label} limit at {pct}% ({used:,}/{limit:,})",
                    description=f"The org is at {pct}% of its {label.lower()} limit. Trending toward saturation.",
                    evidence={"used": used, "limit": limit, "pct": pct, "limit_type": limit_id},
                    suggested_action="Review API call patterns. Implement request caching or consolidate integration calls.",
                    confidence=0.90,
                    actionable_tier=2,
                ))

        return findings

    def _check_storage(self, org: dict) -> list[Finding]:
        findings = []
        storage = org.get("storage", {})

        data_pct = _pct(storage.get("data_storage_mb", 0), storage.get("data_storage_limit_mb", 1))
        file_pct = _pct(storage.get("file_storage_mb", 0), storage.get("file_storage_limit_mb", 1))

        for label, pct, used, limit in [
            ("Data storage", data_pct, storage.get("data_storage_mb", 0), storage.get("data_storage_limit_mb", 0)),
            ("File storage", file_pct, storage.get("file_storage_mb", 0), storage.get("file_storage_limit_mb", 0)),
        ]:
            if pct >= CRITICAL_LIMIT_PCT:
                findings.append(self._finding(
                    severity="critical",
                    title=f"{label} at {pct}% ({used:,} MB / {limit:,} MB)",
                    description=(
                        f"The org has consumed {pct}% of its {label.lower()}. "
                        "Storage exhaustion blocks record creation and can halt automations."
                    ),
                    evidence={"used_mb": used, "limit_mb": limit, "pct": pct},
                    suggested_action="Archive old records, purge Recycle Bin, compress attachments. Evaluate a storage add-on.",
                    confidence=1.0,
                    actionable_tier=2,
                ))
            elif pct >= WARNING_LIMIT_PCT:
                findings.append(self._finding(
                    severity="warning",
                    title=f"{label} at {pct}% ({used:,} MB / {limit:,} MB)",
                    description=f"Storage at {pct}%. Plan archival before reaching critical levels.",
                    evidence={"used_mb": used, "limit_mb": limit, "pct": pct},
                    suggested_action="Identify the largest objects via Storage Usage report. Schedule cleanup sprints.",
                    confidence=0.90,
                    actionable_tier=2,
                ))

        return findings

    def _check_large_unindexed(self, org: dict) -> list[Finding]:
        findings = []
        for obj in org.get("custom_objects", []):
            count = obj.get("record_count", 0)
            if count > 100_000 and not obj.get("has_index"):
                findings.append(self._finding(
                    severity="critical",
                    title=f"Large unindexed object: {obj['api_name']} ({count:,} records)",
                    description=(
                        f"Object '{obj['api_name']}' has {count:,} records but no custom index. "
                        "Queries against this object will do full table scans, causing timeouts and SOQL limit errors at scale."
                    ),
                    evidence={"object": obj["api_name"], "record_count": count, "has_index": False},
                    suggested_action=(
                        "Add a custom index on the most commonly queried field (e.g., lookup fields, date fields). "
                        "Open a Salesforce Support case to request index creation — it requires Salesforce engineering."
                    ),
                    confidence=0.95,
                    actionable_tier=3,
                ))
        return findings

    def _check_soql_density(self, org: dict) -> list[Finding]:
        api = org.get("api_usage", {})
        avg_soql = api.get("soql_queries_per_request_avg", 0)
        soql_limit = api.get("soql_limit", 100)
        pct = _pct(avg_soql, soql_limit)

        if pct >= CRITICAL_LIMIT_PCT:
            return [self._finding(
                severity="critical",
                title=f"Average SOQL queries per request at {pct}% of limit ({avg_soql}/{soql_limit})",
                description=(
                    f"The average transaction is using {avg_soql} SOQL queries against a limit of {soql_limit}. "
                    "One complex transaction triggering multiple automations could exceed the limit and fail silently."
                ),
                evidence={"avg_soql": avg_soql, "soql_limit": soql_limit, "pct": pct},
                suggested_action="Profile heavy triggers with the Developer Console. Bulkify SOQL by moving queries outside loops.",
                confidence=0.85,
                actionable_tier=3,
            )]
        elif pct >= WARNING_LIMIT_PCT:
            return [self._finding(
                severity="warning",
                title=f"SOQL query density trending high: {pct}% of limit per request",
                description=f"Average {avg_soql} SOQL queries per request. Complex transactions may approach the {soql_limit} limit.",
                evidence={"avg_soql": avg_soql, "soql_limit": soql_limit, "pct": pct},
                suggested_action="Audit the heaviest triggers. Avoid SOQL in loops.",
                confidence=0.75,
                actionable_tier=3,
            )]

        return []
