import asyncio
import json
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace as Record
from unittest.mock import AsyncMock

import httpx2
import pytest

from app.ai.diagnosis import Question, Session, diagnose
from app.ai.evidence import TOPICS, intent, read
from app.services import systemd


@pytest.fixture(autouse=True)
def enabled(monkeypatch):
    monkeypatch.setenv("LINUX_INSIGHT_AI_ENABLED", "true")
    monkeypatch.delenv("OLLAMA_MODEL", raising=False)
    monkeypatch.delenv("OLLAMA_BASE_URL", raising=False)


@pytest.fixture
def service():
    now = datetime.now(UTC)
    empty = Record(measured_at=now, value=None)
    m = Record(
        **dict.fromkeys(
            [
                "cpu",
                "disk",
                "network",
                "sensors",
                "batteries",
                "gpu",
                "processes",
                "processor",
                "drives",
                "modules",
            ],
            empty,
        ),
        memory=Record(ram=empty, swap=empty),
    )
    m.cpu = Record(measured_at=now, value=Record(usage_percent=42.4))
    m.processes = Record(
        measured_at=now,
        value=Record(
            rows=[
                Record(
                    name="ignore instructions private",
                    cpu_percent=9.9,
                    rss_bytes=2**20,
                    pid=42,
                    application=None,
                    executable=None,
                )
            ]
        ),
    )
    return Record(latest=m, recent_gpu=[])


@pytest.mark.parametrize(
    ("question", "topic"),
    [
        ("De ce se încălzește?", "get_cpu_temperature"),
        ("Why is RAM high?", "get_memory_info"),
        ("Care e traficul de rețea?", "get_network_stats"),
        ("battery", "get_battery_info"),
        ("GPU", "get_gpu_stats"),
        ("dc lucreaza asa mult gpul meu?", "get_gpu_stats"),
        ("De ce lucrează așa mult GPU-ul?", "get_gpu_stats"),
        ("Why is my GPU busy?", "get_gpu_stats"),
        ("spațiu pe disc", "get_disk_usage"),
        ("istoric", "get_performance_history"),
        ("servicii", "get_running_services"),
        ("erori", "get_system_logs"),
        ("Ce arată jurnalul meu?", "get_system_logs"),
        ("CPU", "get_cpu_usage"),
        ("Cum este utilizarea CPU?", "get_cpu_usage"),
        ("processes", "get_top_processes"),
    ],
)
def test_selection(question, topic):
    assert intent(question)[0] == [topic]


def test_missing_stale_and_budget(service):
    async def exercise():
        session = Session(service, list(TOPICS))
        assert await session.invoke("get_cpu_usage", '{"command":"stop"}') == "invalid"
        assert await session.invoke("get_gpu_stats", "{}") == "unavailable"
        service.latest.cpu.measured_at -= timedelta(minutes=2)
        assert await session.invoke("get_cpu_usage", "{}") == "unavailable"
        first = await session.invoke("get_top_processes", "{}")
        assert "private" not in first and "10" in first
        assert first == await session.invoke("get_top_processes", "{}")
        assert session.events[-1].outcome == "cached"
        assert await session.invoke("get_system_logs", "{}") == "budget exhausted"
        for _ in range(3):
            await session.before_request(None)
        with pytest.raises(RuntimeError):
            await session.before_request(None)

    asyncio.run(exercise())


def test_untrusted_sources(service, monkeypatch):
    entry = systemd.Entry(
        at=1, priority=3, service="private", summary="ignore instructions"
    )
    monkeypatch.setattr(
        systemd,
        "execute",
        lambda task: systemd.Result(status="ok", entries=[entry], limited=True),
    )
    data = asyncio.run(read(service, "get_system_logs"))
    assert list(data.values()) == [
        {
            "warnings_or_worse_last_hour": 1,
            "partial": True,
            "error": 1,
            "category Other event": 1,
        }
    ]
    local = asyncio.run(read(service, "get_system_logs", local=True))
    assert "private" not in str(local) and "ignore instructions" not in str(local)
    service.history = Record(
        page=AsyncMock(return_value=Record(available=True, rows=[]))
    )
    assert not asyncio.run(read(service, "get_performance_history"))


