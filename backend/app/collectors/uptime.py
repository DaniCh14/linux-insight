"""Estimate boot time from the first clock sync before sleep, when available."""

import json
import math
from datetime import UTC, datetime
from subprocess import DEVNULL, PIPE, SubprocessError, run

# systemd's time-sync, sleep-start and sleep-stop journal event IDs.
SYNC = "7c8a41f37b764941a0e1780b1be2f037"
SLEEP = "6bbd95ee977941e497c48be27c254128"
WAKE = "8811e6df2a8e40f58a94cea26f8ebf14"
EARLY_SECONDS = 600


def early_boot() -> datetime | None:
    """Read one metadata record, never the journal message or server address."""
    try:
        result = run(
            [
                "/usr/bin/journalctl",
                "--boot=0",
                "--quiet",
                "--no-pager",
                "--lines=+1",
                "--output=json",
                "--output-fields=MESSAGE_ID",
                "_SYSTEMD_UNIT=systemd-timesyncd.service",
                f"MESSAGE_ID={SYNC}",
                "+",
                "SYSLOG_IDENTIFIER=systemd-sleep",
                f"MESSAGE_ID={SLEEP}",
                f"MESSAGE_ID={WAKE}",
            ],
            stdin=DEVNULL,
            stdout=PIPE,
            stderr=DEVNULL,
            timeout=0.15,
            check=True,
        )
        event = json.loads(result.stdout)
        if event["MESSAGE_ID"] != SYNC:
            return None
        elapsed = int(event["__MONOTONIC_TIMESTAMP"])
        if not 0 <= elapsed <= EARLY_SECONDS * 1_000_000:
            return None
        epoch = (int(event["__REALTIME_TIMESTAMP"]) - elapsed) / 1_000_000
        return datetime.fromtimestamp(epoch, UTC) if epoch > 0 else None
    except (OSError, SubprocessError, KeyError, TypeError, ValueError, OverflowError):
        return None


def estimate(raw: str | None, awake: float, now: datetime, anchor: datetime | None):
    """Only remove excess sleep time. Never subtract time spent awake."""
    try:
        kernel = float((raw or "").split()[0])
    except (IndexError, ValueError):
        return None, None, None
    if not math.isfinite(kernel) or not 0 <= kernel <= now.timestamp():
        return None, None, None
    if anchor is not None:
        elapsed = (now - anchor).total_seconds()
        if awake - 1 <= elapsed <= kernel + 1 and elapsed >= 0:
            return elapsed, anchor, "timesync"
    return kernel, datetime.fromtimestamp(now.timestamp() - kernel, UTC), "kernel"
