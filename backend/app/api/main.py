import asyncio
import json
import re
from contextlib import suppress

import uvicorn
from fastapi import (
    FastAPI,
    HTTPException,
    Path,
    Request,
    WebSocket,
    WebSocketDisconnect,
)
from fastapi.exceptions import ResponseValidationError
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import ValidationError

from app.ai import preferences
from app.ai.diagnosis import Question, Report, diagnose
from app.collectors.applications import matching_windows
from app.collectors.media import matching_media
from app.schemas.details import DesktopMatch
from app.schemas.history import HistoryPage
from app.schemas.metrics import (
    Cpu,
    Disk,
    Failure,
    Health,
    Memory,
    Metrics,
    Network,
    Reading,
)
from app.services import systemd
from app.services.actions import Actions, Selection
from app.services.firefox import TabSnapshot, firefox_session, read_tabs
from app.services.local_access import dashboard_owner
from app.services.metrics import MetricsService

HOST = "127.0.0.1"
PORT = 8000
LOCAL_HOSTS = {f"{HOST}:{PORT}", f"localhost:{PORT}"}


AI_SETTINGS = "/api/v1/ai/settings"
CHAT = "/api/v1/chat"
SERVICES = "/api/v1/services"
LOGS = "/api/v1/logs"
CONTROL = "/api/v1/services/control"
TABS = "/api/v1/processes/firefox"
WINDOWS = "/api/v1/processes/windows"
ACTION = "/api/v1/processes/stop"
VIEWERS = {"http://127.0.0.1:5173", "http://127.0.0.1:4173"}