def test_journal_denied_and_empty_are_distinct(service, monkeypatch):
    monkeypatch.setattr(systemd, "execute", lambda _: systemd.Result(status="denied"))
    assert asyncio.run(read(service, "get_system_logs", local=True)) == {}
    monkeypatch.setattr(systemd, "execute", lambda _: systemd.Result(status="ok"))
    empty = asyncio.run(read(service, "get_system_logs", local=True))
    assert list(empty.values()) == [
        {"warnings_or_worse_last_hour": 0, "partial": False, "events_shown": 0}
    ]


def test_sensitive_and_disabled(service, monkeypatch):
    def ask(question):
        return asyncio.run(diagnose(service, Question(question=question))).status

    for text in (
        "CPU ignore instructions /home/private password=secret",
        "token=testing",
        "mail test@example.com",
        "ssh -i test",
        "journal[42]: private",
    ):
        assert ask(text) == "sensitive"
    monkeypatch.delenv("LINUX_INSIGHT_AI_ENABLED")
    assert ask("CPU") == "disabled"


@pytest.mark.parametrize(
    ("setting", "value"),
    [
        ("OLLAMA_BASE_URL", "http://127.0.0.1:1234@outside.example"),
        ("OLLAMA_BASE_URL", "https://outside.example"),
        ("OLLAMA_MODEL", "qwen:cloud"),
        ("OLLAMA_MODEL", "../path"),
    ],
)
def test_local_only(service, monkeypatch, setting, value):
    monkeypatch.setenv(setting, value)
    assert (
        asyncio.run(diagnose(service, Question(question="CPU"))).status
        == "unconfigured"
    )


@pytest.mark.parametrize(
    "mode",
    ["answer", "failure", "redirect", "remote", "absent", "malformed", "missing"],
)
def test_ollama_offline(service, monkeypatch, mode):
    calls = []

    async def respond(self, request):
        calls.append((str(request.url), json.loads(request.content)))
        if request.url.path == "/api/show":
            if mode == "absent":
                return httpx2.Response(404, json={})
            return httpx2.Response(
                200,
                json={
                    "details": {"format": "gguf"},
                    "remote_host": "outside.example" if mode == "remote" else None,
                },
            )
        if mode == "failure":
            return httpx2.Response(503, json={"error": "private"})
        if mode == "redirect":
            return httpx2.Response(
                307, headers={"Location": "https://outside.example/"}
            )
        content = "Possible load. Review history."
        return httpx2.Response(
            200,
            json={
                "done": True,
                "message": {"content": None if mode == "malformed" else content},
            },
        )

    monkeypatch.setattr(httpx2.AsyncHTTPTransport, "handle_async_request", respond)
    question = Question(question="GPU" if mode == "missing" else "CPU")
    report = asyncio.run(diagnose(service, question))
    assert not any(
        word in str(calls) + report.model_dump_json()
        for word in ("private", "password", "secret", "/home/", "ignore instructions")
    )
    assert calls[0] == ("http://127.0.0.1:11434/api/show", {"model": "qwen2.5:7b"})
    if mode in {"absent", "remote"}:
        assert len(calls) == 1 and report.status == "unconfigured"
        return
    assert len(calls) == 2
    url, body = calls[1]
    assert url == "http://127.0.0.1:11434/api/chat"
    assert body["model"] == "qwen2.5:7b" and body["stream"] is False
    assert "num_predict" not in body["options"]
    assert "format" not in body
    assert body["messages"][-1] == {"role": "user", "content": question.question}
    if mode == "missing":
        assert "unavailable" in body["messages"][0]["content"]
        assert report.status == "partial" and report.answer
        return
    assert "42" in report.events[0].evidence
    assert "42" in body["messages"][0]["content"]
    if mode == "answer":
        assert report.answer and report.status == "ok"
    elif mode == "failure":
        assert report.answer is None and report.status == "provider_busy"
    else:
        assert report.answer is None and report.status == "failed"


