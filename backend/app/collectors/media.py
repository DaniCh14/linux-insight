"""Find the owners of media sessions by web hostname only."""

import json
import subprocess
from time import monotonic
from urllib.parse import urlsplit


def _bus(deadline: float, *args: str):
    remaining = deadline - monotonic()
    if remaining <= 0:
        return None
    try:
        result = subprocess.run(
            [
                "/usr/bin/busctl",
                "--user",
                "--no-pager",
                "--auto-start=no",
                "--json=short",
                *args,
            ],
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            timeout=remaining,
            check=True,
        )
        return json.loads(result.stdout)
    except (OSError, ValueError, subprocess.SubprocessError):
        return None


def _website(metadata):
    try:
        url = metadata["data"]["xesam:url"]["data"]
        if isinstance(url, str):
            parsed = urlsplit(url)
            if parsed.scheme in {"http", "https"}:
                return parsed.hostname
    except (KeyError, TypeError, ValueError):
        pass
    return None


def matching_media(query: str) -> set[int] | None:
    needle = query.casefold()
    if len(needle) < 2 or not any(c.isalpha() for c in needle):
        return None
    deadline = monotonic() + 0.45
    players = _bus(deadline, "list")
    if not isinstance(players, list):
        return None
    matches = set()
    for player in players:
        if not isinstance(player, dict) or not str(player.get("name")).startswith(
            "org.mpris.MediaPlayer2."
        ):
            continue
        pid = player.get("pid")
        connection = player.get("connection")
        if (
            not isinstance(pid, int)
            or not isinstance(connection, str)
            or not connection.startswith(":")
        ):
            continue
        # The unique bus connection pins the player even if its name changes hands.
        metadata = _bus(
            deadline,
            "get-property",
            connection,
            "/org/mpris/MediaPlayer2",
            "org.mpris.MediaPlayer2.Player",
            "Metadata",
        )
        host = _website(metadata)
        if host and needle in host.casefold():
            matches.add(pid)
    return matches