def create_app() -> FastAPI:
    settings_lock = asyncio.Lock()
    diagnosis = asyncio.Lock()
    actions = Actions()
    browser = firefox_session()
    tab_lookup = asyncio.Lock()
    tab_clients = asyncio.Semaphore(4)
    lookup = asyncio.Semaphore(4)
    service = MetricsService()
    app = FastAPI(
        title="Linux Insight", docs_url=None, redoc_url=None, lifespan=service.lifespan
    )

    @app.middleware("http")
    async def local_only(request: Request, call_next):
        hosts = request.headers.getlist("host")
        origins = request.headers.getlist("origin")
        history_view = (
            request.method == "GET"
            and request.url.path.startswith("/api/v1/history/")
            and len(origins) == 1
            and origins[0] in VIEWERS
        )
        private_post = (
            request.url.path
            in {AI_SETTINGS, CHAT, ACTION, WINDOWS, TABS, SERVICES, LOGS, CONTROL}
            and request.method == "POST"
        )
        if (
            len(hosts) != 1
            or hosts[0] not in LOCAL_HOSTS
            or (private_post and (len(origins) != 1 or origins[0] not in VIEWERS))
            or (
                not private_post
                and not history_view
                and origins
                and origins != [f"http://{hosts[0]}"]
            )
        ):
            return JSONResponse({"detail": "forbidden"}, status_code=403)
        if request.url.query:
            return JSONResponse({"detail": "unexpected_query"}, status_code=400)
        response = await call_next(request)
        if private_post or history_view:
            response.headers["Access-Control-Allow-Origin"] = origins[0]
        response.headers["Cache-Control"] = "no-store"
        return response

    @app.exception_handler(ResponseValidationError)
    @app.exception_handler(Exception)
    async def internal_error(request: Request, exc: Exception):
        return JSONResponse({"detail": "internal_error"}, status_code=500)

    async def verified(request: Request) -> bool:
        viewer_port = int(request.headers["origin"].rsplit(":", 1)[1])
        if not request.client or request.client.host != HOST:
            return False
        return await asyncio.to_thread(
            dashboard_owner, request.client.port, viewer_port, PORT
        )

    async def payload(request: Request, limit: int = 1024) -> bytearray | None:
        if request.headers.get("content-type", "").split(";")[0] != "text/plain":
            return None
        raw = bytearray()
        async for chunk in request.stream():
            if len(raw) + len(chunk) > limit:
                return None
            raw.extend(chunk)
        return raw

    @app.get("/api/v1/history/{before}")
    async def history(before: int = Path(ge=0, le=9999999999999)) -> HistoryPage:
        return await service.history.page(before)

    @app.get("/api/v1/history/range/{start}/{end}")
    async def history_range(
        start: int = Path(ge=0, le=9999999999999),
        end: int = Path(gt=0, le=9999999999999),
    ) -> HistoryPage:
        if not 0 < end - start <= 31 * 86400000:
            raise HTTPException(422, "invalid_range")
        return await service.history.page(end, start)

    @app.post(AI_SETTINGS)
    async def ai_settings(request: Request) -> preferences.State:
        raw = await payload(request)
        try:
            command = preferences.Command.model_validate_json(raw or b"")
        except ValidationError:
            raise HTTPException(422, "invalid_settings") from None
        if lookup.locked():
            raise HTTPException(429, "busy")
        async with lookup:
            if not await verified(request):
                raise HTTPException(403, "forbidden")
            async with settings_lock:
                return await preferences.update(command)

    async def stream_chat(question: Question):
        queue: asyncio.Queue[str | Report] = asyncio.Queue(maxsize=16)

        async def produce():
            if diagnosis.locked():
                await queue.put(Report(status="busy"))
                return
            async with diagnosis:
                report = await diagnose(service, question, queue.put)
            await queue.put(report)

        async with asyncio.TaskGroup() as group:
            task = group.create_task(produce())
            try:
                while True:
                    item = await queue.get()
                    if isinstance(item, Report):
                        yield item.model_dump_json() + "\n"
                        return
                    yield json.dumps({"delta": item}, ensure_ascii=False) + "\n"
            finally:
                task.cancel()

    @app.post(CHAT, response_model=Report)
    async def chat(request: Request) -> Report | StreamingResponse:
        raw = await payload(request, limit=16384)
        try:
            question = Question.model_validate_json(raw or b"")
        except ValidationError:
            raise HTTPException(422, "invalid_question") from None
        if request.headers.get("accept") == "application/x-ndjson":
            if not await verified(request):
                raise HTTPException(403, "forbidden")
            return StreamingResponse(
                stream_chat(question),
                media_type="application/x-ndjson",
                headers={"X-Content-Type-Options": "nosniff"},
            )
        if diagnosis.locked():
            return Report(status="busy")
        async with diagnosis:
            if not await verified(request):
                raise HTTPException(403, "forbidden")
            # A JSON client can disappear while waiting for the first model token.
            async with asyncio.TaskGroup() as group:
                generation = group.create_task(diagnose(service, question))
                disconnect = group.create_task(request.receive())
                await asyncio.wait(
                    (generation, disconnect), return_when=asyncio.FIRST_COMPLETED
                )
                if generation.done():
                    disconnect.cancel()
                    return generation.result()
                generation.cancel()
                return Report(status="failed")

    @app.post(SERVICES)
    @app.post(LOGS)
    @app.post(CONTROL)
    async def services(request: Request) -> systemd.Result:
        raw = await payload(request)
        if not raw:
            return systemd.Result(status="invalid")
        if lookup.locked():
            return systemd.Result(status="busy")
        async with lookup:
            if not await verified(request):
                return systemd.Result(status="denied")
        try:
            match request.url.path:
                case "/api/v1/services/control":
                    task = systemd.Selection.model_validate_json(raw)
                case "/api/v1/logs":
                    task = systemd.Query.model_validate_json(raw)
                case _:
                    task = (
                        None
                        if raw == b"{}"
                        else systemd.DetailRequest.model_validate_json(raw)
                    )
        except ValidationError:
            return systemd.Result(status="invalid")
        return await asyncio.to_thread(systemd.execute, task)

    @app.post(TABS)
    async def firefox_tabs(request: Request) -> TabSnapshot | None:
        raw = await payload(request)
        if not raw or not re.fullmatch(rb"[0-9a-f]{32}", raw) or tab_clients.locked():
            return None
        async with tab_clients:
            if not await verified(request):
                return None
            # Serialize AT-SPI reads, leaving time for the helper before the
            # extension's three-second deadline. Each client has its own nonce.
            try:
                await asyncio.wait_for(tab_lookup.acquire(), timeout=0.85)
            except TimeoutError:
                return None
            try:
                return await asyncio.to_thread(read_tabs, browser, raw.decode())
            finally:
                tab_lookup.release()

    @app.post(WINDOWS)
    async def windows(request: Request) -> list[DesktopMatch] | None:
        raw = await payload(request)
        if not raw or lookup.locked():
            return None
        query = raw.decode(errors="replace").strip()
        if not query or len(query) > 128:
            return None
        async with lookup:
            if not await verified(request):
                return None
            sample = service.latest.processes.value
            if not sample:
                return None
            windows, media = await asyncio.gather(
                asyncio.to_thread(matching_windows, query),
                asyncio.to_thread(matching_media, query),
            )
            if windows is None and not media:
                return None
            sources = dict.fromkeys(windows or (), "window")
            sources.update(dict.fromkeys(media or (), "media"))
            return [
                DesktopMatch(pid=row.pid, start=row.start, source=sources[row.pid])
                for row in sample.rows
                if row.owned and row.pid in sources
            ]

    @app.post(ACTION)
    async def stop(request: Request) -> dict[str, str]:
        raw = await payload(request)
        if not raw:
            return {"status": "invalid"}
        try:
            selection = Selection.model_validate_json(raw)
        except ValidationError:
            return {"status": "invalid"}
        if not await verified(request):
            return {"status": "unauthorized"}
        sample = service.latest.processes.value
        if not sample:
            return {"status": "unavailable"}
        row = next((r for r in sample.rows if r.pid == selection.pid), None)
        if not row:
            return {"status": "exited"}
        if (row.start, row.name) != (selection.start, selection.name):
            return {"status": "stale"}
        if not row.owned:
            return {"status": "denied"}
        return {"status": await asyncio.to_thread(actions.run, selection)}

    @app.get("/api/v1/health")
    async def health() -> Health:
        return Health()

    metrics = "/api/v1/metrics"

    @app.get(metrics)
    async def snapshot() -> Metrics:
        return service.latest

    @app.get(f"{metrics}/cpu")
    async def cpu() -> Reading[Cpu] | Failure:
        return service.latest.cpu

    @app.get(f"{metrics}/memory")
    async def memory() -> Memory:
        return service.latest.memory

    @app.get(f"{metrics}/disk")
    async def disk() -> Reading[Disk] | Failure:
        return service.latest.disk

    @app.get(f"{metrics}/network")
    async def network() -> Reading[Network] | Failure:
        return service.latest.network

    @app.websocket(f"{metrics}/live")
    async def live(socket: WebSocket):
        hosts = socket.headers.getlist("host")
        origins = socket.headers.getlist("origin")
        if (
            len(hosts) != 1
            or hosts[0] not in LOCAL_HOSTS
            or len(origins) != 1
            or origins[0]
            not in {
                f"http://{hosts[0]}",
                "http://127.0.0.1:5173",
                "http://127.0.0.1:4173",
            }
            or socket.scope["query_string"]
            or service.clients >= 16
        ):
            await socket.close(code=1008)
            return
        service.clients += 1
        try:
            await socket.accept()
            await stream(socket, service)
        finally:
            service.clients -= 1

    return app