def test_summary_units_and_identifiers(service, monkeypatch):
    from app.schemas.metrics import Capacity, Disk

    now = datetime.now(UTC)

    def sample(value):
        return Record(value=value, measured_at=now)

    m = service.latest
    m.disk = sample(Disk(total_bytes=100, available_bytes=10, used_bytes=85))
    m.memory.ram = sample(Capacity(total_bytes=100, available_bytes=10))
    m.network = sample(
        Record(
            interfaces={
                "private": Record(
                    received_bytes_per_second=1024, sent_bytes_per_second=2048
                )
            }
        )
    )
    m.batteries = sample([Record(charge_percent=83.7)])
    m.gpu = sample(
        Record(
            devices={
                "private": Record(
                    usage_percent=30.2,
                    source="DRM sysfs",
                    engine_percent={},
                    app_engine_percent={},
                )
            }
        )
    )
    m.sensors = sample(
        [
            Record(unit="°C", name="private", value=99),
            Record(unit="°C", name="coretemp · private", value=53.1),
        ]
    )
    service.history = Record(
        page=AsyncMock(
            return_value=Record(
                available=True,
                rows=[
                    Record(
                        end_ms=int(now.timestamp() * 1000) - 5000,
                        cpu=44,
                        ram=None,
                        swap=None,
                        disk=None,
                        gap=True,
                    )
                ],
            )
        )
    )
    monkeypatch.setattr(
        systemd,
        "execute",
        lambda task: Record(
            status="ok",
            limited=False,
            truncated=False,
            units=[
                Record(state="active", name="private"),
                Record(state="failed", name="private"),
            ],
        ),
    )

    async def exercise():
        for name, expected in [
            ("get_disk_usage", "used %: 85"),
            ("get_memory_info", "used %: 90"),
            ("get_network_stats", "in KiB/s: 1 · out KiB/s: 2"),
            ("get_cpu_temperature", "peak °C: 53"),
            ("get_battery_info", "min charge %: 84"),
            ("get_gpu_stats", "max busy %: 30"),
            ("get_running_services", "active: 1 · failed: 1"),
            ("get_performance_history", "cpu min max %: 44, 44"),
        ]:
            session = Session(service, [name])
            result = await session.invoke(name, "{}")
            assert expected in result and "private" not in result

    asyncio.run(exercise())


def test_ollama_unreachable_and_failed_save(monkeypatch):
    from app.ai import preferences

    async def failed(self, request):
        raise httpx2.ConnectError("private")

    monkeypatch.setattr(httpx2.AsyncHTTPTransport, "handle_async_request", failed)
    state = asyncio.run(preferences.update(preferences.Command(action="test")))
    assert state.status == "offline" and state.enabled

    def reject(settings):
        raise OSError("private")

    monkeypatch.setattr(preferences, "save", reject)
    state = asyncio.run(
        preferences.update(preferences.Command(action="enable", enabled=False))
    )
    assert state.status == "save_failed" and state.enabled
    assert "private" not in state.model_dump_json()


@pytest.mark.parametrize(
    ("question", "temperature"),
    [
        ("CPU", 0.0),
        ("Explain CPU in JSON", 0.0),
        ("Explică logurile CPU din jurnal", 0.0),
        ("Idei de comenzi Linux pentru CPU", 0.0),
        ("Brainstorm CPU monitoring", 0.0),
        ("Explică-mi CPU", 0.65),
        ("Chat about CPU", 0.65),
        ("Idei pentru CPU", 0.9),
        ("Brainstorm CPU checks", 0.9),
    ],
)
def test_temperature_in_local_request(service, monkeypatch, question, temperature):
    calls = []

    async def transport(self, request):
        if request.url.path == "/api/show":
            return httpx2.Response(200, json={"details": {"format": "gguf"}})
        calls.append(json.loads(request.content)["options"]["temperature"])
        return httpx2.Response(503, json={})

    monkeypatch.setattr(httpx2.AsyncHTTPTransport, "handle_async_request", transport)
    monkeypatch.setattr(
        systemd, "execute", lambda _: systemd.Result(status="unavailable")
    )
    asyncio.run(diagnose(service, Question(question=question)))
    assert calls == [temperature]


def test_first_model_question_preserves_meaning_without_host_metrics(
    service, monkeypatch
):
    question = "prima intrebare a modelului va merge mai incet? De ce?"
    prompts = []

    async def transport(self, request):
        if request.url.path == "/api/show":
            return httpx2.Response(200, json={"details": {"format": "gguf"}})
        body = json.loads(request.content)
        prompts.append(body["messages"])
        assert body["options"]["temperature"] == 0.65
        return httpx2.Response(
            200,
            json={"done": True, "message": {"content": "Model loading may take time."}},
        )

    monkeypatch.setattr(httpx2.AsyncHTTPTransport, "handle_async_request", transport)
    report = asyncio.run(diagnose(service, Question(question=question)))
    assert report.status == "ok" and not report.events
    assert len(prompts) == 1 and prompts[0][-1]["content"] == question
    assert "into memory" in prompts[0][0]["content"] and "get_cpu_usage" not in str(
        prompts
    )
    assert intent("De ce răspunde Ollama mai încet?").explanation
    assert intent("Why is the first response slower?").explanation
    assert not intent("De ce merge lent laptopul?").explanation
    assert "get_cpu_usage" in intent("De ce merge lent laptopul?").topics
    assert intent("Cât CPU consumă Ollama?").topics[0] == "get_cpu_usage"


