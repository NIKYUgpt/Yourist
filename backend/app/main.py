"""Основной API: пользователи, вопросы к ассистенту, поиск норм, настройки нейросетей."""

import asyncio
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager, suppress
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from app import __version__
from app.core import health
from app.core.config import get_settings
from app.core.limits import RateLimiter
from app.db.session import SessionLocal, engine
from app.modules.ai.config import get_provider_settings
from app.modules.ai.registry import build_registry
from app.modules.ai.router import router as ai_router
from app.modules.assistant.retention import run_cleanup
from app.modules.assistant.router import router as assistant_router
from app.modules.auth.router import router as auth_router
from app.modules.deid.api import (
    DeidClient,
    DeidUnavailable,
    get_deid_settings,
    install_identity_handlers,
)
from app.modules.deid.sessions import SessionBusy, SessionExpired, SessionLimit
from app.modules.search.router import router as search_router


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    app.state.ai_registry = build_registry(get_provider_settings())
    app.state.deid_client = DeidClient(get_deid_settings(), app.state.ai_registry)
    settings = get_settings()
    cleanup = None
    if settings.history_retention_days:
        cleanup = asyncio.create_task(run_cleanup(SessionLocal, app.state.deid_client, settings))
    try:
        yield
    finally:
        if cleanup is not None:
            cleanup.cancel()
            with suppress(asyncio.CancelledError):
                await cleanup
        await app.state.deid_client.aclose()
        await app.state.ai_registry.aclose()
        await engine.dispose()


def create_app() -> FastAPI:
    settings = get_settings()
    logging.basicConfig(level=logging.INFO)

    app = FastAPI(title="Yourist API", version=__version__, lifespan=lifespan)
    app.state.limiter = RateLimiter(settings)
    app.state.question_slots = asyncio.BoundedSemaphore(settings.max_concurrent_questions)
    install_identity_handlers(app)

    async def deid_error(request, exc):
        code = (
            503
            if isinstance(exc, DeidUnavailable)
            else 429
            if isinstance(exc, SessionLimit)
            else 409
        )
        reason = (
            "deid_unavailable"
            if isinstance(exc, DeidUnavailable)
            else "session_limit"
            if isinstance(exc, SessionLimit)
            else "session_busy"
            if isinstance(exc, SessionBusy)
            else "session_expired"
        )
        return JSONResponse(
            status_code=code, content={"detail": {"code": reason, "message": str(exc)}}
        )

    for exception in (DeidUnavailable, SessionBusy, SessionExpired, SessionLimit):
        app.add_exception_handler(exception, deid_error)
    if settings.cors_origins:
        app.add_middleware(
            CORSMiddleware,
            allow_origins=settings.cors_origins,
            allow_credentials=True,
            allow_methods=["*"],
            allow_headers=["*"],
        )
    app.include_router(health.router, prefix="/api/v1")
    app.include_router(auth_router, prefix="/api/v1")
    app.include_router(ai_router, prefix="/api/v1")
    app.include_router(search_router, prefix="/api/v1")
    app.include_router(assistant_router, prefix="/api/v1")
    client = Path(__file__).resolve().parents[2] / "client"
    if client.is_dir():

        @app.get("/verify-email", include_in_schema=False)
        async def verify_page(request: Request):
            # Старые письма содержат query. Не оставляем его в access log Uvicorn.
            request.scope["query_string"] = b""
            return FileResponse(
                client / "verify.html",
                headers={"Referrer-Policy": "no-referrer", "Cache-Control": "no-store"},
            )

        app.mount("/client", StaticFiles(directory=client, html=True), name="client")
    return app


app = create_app()
