from pathlib import Path

import pytest

from app.evaluation.real_flow import seed
from app.modules.deid.sessions import SessionBusy, SessionExpired


async def test_web_client_is_available_on_api_origin(client):
    response = await client.get("/client/")
    assert response.status_code == 200
    assert 'src="./app.mjs"' in response.text
    module = await client.get("/client/identity.mjs")
    assert module.status_code == 200
    assert "QuestionFlow" in module.text
    assert "javascript" in module.headers["content-type"]


@pytest.mark.parametrize(
    "error,code", [(SessionBusy, "session_busy"), (SessionExpired, "session_expired")]
)
async def test_session_errors_have_distinct_machine_codes(client, monkeypatch, error, code):
    from app.main import app

    @app.get("/__test_session_error")
    async def fail():
        raise error("synthetic error")

    try:
        response = await client.get("/__test_session_error")
        assert response.status_code == 409
        assert response.json()["detail"]["code"] == code
    finally:
        app.router.routes[:] = [
            r for r in app.router.routes if getattr(r, "path", None) != "/__test_session_error"
        ]


async def test_smoke_seed_cannot_touch_the_test_or_production_database():
    with pytest.raises(ValueError, match="dedicated"):
        await seed(Path("not-opened.json"))