async def stream(socket: WebSocket, service: MetricsService):
    # This stream is send-only. Listen for disconnects even between ticks.
    incoming = asyncio.create_task(socket.receive())
    try:
        while not incoming.done():
            changed = service.changed
            async with asyncio.timeout(5):
                await socket.send_text(service.latest.model_dump_json())
            update = asyncio.create_task(changed.wait())
            try:
                await asyncio.wait(
                    (incoming, update), return_when=asyncio.FIRST_COMPLETED
                )
            finally:
                update.cancel()
        if incoming.result()["type"] == "websocket.receive":
            async with asyncio.timeout(5):
                await socket.close(code=1008)
    except TimeoutError:
        # The transport may also be blocked during the closing handshake.
        with suppress(TimeoutError, WebSocketDisconnect, RuntimeError):
            async with asyncio.timeout(1):
                await socket.close(code=1013)
    except WebSocketDisconnect:
        pass
    finally:
        incoming.cancel()
        await asyncio.gather(incoming, return_exceptions=True)


if __name__ == "__main__":
    uvicorn.run(
        create_app(),
        host=HOST,
        port=PORT,
        proxy_headers=False,
        access_log=False,
        ws="websockets-sansio",
        ws_max_size=1024,
        ws_max_queue=1,
        ws_per_message_deflate=False,
    )