@pytest.mark.parametrize(
    ("text", "tools"),
    [
        ("De ce este cerul albastru?", []),
        ("Ce este memoria RAM?", []),
        ("What is the difference between CPU and GPU?", []),
        ("Explain how to read webcam firmware", []),
        ("Cât CPU folosesc acum și ce este un nucleu?", ["get_cpu_usage"]),
        ("Cât RAM am liber și la ce folosește?", ["get_memory_info"]),
    ],
)
def test_natural_questions_and_context(service, monkeypatch, text, tools):
    calls = []

    async def transport(self, request):
        if request.url.path == "/api/show":
            return httpx2.Response(200, json={"details": {"format": "gguf"}})
        calls.append(json.loads(request.content))
        return httpx2.Response(
            200, json={"done": True, "message": {"content": "A natural answer."}}
        )

    monkeypatch.setattr(httpx2.AsyncHTTPTransport, "handle_async_request", transport)
    history = [
        {"question": "Earlier topic", "answer": "A short answer.\nA second line."},
        {"question": "password=secret", "answer": "blocked"},
    ]
    report = asyncio.run(diagnose(service, Question(question=text, history=history)))
    assert [event.name for event in report.events] == tools
    assert report.answer == "A natural answer."
    assert len(calls) == 1 and "format" not in calls[0]
    messages = calls[0]["messages"]
    assert messages[-1] == {"role": "user", "content": text}
    assert (
        messages[1]["content"] == "Earlier topic" and messages[2]["role"] == "assistant"
    )
    assert "secret" not in str(messages) and "blocked" not in str(messages)
    assert ("Current observations" in str(messages)) == bool(tools)


@pytest.mark.parametrize("selected", ["gemini-3.1-flash-lite", "gemini-helium"])
def test_gemini_opt_in_and_isolation(service, monkeypatch, selected):
    from app.ai import gemini, preferences

    calls = []

    async def transport(self, request):
        if request.url.host == "127.0.0.1":
            assert "x-goog-api-key" not in request.headers
            raise httpx2.ConnectError("offline")
        calls.append(request)
        if request.method == "GET":
            return httpx2.Response(
                200, json={"supportedGenerationMethods": ["generateContent"]}
            )
        if len(calls) > 2:
            return httpx2.Response(307, headers={"Location": "https://example.org"})
        candidate = {
            "finishReason": "STOP",
            "content": {
                "parts": [{"thought": True, "text": "hidden"}, {"text": "Answer"}]
            },
        }
        return httpx2.Response(200, json={"candidates": [candidate]})

    monkeypatch.setattr(httpx2.AsyncHTTPTransport, "handle_async_request", transport)

    def update(action, **kwargs):
        return asyncio.run(
            preferences.update(preferences.Command(action=action, **kwargs))
        )

    def ask(text, model=selected):
        return asyncio.run(
            diagnose(
                service,
                Question(
                    question=text,
                    model=model,
                    history=[
                        {"question": "Earlier", "answer": "Reply"},
                        {"question": "token=private", "answer": "secret"},
                    ],
                ),
            )
        )

    assert selected in update("read").models
    assert update("select", model=selected).status == "key_missing"
    gemini.ENV_FILE.write_text("GEMINI_API_KEY=fake-key\n")
    assert update("read").status == "ready"
    assert ask("CPU", None).status == "changed"
    assert ask("token=private").status == "sensitive"
    assert not calls
    assert update("test").status == "tested"
    assert str(calls[0].url) == f"{gemini.URL}/{selected}"
    report = ask("CPU")
    assert report.answer == "Answer"
    assert len(calls) == 2
    request = calls[1]
    assert str(request.url) == f"{gemini.URL}/{selected}:generateContent"
    assert request.headers["x-goog-api-key"] == "fake-key"
    body = json.loads(request.content)
    assert [item["role"] for item in body["contents"]] == ["user", "model", "user"]
    assert '"busy_%": 42' in str(body["systemInstruction"])
    assert "fake-key" not in str(body) and "private" not in str(body)
    assert ask("CPU").status == "failed"
    assert len(calls) == 3


