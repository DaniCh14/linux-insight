import hashlib

from app.collectors.firefox import estimates
from app.services.firefox import firefox_session, read_tabs


def test_title_groups_keep_individual_readings_and_exclude_empty_groups():
    data = estimates(
        [
            ("Same", "1MB", "idle"),
            ("Same", "2MB", "1%"),
            ("Empty", "—", "…"),
            ("Example", "1.5GB", "2,50%"),
            ("Small", "4KB", "< 0.01%"),
            ("Quiet", "—", "idle"),
        ],
        "salt",
    )

    def key(title):
        return hashlib.sha256(("salt" + title).encode()).hexdigest()

    assert data == {
        key("Same"): [
            {"ram": 1048576, "cpu": 0, "below": False},
            {"ram": 2097152, "cpu": 1, "below": False},
        ],
        key("Example"): [{"ram": 1610612736, "cpu": 2.5, "below": False}],
        key("Small"): [{"ram": 4096, "cpu": None, "below": True}],
        key("Quiet"): [{"ram": None, "cpu": 0, "below": False}],
    }


def test_disabled_by_default(monkeypatch):
    monkeypatch.delenv("LINUX_INSIGHT_FIREFOX_PID", raising=False)
    assert firefox_session() is None
    assert read_tabs(None, "0" * 32) is None


def test_reused_pid_and_timeout(monkeypatch):
    from subprocess import TimeoutExpired
    from types import SimpleNamespace

    def timeout(*args, **kwargs):
        raise TimeoutExpired("fixture", 2)

    browser = SimpleNamespace(is_running=lambda: False)
    assert read_tabs(browser, "0" * 32) is None
    monkeypatch.setattr("app.services.firefox.subprocess.run", timeout)
    browser = SimpleNamespace(pid=1234, is_running=lambda: True)
    assert read_tabs(browser, "0" * 32) is None
