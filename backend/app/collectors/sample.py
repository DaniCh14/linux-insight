from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Literal

import psutil

type RateStatus = Literal["ok", "warming_up", "counter_reset", "invalid_interval"]


@dataclass(frozen=True)
class Sample[T]:
    measured_at: datetime
    value: T | None
    error: Literal["access_denied", "unavailable"] | None = None


def read_sample[T](read: Callable[[], T]) -> Sample[T]:
    """Keep source failures local and omit system paths from public errors."""
    measured_at = datetime.now(UTC)
    try:
        return Sample(measured_at, read())
    except (PermissionError, psutil.AccessDenied):
        return Sample(measured_at, None, "access_denied")
    except (OSError, psutil.Error):
        return Sample(measured_at, None, "unavailable")
