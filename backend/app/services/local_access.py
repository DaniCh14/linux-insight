"""Verify both ends of the dashboard workflow against Linux socket owners."""

import os
import socket
from pathlib import Path

TABLES = Path("/proc/net")
LOOPBACK = socket.inet_aton("127.0.0.1")[::-1].hex().upper()


def dashboard_owner(client_port: int, viewer_port: int, api_port: int) -> bool:
    """Check the client side of the API connection and the Vite listener."""
    uid = os.getuid()
    if not uid:
        return False
    listener = peer = False
    for table, address in (
        ("tcp", LOOPBACK),
        ("tcp6", "0000000000000000FFFF0000" + LOOPBACK),
    ):
        try:
            with (TABLES / table).open() as rows:
                next(rows, None)
                for row in rows:
                    fields = row.split()
                    local, remote, state = fields[1:4]
                    if state == "0A" and local == f"{address}:{viewer_port:04X}":
                        if int(fields[7]) != uid:
                            return False
                        listener = True
                    if (
                        state == "01"
                        and local == f"{address}:{client_port:04X}"
                        and remote == f"{address}:{api_port:04X}"
                    ):
                        if int(fields[7]) != uid:
                            return False
                        peer = True
        except FileNotFoundError:
            continue
        except (OSError, ValueError, IndexError):
            return False
    return listener and peer
