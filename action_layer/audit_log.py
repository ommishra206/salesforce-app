"""
Immutable append-only audit log for all agent actions.
Every action attempted, approved, rejected, or executed is persisted here.
The log is also queryable via the REST API.
"""

import json
import threading
from datetime import datetime, timezone
from pathlib import Path


class AuditLog:
    """Thread-safe, append-only JSONL audit log."""

    def __init__(self, path: str = "data/audit_log.jsonl"):
        self._path = Path(path)
        self._path.parent.mkdir(exist_ok=True)
        self._lock = threading.Lock()

    def record(
        self,
        action_type: str,
        finding_id: str,
        finding_title: str,
        tier: int,
        status: str,          # attempted | approved | rejected | executed | skipped
        actor: str = "agent", # "agent" or username
        reason: str = "",
        metadata: dict = None,
    ) -> dict:
        entry = {
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "action_type": action_type,
            "finding_id": finding_id,
            "finding_title": finding_title,
            "tier": tier,
            "status": status,
            "actor": actor,
            "reason": reason,
            "metadata": metadata or {},
        }
        with self._lock:
            with self._path.open("a") as f:
                f.write(json.dumps(entry) + "\n")
        return entry

    def read_all(self) -> list[dict]:
        if not self._path.exists():
            return []
        with self._lock:
            lines = self._path.read_text().strip().splitlines()
        return [json.loads(line) for line in lines if line.strip()]

    def read_by_status(self, status: str) -> list[dict]:
        return [e for e in self.read_all() if e.get("status") == status]

    def read_by_finding(self, finding_id: str) -> list[dict]:
        return [e for e in self.read_all() if e.get("finding_id") == finding_id]