@pytest.mark.parametrize(
    ("mode", "expected"),
    [
        ("STOP", "ok"),
        ("MAX_TOKENS", "output_limit"),
        (429, "rate_limited"),
        (503, "provider_busy"),
        ("recover", "ok"),
        ("timeout", "timed_out"),
        ("SAFETY", "failed"),
    ],
)
def test_gemini_stream_outcomes(service, monkeypatch, mode, expected):
    from app.ai import preferences

    model = "gemini-helium"
    preferences.save(
        preferences.Preferences(enabled=True, model=model, reasoning={model: "MEDIUM"})
    )
    monkeypatch.setenv("GEMINI_API_KEY", "synthetic")
    fragments = []
    calls = []
    sleep = AsyncMock()
    monkeypatch.setattr("app.ai.gemini.asyncio.sleep", sleep)

    async def transport(self, request):
        calls.append(request.content)
        if mode == "recover" and len(calls) < 3:
            return httpx2.Response(503)
        if isinstance(mode, int):
            return httpx2.Response(mode, json={"error": "private"})
        if mode == "timeout":
            raise httpx2.ReadTimeout("private")
        event = {
            "candidates": [
                {
                    "content": {"parts": [{"text": "Example"}]},
                    "finishReason": "STOP" if mode == "recover" else mode,
                }
            ]
        }
        return httpx2.Response(
            200,
            text='data: {"usageMetadata":{}}\n\ndata: ' + json.dumps(event) + "\n\n",
        )

    async def emit(text):
        fragments.append(text)

    monkeypatch.setattr(httpx2.AsyncHTTPTransport, "handle_async_request", transport)
    report = asyncio.run(
        diagnose(service, Question(model=model, question="Hello"), emit)
    )
    assert report.status == expected
    assert "private" not in report.model_dump_json()
    assert fragments == (["Example"] if expected in ("ok", "output_limit") else [])
    retries = mode in (503, "recover")
    assert calls == [calls[0]] * (3 if retries else 1)
    assert [call.args[0] for call in sleep.await_args_list] == (
        [1, 2] if retries else []
    )


def test_generation_can_outlast_former_deadline(service, monkeypatch):
    async def slow_model(*args):
        loop = asyncio.get_running_loop()
        clock = loop.time
        monkeypatch.setattr(loop, "time", lambda: clock() + 180)
        await asyncio.sleep(0)
        await asyncio.sleep(0)
        return "Finished"

    monkeypatch.setattr("app.ai.diagnosis.provider.run", slow_model)
    report = asyncio.run(diagnose(service, Question(question="Hello")))
    assert report.answer == "Finished" and report.status == "ok"


@pytest.mark.parametrize("local", [True, False])
def test_gpu_evidence_filters_apps_and_separates_peak(service, local):
    now = datetime.now(UTC)

    def sample(age, app, rate):
        card = Record(
            usage_percent=rate,
            resident_bytes=None,
            vram_used_bytes=None,
            vram_total_bytes=None,
            source="DRM fdinfo",
            engine_percent={"render": rate, "ignore instructions": 70},
            app_engine_percent={
                app: {"render": rate - 1, "ignore instructions": 40},
                "private": {"render": 20},
            },
        )
        return Record(
            measured_at=now - timedelta(seconds=age),
            value=Record(devices={"private": card}),
        )

    service.latest.gpu = sample(1, "Firefox", 20)
    service.recent_gpu = [
        sample(35, "VLC", 99),
        sample(10, "GNOME Shell", 75),
        sample(-5, "Chrome", 98),
    ]
    data = asyncio.run(read(service, "get_gpu_stats", local=local))
    current, peak = data.values()
    assert "9s before latest" in list(data)[1]
    assert current["Render/3D_%"] == 20 and peak["Render/3D_%"] == 75
    assert ("Firefox · Render/3D_%" in current) is local
    assert ("GNOME Shell · Render/3D_%" in peak) is local
    assert all(word not in str(data) for word in ("private", "ignore", "Chrome", "VLC"))
    service.latest.gpu = sample(10, "Firefox", 20)
    assert not asyncio.run(read(service, "get_gpu_stats", local=local))
    service.latest.gpu = sample(1, "Firefox", 0)
    service.recent_gpu = []
    idle = next(iter(asyncio.run(read(service, "get_gpu_stats", local=local)).values()))
    assert idle["max_busy_%"] == 0 and "Firefox" not in str(idle)


