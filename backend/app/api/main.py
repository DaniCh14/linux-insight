import uvicorn
from fastapi import FastAPI, Request
from fastapi.exceptions import ResponseValidationError
from fastapi.responses import JSONResponse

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
from app.services.metrics import MetricsService

HOST = "127.0.0.1"
PORT = 8000
LOCAL_HOSTS = {f"{HOST}:{PORT}", f"localhost:{PORT}"}


def create_app() -> FastAPI:
    app = FastAPI(title="Linux Insight", docs_url=None, redoc_url=None)
    service = MetricsService()

    @app.middleware("http")
    async def local_only(request: Request, call_next):
        hosts = request.headers.getlist("host")
        origins = request.headers.getlist("origin")
        if (
            len(hosts) != 1
            or hosts[0] not in LOCAL_HOSTS
            or (origins and origins != [f"http://{hosts[0]}"])
        ):
            return JSONResponse({"detail": "forbidden"}, status_code=403)
        if request.url.query:
            return JSONResponse({"detail": "unexpected_query"}, status_code=400)
        response = await call_next(request)
        response.headers["Cache-Control"] = "no-store"
        return response

    @app.exception_handler(ResponseValidationError)
    @app.exception_handler(Exception)
    async def internal_error(request: Request, exc: Exception):
        return JSONResponse({"detail": "internal_error"}, status_code=500)

    @app.get("/api/v1/health")
    async def health() -> Health:
        return Health()

    metrics = "/api/v1/metrics"
    app.get(metrics, response_model=Metrics)(service.snapshot)
    app.get(f"{metrics}/cpu", response_model=Reading[Cpu] | Failure)(service.cpu)
    app.get(f"{metrics}/memory", response_model=Memory)(service.memory)
    app.get(f"{metrics}/disk", response_model=Reading[Disk] | Failure)(service.disk)
    app.get(f"{metrics}/network", response_model=Reading[Network] | Failure)(
        service.network
    )
    return app


if __name__ == "__main__":
    uvicorn.run(
        create_app(), host=HOST, port=PORT, proxy_headers=False, access_log=False
    )
