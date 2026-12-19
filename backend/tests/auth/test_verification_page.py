import logging

from app.core.config import Settings
from app.core.limits import RateLimiter
from app.main import app
from tests.conftest import last_email_token, register


async def test_verification_page(client, mailer, caplog):
    with caplog.at_level(logging.INFO):
        await register(client, "page@example.org")
    token = last_email_token(mailer)
    assert "/verify-email#token=" + token in mailer.outbox[-1].get_content()
    assert token not in caplog.text
    page = await client.get("/verify-email")
    assert page.status_code == 200 and token not in page.text
    assert page.headers["referrer-policy"] == "no-referrer"
    assert page.headers["cache-control"] == "no-store"


async def test_resend_limits(client):
    app.state.limiter = RateLimiter(Settings(rate_resend_ip=2, rate_resend_email=1))

    async def send(user):
        return await client.post(
            "/api/v1/auth/resend-verification", json={"email": user + "@example.org"}
        )

    assert (await send("first")).status_code == 202
    by_address = await send("FIRST")
    assert by_address.status_code == 429 and int(by_address.headers["retry-after"]) > 0
    assert (await send("second")).status_code == 202
    by_ip = await send("third")
    assert by_ip.status_code == 429 and int(by_ip.headers["retry-after"]) > 0