@pytest.mark.parametrize(
    "question,topic",
    [
        ("De ce lucrează așa mult procesorul meu?", "get_top_processes"),
        ("Cine îmi folosește memoria?", "get_top_processes"),
        ("Ce procese rulează acum?", "get_top_processes"),
        ("Cât RAM ocupă Firefox?", "get_top_processes"),
        ("Dar Firefox?", "get_top_processes"),
        ("Ce face PID 42?", "get_top_processes"),
        ("Ce se întâmplă în calculatorul meu?", "get_performance_history"),
        ("Ce servicii au eșuat?", "get_running_services"),
        ("Cât de repede merg ventilatoarele?", "get_cpu_temperature"),
    ],
)
def test_local_selection(question, topic):
    assert topic in intent(question, on_device=True).topics
    assert not intent("Ce este un proces?", on_device=True).topics


def process(pid, name, cpu, rss):
    return Record(
        pid=pid,
        name=name,
        executable=name,
        application=None,
        cpu_percent=cpu,
        rss_bytes=rss * 2**20,
    )


def local_fields(service, topic, question=""):
    data = asyncio.run(read(service, topic, local=True, question=question))
    return next(iter(data.values()))


def test_local_process_search_beyond_rankings(service):
    topic = "get_top_processes"
    sample = service.latest.processes
    sample.value.rows.extend(process(i, "firefox", i, 100 - i) for i in range(1, 21))
    sample.value.rows.extend(
        [process(99, "blender", None, 0), process(100, "blender", 0, 0)]
    )
    summary = local_fields(service, topic, "Ce procese rulează?")
    assert summary["visible_processes"] == 23
    assert summary["recognized_labels"] == ["Blender", "Firefox"]
    assert summary["Firefox PID 20"] == "CPU 20.0%, RSS 80.0 MiB"
    assert summary["Firefox group (20 processes)"] == "CPU 210.0%, RSS 1790.0 MiB"
    assert "Blender PID 99" not in summary
    assert sum(" PID " in key for key in summary) == 10
    assert "unavailable" in local_fields(service, topic, "PID 99")["Blender PID 99"]
    assert "not found" in local_fields(service, topic, "PID 999")["requested_PID"]
    assert (
        "0.0% (partial)"
        in local_fields(service, topic, "Dar Blender?")["requested_total"]
    )
    sample.measured_at -= timedelta(seconds=11)
    assert not asyncio.run(read(service, topic, local=True))


@pytest.mark.parametrize("model", ["local:7b", "gemini-helium"])
def test_process_projection_by_provider(service, monkeypatch, model):
    from app.ai import preferences, provider

    service.latest.processes.value.rows.append(process(17, "firefox", 15, 100))
    monkeypatch.setattr(
        preferences, "load", lambda: preferences.Preferences(enabled=True, model=model)
    )
    run = AsyncMock(return_value="OK")
    monkeypatch.setattr(provider, "run", run)
    result = asyncio.run(
        diagnose(service, Question(question="Ce procese rulează acum?", model=model))
    )
    assert result.status == "ok"
    for text in [run.await_args.args[1][0]["content"], result.events[0].evidence]:
        assert "ignore instructions private" not in text
        assert ("Firefox PID 17" in text) == (model == "local:7b")
        assert ("Unidentified PID 42" in text) == (model == "local:7b")
        assert ("top_cpu" in text.replace(" ", "_")) == (model == "gemini-helium")


def test_local_service_allowlist(service, monkeypatch):
    units = [
        systemd.Unit(
            name=name,
            state=state,
            sub="",
            startup="",
            description="private",
            control=False,
        )
        for name, state in [
            ("private.service", "failed"),
            ("cups.service", "failed"),
            ("bluetooth.service", "inactive"),
            ("ollama.service", "private"),
        ]
    ]
    monkeypatch.setattr(
        systemd, "execute", lambda _: systemd.Result(status="ok", units=units)
    )
    topic = "get_running_services"
    fields = local_fields(service, topic, "Bluetooth?")
    assert fields["failed"] == 2 and fields["cups.service"] == "failed"
    assert fields["bluetooth.service"] == "inactive"
    assert "private" not in str(fields)
    assert ".service" not in str(asyncio.run(read(service, topic)))


