"""Desktop labels for individual processes and optional X11 window lookup."""

import os
import shlex
import subprocess
from pathlib import Path

from . import hardware as hw

DATA_DIRS = [
    Path(os.getenv("XDG_DATA_HOME") or Path.home() / ".local/share"),
    *(
        Path(folder)
        for folder in os.getenv("XDG_DATA_DIRS", "/usr/local/share:/usr/share").split(
            ":"
        )
        if folder
    ),
]
# A launcher or interpreter alone does not identify the application it starts.
LAUNCHERS = {
    "env",
    "sh",
    "bash",
    "python",
    "python3",
    "java",
    "node",
    "electron",
    "flatpak",
    "snap",
    "wine",
    "xdg-open",
    "gio",
}


def desktop_names():
    labels = {}
    for folder in DATA_DIRS:
        for path in hw.entries(folder / "applications", "*.desktop"):
            try:
                with path.open(errors="replace") as source:
                    entry = {}
                    active = False
                    for line in source.read(65536).splitlines():
                        if line.startswith("["):
                            if active:
                                break
                            active = line.strip() == "[Desktop Entry]"
                        elif active:
                            key, _, value = line.partition("=")
                            if key in {
                                "Name",
                                "Type",
                                "StartupWMClass",
                                "Exec",
                                "Hidden",
                            }:
                                entry[key] = value.strip()
            except OSError:
                continue
            label = entry.get("Name")
            if (
                not label
                or entry.get("Type") != "Application"
                or entry.get("Hidden") == "true"
            ):
                continue
            keys = [path.stem, entry.get("StartupWMClass", "")]
            try:
                command = shlex.split(entry.get("Exec", ""))
                if command:
                    keys.append(Path(command[0]).name)
            except ValueError:
                pass
            for key in keys:
                if key and key.casefold() not in LAUNCHERS:
                    labels.setdefault(key.casefold(), label[:128])
    return labels


def executable(path):
    try:
        # Keep the executable basename only. Never read argv or environment.
        return (
            (path / "exe")
            .readlink()
            .name.removesuffix(" (deleted)")
            .encode(errors="replace")
            .decode()
        )
    except OSError:
        return None


def matching_windows(query: str) -> set[int] | None:
    """Return only owner PIDs, never titles, hostnames or the search term."""
    try:
        result = subprocess.run(
            ["/usr/bin/wmctrl", "-lpx"],
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            timeout=0.35,
            check=False,
        )
    except (OSError, subprocess.TimeoutExpired):
        return None
    if result.returncode:
        return None
    matches = set()
    needle = query.casefold()
    for line in result.stdout.decode(errors="replace").splitlines():
        # Window ID, desktop, PID, WM_CLASS, client machine, title.
        fields = line.split(maxsplit=5)
        if len(fields) < 5 or not fields[2].isdecimal():
            continue
        if any(needle in field.casefold() for field in [fields[3], *fields[5:]]):
            matches.add(int(fields[2]))
    return matches
