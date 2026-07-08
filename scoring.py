"""
Aggregate org health score from detector findings.

Score: 0–100 (100 = perfect health). Each category has a weight;
within a category, critical findings carry 10x the penalty of info.
"""

from detectors.base import Finding, SEVERITY_WEIGHTS
from detectors import ALL_DETECTORS

CATEGORY_WEIGHTS = {
    "security": 0.40,         # security issues are highest business risk
    "performance": 0.25,
    "technical_debt": 0.20,
    "unused_resources": 0.15,
}

MAX_PENALTY_PER_CATEGORY = 100.0  # cap so one bad category can't zero the total score alone


def score_org(findings: list[Finding]) -> dict:
    """Return the scored health report dict."""
    by_category: dict[str, list[Finding]] = {cat: [] for cat in CATEGORY_WEIGHTS}
    for f in findings:
        if f.category in by_category:
            by_category[f.category].append(f)

    category_scores = {}
    for cat, cat_findings in by_category.items():
        penalty = sum(f.weight for f in cat_findings)
        # Scale penalty to 0–100 using a gentle sigmoid-style cap
        raw_score = max(0.0, 100.0 - min(penalty * 5, MAX_PENALTY_PER_CATEGORY))
        category_scores[cat] = {
            "score": round(raw_score, 1),
            "finding_count": len(cat_findings),
            "critical_count": sum(1 for f in cat_findings if f.severity == "critical"),
            "warning_count": sum(1 for f in cat_findings if f.severity == "warning"),
            "info_count": sum(1 for f in cat_findings if f.severity == "info"),
        }

    overall = round(
        sum(data["score"] * CATEGORY_WEIGHTS[cat] for cat, data in category_scores.items()),
        1,
    )

    grade = _grade(overall)
    critical_total = sum(d["critical_count"] for d in category_scores.values())

    return {
        "overall_score": overall,
        "grade": grade,
        "status": _status(overall, critical_total),
        "category_scores": category_scores,
        "total_findings": len(findings),
        "critical_count": critical_total,
        "warning_count": sum(d["warning_count"] for d in category_scores.values()),
        "info_count": sum(d["info_count"] for d in category_scores.values()),
    }


def _grade(score: float) -> str:
    if score >= 90:
        return "A"
    elif score >= 75:
        return "B"
    elif score >= 60:
        return "C"
    elif score >= 40:
        return "D"
    return "F"


def _status(score: float, critical_count: int) -> str:
    if critical_count >= 3:
        return "CRITICAL"
    if score >= 85:
        return "HEALTHY"
    if score >= 65:
        return "NEEDS_ATTENTION"
    if score >= 40:
        return "AT_RISK"
    return "CRITICAL"


def run_all_detectors(org: dict) -> tuple[list[Finding], dict]:
    """Run every detector against the org and return (findings, score_report)."""
    findings: list[Finding] = []
    for DetectorClass in ALL_DETECTORS:
        detector = DetectorClass()
        findings.extend(detector.detect(org))
    score = score_org(findings)
    return findings, score