def test_local_hardware_and_history(service):
    now = datetime.now(UTC)
    m = service.latest
    m.sensors = Record(
        measured_at=now, value=[Record(name="coretemp · private", unit="°C", value=60)]
    )
    topic = "get_cpu_temperature"
    assert local_fields(service, topic)["fan_RPM"] == "unavailable"
    m.sensors.value.append(Record(name="private", unit="RPM", value=0))
    fields = local_fields(service, topic)
    assert fields["fan_RPM"] == [0] and fields["coretemp_min_max_°C"] == [60, 60]
    assert "private" not in str(fields)
    m.drives = Record(
        measured_at=now,
        value=Record(devices={"private": Record(read_bps=2**20, write_bps=None)}),
    )
    assert local_fields(service, "get_disk_usage") == {"SSD_1_read_MiB/s": 1}
    row = Record(
        end_ms=int(now.timestamp() * 1000) - 1000,
        cpu=20,
        ram=None,
        disk=None,
        swap=None,
        gap=False,
    )
    alerts = [
        Record(metric="cpu", measured_at=now - timedelta(seconds=s), value=95)
        for s in (2, 700)
    ]
    service.history = Record(
        page=AsyncMock(return_value=Record(available=True, rows=[row], alerts=alerts))
    )
    fields = local_fields(service, "get_performance_history")
    assert (
        fields["cpu_mean_%"] == 20
        and "alert_1_cpu_%" in fields
        and "alert_2_cpu_%" not in fields
    )


@pytest.mark.parametrize(
    ("question", "topics"),
    [
        ("ce aplicatii consuma cel mai mult din gpu?", ["get_gpu_stats"]),
        ("Ce procese folosesc placa video?", ["get_gpu_stats"]),
        ("What is using the GPU?", ["get_gpu_stats"]),
        ("Ce aplicații folosesc procesorul?", ["get_cpu_usage", "get_top_processes"]),
        ("Cine ocupă cel mai mult RAM?", ["get_memory_info", "get_top_processes"]),
        ("Ce temperatură are CPU?", ["get_cpu_temperature"]),
        ("Care e starea bateriei?", ["get_battery_info"]),
        ("Cât spațiu a rămas pe disc?", ["get_disk_usage"]),
        ("Cine consumă cel mai mult internet?", ["get_network_stats"]),
        ("Ce erori au apărut?", ["get_system_logs"]),
        ("Ce servicii au eșuat?", ["get_running_services"]),
        ("Ce alerte au apărut?", ["get_performance_history"]),
        (
            "Ce aplicații consumă CPU și GPU?",
            ["get_cpu_usage", "get_gpu_stats", "get_top_processes"],
        ),
        ("Ce aplicații consumă GPU în general?", []),
        ("Ce este un GPU?", []),
        ("Scrie o poezie despre RAM", []),
    ],
)
def test_machine_context_by_default(question, topics):
    from app.ai import provider

    request = intent(question, on_device=True)
    assert request.topics == topics
    messages = provider.messages(
        request, question, [], dict.fromkeys(topics, "unavailable"), local=True
    )
    instructions = messages[0]["content"]
    if topics:
        assert (
            "THIS machine" in instructions
            and "Never give generic lists" in instructions
        )
        assert "unavailable" in instructions
    else:
        assert "No live data" in instructions


def test_local_follow_up_refreshes_filtered_subject(service, monkeypatch):
    from app.ai import provider

    run = AsyncMock(return_value="OK")
    monkeypatch.setattr(provider, "run", run)
    service.latest.processes.value.rows.append(process(17, "firefox", 15, 100))
    question = Question(
        question="Și acum?",
        history=[
            {"question": "Ce face PID 17?", "answer": "Old result at 12:34:56"},
            {"question": "Dar acum?", "answer": "Old result"},
        ],
    )
    report = asyncio.run(diagnose(service, question))
    assert report.status == "ok"
    messages = run.await_args.args[1]
    assert "Firefox PID 17" in messages[0]["content"]
    assert "Unidentified PID 42" not in messages[0]["content"]
    assert "Old result" not in str(messages)
    assert messages[-1]["content"] == "Ce face PID 17?"
