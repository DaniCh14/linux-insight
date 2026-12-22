from types import SimpleNamespace
from unittest.mock import Mock

from fastapi.testclient import TestClient

from app.api.main import WINDOWS, create_app
from app.collectors import applications, media, processes
from app.collectors import hardware as hw


def task(pid, name, binary):
    path = hw.PROC / str(pid)
    path.mkdir(parents=True)
    (path / "stat").write_text(f"{pid} ({name}) S " + "0 " * 18 + "123 0 10")
    (path / "exe").symlink_to("/private/" + binary)


def test_child_names_and_executable_fallback():
    folder = applications.DATA_DIRS[0] / "applications"
    folder.mkdir(parents=True)
    (folder / "org.example.Editor.desktop").write_text(
        "[Desktop Entry]\nType=Application\nName=Sample Studio\nExec=/opt/editor %F\n[Desktop Action Edit]\nName=Ignored"
    )
    task(42, "renderer", "editor-bin")
    task(43, "worker", "long-executable-untruncated")
    task(44, "other", "editor")
    (hw.PROC / "44/exe").unlink()
    rows = {r["pid"]: r for r in processes.collect_processes().value["rows"]}
    assert rows[42]["application"] == "Sample Studio"
    assert rows[42]["name"] == "renderer" and rows[42]["executable"] == "editor-bin"
    assert rows[43]["executable"] == "long-executable-untruncated"
    assert rows[44]["application"] is rows[44]["executable"] is None


def test_window_lookup(monkeypatch):
    task(42, "browser", "browser")
    monkeypatch.setattr(processes.os, "getuid", lambda: 500)
    monkeypatch.setattr(
        processes,
        "process_stat",
        lambda path: (500, processes.identity(hw.PROC / "42")),
    )
    run = Mock(
        return_value=SimpleNamespace(
            returncode=0,
            stdout=b"0x01 0 42 Browser.browser host Example - YouTube\n0x02 1 43 Other.other host YouTube\n",
        )
    )
    monkeypatch.setattr(
        applications,
        "subprocess",
        SimpleNamespace(run=run, DEVNULL=-1, PIPE=-1, TimeoutExpired=TimeoutError),
    )
    owner = Mock(return_value=False)
    monkeypatch.setattr("app.api.main.dashboard_owner", owner)
    with TestClient(
        create_app(), base_url="http://127.0.0.1:8000", client=("127.0.0.1", 43210)
    ) as client:

        def search(term):
            return client.post(
                WINDOWS,
                content=term,
                headers={
                    "Origin": "http://127.0.0.1:4173",
                    "Content-Type": "text/plain",
                },
            ).json()

        assert client.post(WINDOWS).status_code == 403
        assert search("youtube") is None
        owner.return_value = True
        assert search("x" * 129) is None
        run.assert_not_called()
        assert search(" YOuTUbe ") == [{"pid": 42, "start": 123, "source": "window"}]
        assert search("host") == []
        assert search("browser") == [{"pid": 42, "start": 123, "source": "window"}]
        assert "YouTube" not in client.get("/api/v1/metrics").text
        run.side_effect = FileNotFoundError
        assert search("youtube") is None
        monkeypatch.setattr(media, "_bus", Mock(side_effect=[PLAYERS, METADATA]))
        assert search("youtube") == [{"pid": 42, "start": 123, "source": "media"}]


PLAYERS = [{"name": "org.mpris.MediaPlayer2.example", "connection": ":1.42", "pid": 42}]
METADATA = {"data": {"xesam:url": {"data": "https://www.youtube.com/watch?v=fixture"}}}


def test_background_media_matches_only_the_host(monkeypatch):
    for query, expected in [("YouTube", {42}), ("fixture", set()), ("watch", set())]:
        bus = Mock(side_effect=[PLAYERS, METADATA])
        monkeypatch.setattr(media, "_bus", bus)
        assert media.matching_media(query) == expected
        assert bus.call_args.args[2] == ":1.42"
    for metadata in [
        None,
        {},
        {"data": {"xesam:url": {"data": "file:///youtube.mp4"}}},
    ]:
        monkeypatch.setattr(media, "_bus", Mock(side_effect=[PLAYERS, metadata]))
        assert media.matching_media("youtube") == set()
