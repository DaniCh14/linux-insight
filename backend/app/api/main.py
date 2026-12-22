import asyncio
import secrets
import sys
from contextlib import suppress

import uvicorn
from fastapi import FastAPI, Request, WebSocket, WebSocketDisconnect
from fastapi.exceptions import ResponseValidationError
from fastapi.responses import JSONResponse
from pydantic import ValidationError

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
from app.services.actions import Actions, Selection
from app.services.metrics import MetricsService

HOST = "127.0.0.1"
PORT = 8000
LOCAL_HOSTS = {f"{HOST}:{PORT}", f"localhost:{PORT}"}


ACTION = "/api/v1/processes/stop"
VIEWERS = {"http://127.0.0.1:5173", "http://127.0.0.1:4173"}


def create_app(control_code: str | None = None) -> FastAPI:
    actions = Actions()
    service = MetricsService()
    app = FastAPI(
        title="Linux Insight", docs_url=None, redoc_url=None, lifespan=service.lifespan
    )

    @app.middleware("http")
    async def local_only(request: Request, call_next):
        hosts = request.headers.getlist("host")
        origins = request.headers.getlist("origin")
        manual = request.url.path == ACTION and request.method == "POST"
        if (
            len(hosts) != 1
            or hosts[0] not in LOCAL_HOSTS
            or (manual and (len(origins) != 1 or origins[0] not in VIEWERS))
            or (not manual and origins and origins != [f"http://{hosts[0]}"])
        ):
            return JSONResponse({"detail": "forbidden"}, status_code=403)
        if request.url.query:
            return JSONResponse({"detail": "unexpected_query"}, status_code=400)
        response = await call_next(request)
        if manual:
            response.headers["Access-Control-Allow-Origin"] = origins[0]
        response.headers["Cache-Control"] = "no-store"
        return response

    @app.exception_handler(ResponseValidationError)
    @app.exception_handler(Exception)
    async def internal_error(request: Request, exc: Exception):
        return JSONResponse({"detail": "internal_error"}, status_code=500)

    @app.post(ACTION)
    async def stop(request: Request) -> dict[str, str]:
        if request.headers.get("content-type", "").split(";")[0] != "text/plain":
            return {"status": "invalid"}
        raw = bytearray()
        async for chunk in request.stream():
            if len(raw) + len(chunk) > 1024:
                return {"status": "invalid"}
            raw.extend(chunk)
        try:
            selection = Selection.model_validate_json(raw)
        except ValidationError:
            return {"status": "invalid"}
        if not control_code or not secrets.compare_digest(
            control_code.encode(), selection.code.get_secret_value().encode()
        ):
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
    code = secrets.token_urlsafe(16) if sys.stderr.isatty() else None
    if code:
        print(f"Manual process control code: {code}", file=sys.stderr)
    uvicorn.run(
        create_app(code),
        host=HOST,
        port=PORT,
        proxy_headers=False,
        access_log=False,
        ws="websockets-sansio",
        ws_max_size=1024,
        ws_max_queue=1,
        ws_per_message_deflate=False,
    )
