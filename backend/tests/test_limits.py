import asyncio

import pytest
from fastapi import HTTPException
from httpx import ASGITransport, AsyncClient
from sqlalchemy.exc import TimeoutError as PoolTimeout
from uvicorn.middleware.proxy_headers import ProxyHeadersMiddleware

from app.core.config import Settings
from app.core.limits import RateLimiter
from app.db.session import build_engine
from app.main import app
from app.modules.assistant.pipeline import Pipeline
from tests.conftest import PASSWORD, bearer, login, register_verified


def test_window_and_bound(monkeypatch):
    now = 100.0
    limiter = RateLimiter(Settings(rate_window_seconds=5), clock=lambda: now)
    monkeypatch.setattr("app.core.limits.MAX_KEYS", 2)
    limiter.check(("a", 1), ("b", 2))
    now += 1.2
    with pytest.raises(HTTPException) as exc:
        limiter.check(("a", 1), ("b", 2))
    assert exc.value.headers["Retry-After"] == "4"
    limiter.check(("b", 2))
    with pytest.raises(HTTPException):
        limiter.check(("c", 1))
    now = 105
    limiter.check(("c", 1))
    assert set(limiter.buckets) == {"b", "c"}


@pytest.mark.parametrize("route,first", [("login", 401), ("register", 201)])
async def test_auth_limits_and_proxy(client, route, first):
    app.state.limiter = RateLimiter(
        Settings(rate_login_ip=1, rate_login_email=1, rate_register_ip=1, rate_register_email=1)
    )
    wrapped = ProxyHeadersMiddleware(app, trusted_hosts="10.0.0.1")

    async def send(peer, xff, email):
        transport = ASGITransport(app=wrapped, client=(peer, 5555))
        async with AsyncClient(transport=transport, base_url="http://test") as c:
            return await c.post(
                "/api/v1/auth/" + route,
                json={"email": email, "password": PASSWORD, "pd_consent": True},
                headers={"X-Forwarded-For": xff},
            )

    assert (await send("192.0.2.1", "1.1.1.1", "first@example.com")).status_code == first
    spoof = await send("192.0.2.1", "2.2.2.2", "new@example.com")
    assert spoof.status_code == 429 and int(spoof.headers["retry-after"]) > 0
    assert (await send("10.0.0.1", "192.0.2.2", "FIRST@example.com")).status_code == 429
    assert (await send("10.0.0.1", "192.0.2.2", "new@example.com")).status_code == first
    assert (await send("10.0.0.1", "192.0.2.3", "third@example.com")).status_code == first
    assert (
        await send("10.0.0.1", "198.51.100.1, 192.0.2.3", "fourth@example.com")
    ).status_code == 429
    assert all("@" not in key for key in app.state.limiter.buckets)


async def test_questions_share_user_quota(client, mailer):
    app.state.limiter = RateLimiter(Settings(rate_questions_user=1))
    base = "/api/v1/assistant/questions"

    async def user(email):
        await register_verified(client, mailer, email)
        return bearer(await login(client, email))

    a = await user("a@example.com")
    b = await user("b@example.com")
    data = {"text": "Как дают отпуск?"}
    assert (await client.post(base, headers=a, json=data)).status_code == 201
    for route in ["/voice", "/photo"]:
        r = await client.post(
            base + route, headers=a, files={"file": ("a.png", b"data", "image/png")}
        )
        assert r.status_code == 429 and r.headers["retry-after"]
    again = bearer(await login(client, "a@example.com"))
    assert (await client.post(base, headers=again, json=data)).status_code == 429
    assert (await client.post(base, headers=b, json=data)).status_code == 201


@pytest.mark.parametrize(
    "overrides",
    [
        {"db_pool_size": 20},
        {"db_pool_size": 10, "max_concurrent_questions": 11},
        {"max_concurrent_questions": 0},
        {"db_pool_timeout_seconds": 0},
    ],
)
def test_pool_requires_reserve_and_positive_limits(overrides):
    with pytest.raises(ValueError):
        Settings(**overrides)


async def test_pool_does_not_overflow_and_reuses_released_connection():
    engine = build_engine(
        Settings(db_pool_size=2, max_concurrent_questions=1, db_pool_timeout_seconds=0.1)
    )
    try:
        assert engine.pool.timeout() == 0.1
        async with engine.connect():
            async with engine.connect():
                with pytest.raises(PoolTimeout):
                    async with engine.connect():
                        pytest.fail("Соединение сверх лимита")
            async with engine.connect():
                assert engine.pool.checkedout() == 2
    finally:
        await engine.dispose()


async def test_question_capacity_precedes_db_and_preserves_history(client, mailer, monkeypatch):
    base = "/api/v1/assistant/questions"
    data = {"text": "Как дают отпуск?"}
    await register_verified(client, mailer, "first@example.org")
    await register_verified(client, mailer, "second@example.org")
    first = bearer(await login(client, "first@example.org"))
    second = bearer(await login(client, "second@example.org"))
    monkeypatch.setattr(app.state, "question_slots", asyncio.BoundedSemaphore(1))
    app.state.limiter = RateLimiter(Settings(rate_questions_user=1))
    entered = asyncio.Event()
    release = asyncio.Event()
    ask = Pipeline.ask

    async def paused(*args, **kwargs):
        entered.set()
        await release.wait()
        return await ask(*args, **kwargs)

    monkeypatch.setattr(Pipeline, "ask", paused)
    async with asyncio.timeout(10):
        pending = asyncio.create_task(client.post(base, headers=first, json=data))
        try:
            await entered.wait()
            for route in ["", "/voice", "/photo"]:
                payload = {"files": {"file": ("file", b"data")}} if route else {"json": data}
                r = await client.post(base + route, headers=second, **payload)
                assert r.status_code == 503
                assert int(r.headers["retry-after"]) > 0
            # При перегрузке даже авторизация вопроса не должна занимать соединение.
            assert (await client.post(base, json=data)).status_code == 503
            headers = bearer(await login(client, "second@example.org"))
            for path in [base, "/api/v1/assistant/dialogs"]:
                assert (await client.get(path, headers=headers)).status_code == 200
        finally:
            release.set()
            result = await pending
    assert result.status_code == 201
    # Отказы 503 не расходуют квоту пользователя, а отказ 401 освобождает место.
    assert (await client.post(base, json=data)).status_code == 401
    assert (await client.post(base, headers=second, json=data)).status_code == 201


async def test_cancelled_question_releases_slot(client, mailer, monkeypatch):
    await register_verified(client, mailer, "cancel@example.org")
    headers = bearer(await login(client, "cancel@example.org"))
    slots = asyncio.BoundedSemaphore(1)
    monkeypatch.setattr(app.state, "question_slots", slots)
    entered = asyncio.Event()

    async def paused(*args, **kwargs):
        entered.set()
        await asyncio.Event().wait()

    monkeypatch.setattr(Pipeline, "ask", paused)
    async with asyncio.timeout(5):
        task = asyncio.create_task(
            client.post(
                "/api/v1/assistant/questions", headers=headers, json={"text": "Как дают отпуск?"}
            )
        )
        try:
            await entered.wait()
            assert slots.locked()
        finally:
            task.cancel()
            with pytest.raises(asyncio.CancelledError):
                await task
    assert not slots.locked()
