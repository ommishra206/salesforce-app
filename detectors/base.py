"""Base class and shared types for all detectors."""

from dataclasses import dataclass, field, asdict
from typing import Any
from datetime import datetime
import uuid


SEVERITY_WEIGHTS = {"info": 1, "warning": 3, "critical": 10}


@dataclass
class Finding:
    category: str          # security | technical_debt | performance | unused_resources
    severity: str          # info | warning | critical
    title: str
    description: str
    evidence: dict         # machine-readable facts that drove this finding
    suggested_action: str
    confidence: float      # 0.0 – 1.0
    actionable_tier: int   # 1 = auto-execute | 2 = propose+approve | 3 = human-only
    id: str = field(default_factory=lambda: str(uuid.uuid4()))
    detected_at: str = field(default_factory=lambda: datetime.utcnow().isoformat() + "Z")
    dismissed: bool = False
    dismiss_reason: str = ""

    def to_dict(self) -> dict:
        return asdict(self)

    @property
    def weight(self) -> float:
        return SEVERITY_WEIGHTS.get(self.severity, 1) * self.confidence


class BaseDetector:
    """All detectors inherit from this. Each must implement `detect(org: dict) -> list[Finding]`."""

    category: str = "unknown"
    # Weight of this category in the overall health score (must sum to 1.0 across all detectors)
    score_weight: float = 0.25

    def detect(self, org: dict) -> list[Finding]:
        raise NotImplementedError

    def _finding(
        self,
        severity: str,
        title: str,
        description: str,
        evidence: dict,
        suggested_action: str,
        confidence: float = 0.9,
        actionable_tier: int = 2,
    ) -> Finding:
        return Finding(
            category=self.category,
            severity=severity,
            title=title,
            description=description,
            evidence=evidence,
            suggested_action=suggested_action,
            confidence=confidence,
            actionable_tier=actionable_tier,
        )
