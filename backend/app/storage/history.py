import os
import sqlite3
from contextlib import closing
from pathlib import Path

from pydantic import ValidationError

from app.schemas.history import Aggregate


class Archive:
    def __init__(self, days: int):
        base = Path(os.getenv("XDG_DATA_HOME") or "")
        if not base.is_absolute():
            base = Path.home() / ".local/share"
        self.path = base / "linux-insight/history.sqlite3"
        self.lifetime = days * 86_400_000

    def write(self, now: int, row: Aggregate | None) -> bool:
        try:
            self.path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
            if not self.path.exists():
                self.path.touch(mode=0o600)
            with closing(sqlite3.connect(self.path, timeout=0.25)) as db, db:
                db.execute("""CREATE TABLE IF NOT EXISTS history (
                    end_ms INTEGER PRIMARY KEY, gap INTEGER NOT NULL,
                    cpu REAL, ram REAL, swap REAL, disk REAL)""")
                db.execute(
                    "DELETE FROM history WHERE end_ms <= ?", (now - self.lifetime,)
                )
                if row:
                    db.execute(
                        """INSERT OR REPLACE INTO history
                        VALUES (:end_ms, :gap, :cpu, :ram, :swap, :disk)""",
                        row.model_dump(),
                    )
            return True
        except (OSError, sqlite3.Error):
            return False

    def read(self, now: int, before: int) -> list[Aggregate] | None:
        try:
            with closing(
                sqlite3.connect(self.path.as_uri() + "?mode=ro", uri=True, timeout=0.25)
            ) as db:
                db.row_factory = sqlite3.Row
                result = db.execute(
                    """SELECT end_ms, gap, cpu, ram, swap, disk
                    FROM history WHERE end_ms > ? AND end_ms < ?
                    ORDER BY end_ms DESC LIMIT 61""",
                    (now - self.lifetime, min(before, now + 1)),
                )
                return [
                    Aggregate(**{**dict(row), "gap": bool(row["gap"])})
                    for row in result
                ]
        except (OSError, sqlite3.Error, ValidationError):
            return None
