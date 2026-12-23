"""Optional, session-scoped bridge to the system AT-SPI bindings."""

import os
import subprocess
from typing import Annotated

import psutil
from pydantic import BaseModel, Field, ValidationError

from app.collectors import firefox


class Estimate(BaseModel):
    cpu: float | None = Field(ge=0, le=100)
    below: bool
    ram: int | None = Field(ge=0)


class TabSnapshot(BaseModel):
    at: float
    rows: dict[Annotated[str, Field(pattern=r"^[a-f0-9]{64}$")], list[Estimate]]


def firefox_session() -> psutil.Process | None:
    pid = os.getenv("LINUX_INSIGHT_FIREFOX_PID", "")
    try:
        return psutil.Process(int(pid)) if pid.isdecimal() else None
    except (ValueError, OverflowError, psutil.Error):
        return None


def read_tabs(browser: psutil.Process | None, nonce: str) -> TabSnapshot | None:
    if browser is None or not browser.is_running():
        return None
    try:
        data = subprocess.run(
            ["/usr/bin/python3", "-I", firefox.__file__, str(browser.pid), nonce],
            check=True,
            timeout=2,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
        )
        return TabSnapshot.model_validate_json(data.stdout)
    except (OSError, subprocess.SubprocessError, ValidationError):
        return None
