from .security import SecurityDetector
from .technical_debt import TechnicalDebtDetector
from .performance import PerformanceDetector
from .unused_resources import UnusedResourcesDetector

ALL_DETECTORS = [
    SecurityDetector,
    TechnicalDebtDetector,
    PerformanceDetector,
    UnusedResourcesDetector,
]
