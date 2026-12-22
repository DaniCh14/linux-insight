"""Manual process control. Never fall back to signalling a numeric PID."""

import os
import select
import signal
from threading import Lock
from time import monotonic
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, SecretStr

from app.collectors import hardware, processes


class Selection(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")
    pid: int = Field(gt=1, le=2**31 - 1)
    start: int = Field(ge=0)
    name: str = Field(max_length=128)
    action: Literal["end", "force"]
    confirmed: Literal[True]
    code: SecretStr


class Actions:
    def __init__(self):
        self.pending = {}
        self.lock = Lock()

    def run(self, item: Selection):
        if not self.lock.acquire(blocking=False):
            return "busy"
        try:
            now = monotonic()
            self.pending = {k: v for k, v in self.pending.items() if v > now}
            key = item.pid, item.start, item.name
            force = item.action == "force"
            if force and key not in self.pending:
                return "stale"
            fd = os.pidfd_open(item.pid)
            try:
                path = hardware.PROC / str(item.pid)
                name, start, parts = processes.identity(path)
                if (name, start) != (item.name, item.start):
                    return "stale"
                if parts[0] in ("Z", "X"):
                    return "exited"
                if not processes.owned(path):
                    return "denied"
                signal.pidfd_send_signal(
                    fd, signal.SIGKILL if force else signal.SIGTERM
                )
                self.pending.pop(key, None)
                poll = select.poll()
                poll.register(fd, select.POLLIN)
                if poll.poll(250):
                    return "exited"
                if not force:
                    self.pending[key] = now + 60
                return "pending"
            finally:
                os.close(fd)
        except (FileNotFoundError, ProcessLookupError):
            return "exited"
        except PermissionError:
            return "denied"
        except (OSError, ValueError, IndexError, AttributeError):
            return "unavailable"
        finally:
            self.lock.release()
