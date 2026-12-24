import asyncio
from datetime import UTC, datetime
from types import SimpleNamespace

from app.schemas.history import Aggregate, Rule
from app.services.history import Alerts, History
from app.storage.history import Archive


def test_restart_retention_and_cursor():
    archive = Archive(1)
    day = 86400000
    for end in (day, day + 1):
        row = Aggregate(end_ms=end, gap=False, cpu=0, ram=None, swap=None, disk=50)
        assert archive.write(end, row)
    restarted = Archive(1)
    assert restarted.read(day + 1, day + 1)[0].end_ms == day
    assert restarted.write(day * 2, None)
    assert Archive(7).read(day * 2, day * 2 + 1) == [row]


def test_duration_reset_and_cooldown():
    alerts = Alerts({"ram": Rule(threshold=80, duration=3, cooldown=10)})
    at = datetime(2026, 1, 1, tzinfo=UTC)
    for tick, value in enumerate([81, 81, 80, 81, 81, None, 81, 81, 81, 81]):
        alerts.evaluate("ram", value, at, tick)
        assert len(alerts.events) == int(tick == 9)
    alerts.evaluate("ram", 0, at, 10)
    for tick in range(11, 20):
        alerts.evaluate("ram", 90, at, tick)
        assert len(alerts.events) == 1 + int(tick == 19)


def test_settings(monkeypatch):
    monkeypatch.setenv("LINUX_INSIGHT_RETENTION_DAYS", "2")
    monkeypatch.setenv(
        "LINUX_INSIGHT_ALERT_RULES",
        '{"swap":{"threshold":75,"duration":2,"cooldown":10}}',
    )
    history = History()
    assert history.days == 2 and history.configured
    assert list(history.alerts.rules) == ["swap"]
    monkeypatch.setenv("LINUX_INSIGHT_RETENTION_DAYS", "0")
    monkeypatch.setenv("LINUX_INSIGHT_ALERT_RULES", '{"ram":{}}')
    history = History()
    assert history.days == 7 and not history.configured
    assert "cpu" in history.alerts.rules


def test_windows_and_recovery(tmp_path):
    async def check():
        history = History()
        at = datetime.now(UTC)
        start = int(at.timestamp() * 1000) - 100000

        def reading(value=None):
            return SimpleNamespace(value=value, measured_at=at)

        sample = SimpleNamespace(
            cpu=reading(),
            memory=SimpleNamespace(ram=reading(), swap=reading()),
            disk=reading(),
        )
        original = history.archive.path
        history.archive.path = tmp_path
        history.alerts = Alerts({"cpu": Rule(threshold=0, duration=2, cooldown=60)})
        for i in range(42):
            if i == 11:
                assert not history.available and len(history.alerts.events) == 1
                history.archive.path = original
            sample.cpu = reading(SimpleNamespace(usage_percent=i))
            history.observe(sample, i, start + i * 1000)
            await history.pending
        page = await History().page(0)
        assert [(row.cpu, row.gap, row.ram) for row in page.rows] == [
            (14.5, True, None),
            (24.5, False, None),
            (34.5, False, None),
        ]
        history.observe(sample, 90, start + 90000)
        assert history.alerts.since["cpu"] == 90 and history.gap

    asyncio.run(check())


def test_page_boundary():
    async def check():
        history = History()
        now = int(datetime.now(UTC).timestamp() * 1000)
        for i in range(61):
            row = Aggregate(
                end_ms=now - i * 10000, gap=False, cpu=i, ram=None, swap=None, disk=None
            )
            assert history.archive.write(now, row)
        page = await history.page(0)
        assert len(page.rows) == 60 and page.rows[0].cpu == 59
        assert page.older == page.rows[0].end_ms
        previous = await history.page(page.older)
        assert previous.rows == [row] and previous.older is None

    asyncio.run(check())


def test_week_range_buckets_and_boundaries():
    async def check():
        history = History()
        end = int(datetime.now(UTC).timestamp() * 1000) - 1000
        start = end - 7 * 86400000
        history.archive = Archive(8)
        for t, value in [
            (start - 1, 10),
            (start, 20),
            (start + 10000, 40),
            (start + 20000, 60),
            (end - 1, 80),
            (end, 90),
        ]:
            row = Aggregate(
                end_ms=t, gap=t == start + 10000, cpu=value, ram=None, disk=0, swap=None
            )
            assert history.archive.write(end, row)
        result = await history.page(end, start)
        assert [(r.end_ms, r.cpu, r.gap, r.ram) for r in result.rows] == [
            (start, 20, False, None),
            (start + 20000, 50, True, None),
            (end - 1, 80, False, None),
        ]
        assert result.older is None

    asyncio.run(check())


def test_ranges_share_the_first_available_observation():
    archive = Archive(7)
    now = 800_000_000
    for i in range(10):
        row = Aggregate(
            end_ms=now - 100000 + i * 10000,
            gap=False,
            cpu=i,
            ram=None,
            disk=0,
            swap=None,
        )
        assert archive.write(now, row)
    pages = [archive.read(now, now, now - hours * 3600000) for hours in (1, 24, 168)]
    assert pages[0] == pages[1] == pages[2]
    assert len(pages[0]) == 10
    assert pages[0][-1].end_ms == now - 100000
