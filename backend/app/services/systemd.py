"""Bounded local system manager requests. Never return command diagnostics."""

import errno
import json
import os
import re
import selectors
import subprocess
import threading
import time
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, StrictBool, model_validator

SYSTEMCTL = "/usr/bin/systemctl"
JOURNALCTL = "/usr/bin/journalctl"
ALLOWED = {"bluetooth.service", "cups.service"}
UNIT = r"^(?:[a-zA-Z0-9_@.:-]|\\x[0-9a-fA-F]{2})+\.service$"
LIMIT = 1024 * 1024
READERS = threading.BoundedSemaphore(3)
CONTROL = threading.Lock()


class DetailRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    name: str = Field(pattern=UNIT, max_length=255)


class Detail(BaseModel):
    pid: int | None
    memory_bytes: int | None
    uptime_seconds: int | None
    fragment: str | None
    preset: str | None
    service_type: str | None
    state: str
    startup: str | None


class Selection(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    name: str = Field(pattern=UNIT, max_length=255)
    action: Literal["start", "stop", "restart"]
    confirmed: StrictBool


class Query(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    start: int = Field(ge=0, lt=10**13)
    end: int = Field(gt=0, lt=10**13)
    service: str | None = Field(default=None, pattern=UNIT, max_length=255)
    priority: int | None = Field(default=None, ge=0, le=7)

    @model_validator(mode="after")
    def interval(self):
        if not 0 < self.end - self.start <= 86400000:
            raise ValueError("invalid interval")
        return self


class DiagnosticQuery(Query):
    """Internal warning-or-worse query. The public route accepts only Query."""

    priority: Literal[4] = 4


class Unit(BaseModel):
    name: str
    state: str
    sub: str
    startup: str
    description: str
    control: bool


class Entry(BaseModel):
    at: int
    service: str
    priority: int
    summary: str


class DiagnosticEntry(Entry):
    error_number: int | None = None
    exit_status: int | None = Field(default=None, ge=0, le=255)


class Result(BaseModel):
    status: Literal[
        "ok",
        "denied",
        "unavailable",
        "timeout",
        "busy",
        "failed",
        "protected",
        "invalid",
        "auth_required",
        "too_large",
    ]
    detail: Detail | None = None
    units: list[Unit] = []
    entries: list[Entry] = []
    limited: bool = False
    truncated: bool = False


class Failure(Exception):
    pass


def command(*args: str, timeout: float = 3) -> tuple[bytes, bool]:
    deadline = time.monotonic() + timeout
    with (
        subprocess.Popen(
            args,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            env={"LC_ALL": "C", "SYSTEMD_COLORS": "0", "PATH": "/usr/bin:/bin"},
        ) as process,
        selectors.DefaultSelector() as streams,
    ):
        output = bytearray()
        errors = bytearray()
        assert process.stdout and process.stderr
        streams.register(process.stdout, selectors.EVENT_READ, output)
        streams.register(process.stderr, selectors.EVENT_READ, errors)
        try:
            while streams.get_map():
                ready = streams.select(deadline - time.monotonic())
                if not ready or time.monotonic() > deadline:
                    raise Failure("timeout")
                for key, _ in ready:
                    block = os.read(key.fd, 16384)
                    if not block:
                        streams.unregister(key.fd)
                    else:
                        key.data.extend(block)
                        if len(output) + len(errors) > LIMIT:
                            raise Failure("too_large")
            process.wait(timeout=max(0, deadline - time.monotonic()))
        finally:
            if process.poll() is None:
                process.kill()
    if process.returncode:
        reason = errors.lower()
        if b"authentication" in reason or b"interactive" in reason:
            raise Failure("auth_required")
        if (
            b"denied" in reason
            or b"permission" in reason
            or b"not authorized" in reason
        ):
            raise Failure("denied")
        raise Failure(
            "failed"
            if args[0] == SYSTEMCTL
            and len(args) > 1
            and args[-2] in {"start", "stop", "restart"}
            else "unavailable"
        )
    return bytes(output), bool(errors)


def inventory() -> Result:
    def listing(verb):
        data, warning = command(
            SYSTEMCTL,
            "--system",
            "--no-pager",
            "--all",
            "--type=service",
            "--output=json",
            verb,
        )
        return json.loads(data), warning

    loaded, limited = listing("list-units")
    try:
        files, warning = listing("list-unit-files")
        startup = {item["unit_file"]: item["state"] for item in files}
        limited |= warning
    except Failure:
        startup = {}
        limited = True
    units = {}
    for item in loaded:
        name = item["unit"]
        units[name] = Unit(
            name=name,
            state=item["active"],
            sub=item["sub"],
            startup=startup.get(name, "unknown"),
            description=(item.get("description") or "—")[:200],
            control=name in ALLOWED and item["load"] == "loaded",
        )
    for name, state in startup.items():
        if name not in units and state != "alias":
            units[name] = Unit(
                name=name,
                state="unloaded",
                sub="—",
                startup=state,
                description="—",
                control=name in ALLOWED and not state.startswith("masked"),
            )
    rows = sorted(units.values(), key=lambda row: (not row.control, row.name))
    return Result(
        status="ok", units=rows[:2000], limited=limited, truncated=len(rows) > 2000
    )


# Only fixed summaries may cross the API boundary, even for unknown message formats.
CATEGORIES = [
    ("permission denied", "Permission denied"),
    ("failed", "Operation failed"),
    ("timeout", "Timeout"),
    ("timed out", "Timeout"),
    ("disconnect", "Disconnected"),
    ("connected", "Connected"),
    ("starting ", "Starting"),
    ("started ", "Started"),
    ("stopping ", "Stopping"),
    ("stopped ", "Stopped"),
    ("warning", "Warning"),
    ("error", "Error"),
]


DIAGNOSTIC_CATEGORIES = [
    ("no space left on device", "No space left on device"),
    ("read-only file system", "Read-only file system"),
    ("i/o error", "I/O error"),
    ("out of memory", "Out of memory"),
    ("oom-kill", "Out of memory"),
    ("segfault", "Segmentation fault"),
    ("segmentation fault", "Segmentation fault"),
    ("no such file or directory", "File or directory missing"),
    ("connection refused", "Connection refused"),
    ("connection reset", "Connection reset"),
    ("network is unreachable", "Network unreachable"),
    ("name resolution", "Name resolution problem"),
    ("address already in use", "Address already in use"),
    ("authentication failure", "Authentication failure"),
    ("dependency failed", "Dependency failed"),
    ("start request repeated too quickly", "Start rate limit exceeded"),
    ("failed to start", "Service start failed"),
    ("code=exited", "Process exited"),
    ("code=killed", "Process killed"),
    ("timed out", "Timeout"),
    ("timeout", "Timeout"),
    *CATEGORIES,
]


def journal(query: Query) -> Result:
    diagnostic = isinstance(query, DiagnosticQuery)
    categories = DIAGNOSTIC_CATEGORIES if diagnostic else CATEGORIES
    args = [
        JOURNALCTL,
        "--no-pager",
        "--output=json",
        "--output-fields=PRIORITY,UNIT,_SYSTEMD_UNIT,MESSAGE"
        + (",ERRNO" if diagnostic else ""),
        "--reverse",
        "--lines=201",
        f"--since=@{query.start / 1000:.3f}",
        f"--until=@{query.end / 1000:.3f}",
    ]
    if query.service:
        args.append("--unit=" + query.service)
    if diagnostic:
        args.append("--priority=0..4")
    elif query.priority is not None:
        args.append(f"--priority={query.priority}..{query.priority}")
    raw, limited = command(*args)
    lines = raw.splitlines()
    entries = []
    for line in lines[:200]:
        row = json.loads(line)
        name = row.get("UNIT") or row.get("_SYSTEMD_UNIT")
        if not isinstance(name, str) or not re.fullmatch(UNIT, name):
            name = "System"
        message = row.get("MESSAGE")
        text = message.lower() if isinstance(message, str) else ""
        summary = next(
            (label for match, label in categories if match in text), "Other event"
        )
        priority = int(row.get("PRIORITY", 6))
        at = int(row["__REALTIME_TIMESTAMP"]) // 1000
        if diagnostic:
            if not 0 <= priority <= 4 or not query.start <= at <= query.end:
                continue
            match = re.search(r"\bcode=exited,\s*status=(\d{1,3})\b", text)
            status = int(match[1]) if match else None
            raw_errno = row.get("ERRNO")
            number = (
                int(raw_errno)
                if isinstance(raw_errno, str) and re.fullmatch(r"[0-9]{1,3}", raw_errno)
                else None
            )
            entries.append(
                DiagnosticEntry(
                    error_number=number if number in errno.errorcode else None,
                    at=at,
                    service=name,
                    priority=priority,
                    summary=summary,
                    exit_status=status
                    if status is not None and status <= 255
                    else None,
                )
            )
        else:
            entries.append(
                Entry(
                    at=at,
                    service=name,
                    priority=priority if 0 <= priority <= 7 else 6,
                    summary=summary,
                )
            )
    return Result(
        status="ok", entries=entries, limited=limited, truncated=len(lines) > 200
    )


def control(selection: Selection) -> Result:
    if not selection.confirmed:
        return Result(status="invalid")
    if selection.name not in ALLOWED:
        return Result(status="protected")
    # Reject aliases and masked units even if a stale browser still offers controls.
    identity, _ = command(
        SYSTEMCTL,
        "--system",
        "--no-pager",
        "show",
        "--property=Id,LoadState",
        selection.name,
    )
    if set(identity.splitlines()) != {
        b"Id=" + selection.name.encode(),
        b"LoadState=loaded",
    }:
        return Result(status="protected")
    command(
        SYSTEMCTL,
        "--system",
        "--no-pager",
        selection.action,
        selection.name,
        timeout=60,
    )
    return Result(status="ok")


def details(request: DetailRequest) -> Result:
    fields = (
        "Id,LoadState,MainPID,MemoryCurrent,ActiveEnterTimestampMonotonic,"
        "ActiveState,FragmentPath,UnitFilePreset,UnitFileState,Type"
    )
    raw, warning = command(
        SYSTEMCTL,
        "--system",
        "--no-pager",
        "show",
        "--property=" + fields,
        "--",
        request.name,
    )
    values = dict(
        line.split("=", 1) for line in raw.decode().splitlines() if "=" in line
    )
    if values.get("Id") != request.name or values.get("LoadState") == "not-found":
        return Result(status="unavailable")

    def number(key: str) -> int | None:
        text = values.get(key, "")
        if text.isdecimal() and len(text) <= 16 and int(text) < 2**53:
            return int(text)
        return None

    state = values["ActiveState"]
    entered = number("ActiveEnterTimestampMonotonic")
    now = time.monotonic_ns() // 1000
    uptime = None
    if state in {"active", "reloading"} and entered and entered <= now:
        uptime = (now - entered) // 1_000_000
    return Result(
        status="ok",
        limited=warning,
        detail=Detail(
            pid=number("MainPID") or None,
            memory_bytes=number("MemoryCurrent"),
            uptime_seconds=uptime,
            fragment=values.get("FragmentPath") or None,
            preset=values.get("UnitFilePreset") or None,
            service_type=values.get("Type") or None,
            state=state,
            startup=values.get("UnitFileState") or None,
        ),
    )


def execute(request: Selection | Query | DetailRequest | None) -> Result:
    gate = CONTROL if isinstance(request, Selection) else READERS
    if not gate.acquire(blocking=False):
        return Result(status="busy")
    try:
        if isinstance(request, Selection):
            return control(request)
        if isinstance(request, DetailRequest):
            return details(request)
        return journal(request) if request else inventory()
    except Failure as exc:
        return Result(status=str(exc))
    except subprocess.TimeoutExpired:
        return Result(status="timeout")
    except PermissionError:
        return Result(status="denied")
    except (OSError, ValueError, TypeError, KeyError, AttributeError, RecursionError):
        return Result(status="unavailable")
    finally:
        gate.release()
