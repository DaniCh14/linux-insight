"""Bounded journal evidence. Never pass through arbitrary unit names or messages."""

import errno
from collections import Counter
from datetime import UTC, datetime

from app.services import systemd

SEVERITY = ("emergency", "alert", "critical", "error", "warning")
CATEGORIES = {label for _, label in systemd.DIAGNOSTIC_CATEGORIES}
KNOWN_UNITS = {
    f"{unit}.service"
    for unit in (
        "NetworkManager",
        "ModemManager",
        "bluetooth",
        "cups",
        "cups-browsed",
        "dbus",
        "gdm",
        "gdm3",
        "lightdm",
        "sddm",
        "ssh",
        "sshd",
        "cron",
        "avahi-daemon",
        "wpa_supplicant",
        "polkit",
        "upower",
        "udisks2",
        "systemd-journald",
        "systemd-logind",
        "systemd-resolved",
        "systemd-udevd",
        "systemd-networkd",
        "systemd-timesyncd",
        "systemd-oomd",
        "thermald",
        "ollama",
        "docker",
        "containerd",
        "snapd",
        "apparmor",
        "ufw",
        "linux-insight-backend",
        "linux-insight-frontend",
    )
}
SAMPLE_SIZE = 8


def summarize_journal(result: systemd.Result, now: datetime, *, local: bool) -> dict:
    entries = [row for row in result.entries if 0 <= row.priority < len(SEVERITY)]
    counts = Counter(SEVERITY[row.priority] for row in entries)
    categories = Counter(
        row.summary if row.summary in CATEGORIES else "Other event" for row in entries
    )
    summary = {
        "warnings_or_worse_last_hour": len(entries),
        "partial": result.limited or result.truncated,
        **counts,
        **{f"category {label}": count for label, count in categories.items()},
    }
    data = {now.isoformat(timespec="seconds"): summary}
    if not local:
        return data

    # Keep critical failures visible even when many warnings arrive afterwards.
    ranked = sorted(entries, key=lambda row: (row.priority, -row.at))
    summary["events_shown"] = min(len(entries), SAMPLE_SIZE)
    for index, row in enumerate(ranked[:SAMPLE_SIZE], 1):
        time = datetime.fromtimestamp(row.at / 1000, UTC).isoformat(timespec="seconds")
        event = {
            "severity": SEVERITY[row.priority],
            "service": row.service if row.service in KNOWN_UNITS else "Unidentified",
            "message": row.summary if row.summary in CATEGORIES else "Other event",
        }
        if isinstance(row, systemd.DiagnosticEntry):
            if row.exit_status is not None:
                event["exit_status"] = row.exit_status
            if row.error_number in errno.errorcode:
                event["errno"] = (
                    f"{row.error_number} ({errno.errorcode[row.error_number]})"
                )
        data[f"Event {index} at {time}"] = event
    return data
