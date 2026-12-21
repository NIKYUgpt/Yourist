from uuid import UUID, uuid4

from httpx import ASGITransport, AsyncClient
from sqlalchemy import select

from app.corpus_main import app as corpus
from app.db.session import get_session
from app.deid_main import create_app
from app.main import app
from app.modules.assistant.models import Answer, Dialog, Question
from app.modules.auth.models import RefreshToken, Role, User
from app.modules.deid.api import DeidClient, DeidSettings, DeidUnavailable
from tests.conftest import PASSWORD, bearer, login, register_verified, set_role

ME = "/api/v1/users/me"
BASE = "/api/v1/assistant"


async def populate(client, mailer, email):
    user = await register_verified(client, mailer, email)
    tokens = await login(client, email)
    headers = bearer(tokens)
    dialog = (await client.post(BASE + "/dialogs", headers=headers, json={})).json()
    for payload in ({}, {"dialog_id": dialog["id"]}):
        resp = await client.post(
            BASE + "/questions", headers=headers, json={"text": "Как дают отпуск?", **payload}
        )
        assert resp.status_code == 201, resp.text
    return UUID(user["id"]), tokens


async def test_delete_own_account(client, mailer, db):
    owner, tokens = await populate(client, mailer, "owner@example.com")
    other, other_tokens = await populate(client, mailer, "other@example.com")
    headers = bearer(tokens)
    deid = app.state.deid_client
    extra = await deid.create_session(owner)
    assert (await client.request("DELETE", ME, json={"password": PASSWORD})).status_code == 401
    for payload, code in [
        ({"password": "wrong"}, 403),
        ({"password": PASSWORD, "id": str(other)}, 422),
    ]:
        assert (
            await client.request("DELETE", ME, headers=headers, json=payload)
        ).status_code == code
    assert len(deid.sessions.entries) == 3
    assert (
        await client.request("DELETE", ME, headers=headers, json={"password": PASSWORD})
    ).status_code == 204
    assert extra.id not in deid.sessions.entries
    assert [e.info.user_id for e in deid.sessions.entries.values()] == [other]
    assert list(await db.scalars(select(User.id))) == [other]
    for model in [RefreshToken, Dialog, Question]:
        assert set(await db.scalars(select(model.user_id))) == {other}
    assert sorted(await db.scalars(select(Answer.question_id))) == sorted(
        await db.scalars(select(Question.id))
    )
    assert (await client.get(ME, headers=headers)).status_code == 401
    assert (
        await client.post("/api/v1/auth/refresh", json={"refresh_token": tokens["refresh_token"]})
    ).status_code == 401
    assert (await client.get(ME, headers=bearer(other_tokens))).status_code == 200
    corpus.dependency_overrides[get_session] = app.dependency_overrides[get_session]
    try:
        async with AsyncClient(transport=ASGITransport(app=corpus), base_url="http://test") as c:
            assert (await c.get("/api/v1/corpus/acts", headers=headers)).status_code == 401
    finally:
        corpus.dependency_overrides.pop(get_session)


async def test_delete_fails_closed(client, mailer, db, monkeypatch):
    async def unavailable(uid):
        raise DeidUnavailable("offline")

    uid, tokens = await populate(client, mailer, "owner@example.com")
    monkeypatch.setattr(app.state.deid_client, "delete_user_sessions", unavailable)

    async def delete():
        return await client.request(
            "DELETE", ME, headers=bearer(tokens), json={"password": PASSWORD}
        )

    assert (await delete()).status_code == 503
    assert await db.get(User, uid)
    assert await db.scalar(select(Dialog.id))
    await set_role(db, "owner@example.com", Role.ADMIN)
    assert (await delete()).status_code == 409


async def test_remote_deid_user_scope(ai_registry):
    server = create_app()
    server.state.ai_registry = ai_registry
    transport = ASGITransport(app=server)
    client = DeidClient(DeidSettings(deid_url="http://deid"), ai_registry, transport=transport)
    try:
        owner, other = uuid4(), uuid4()
        await client.create_session(owner)
        keep = await client.create_session(other)
        async with AsyncClient(transport=transport, base_url="http://deid") as c:
            assert (await c.delete(f"/api/v1/deid/users/{owner}/sessions")).status_code == 401
        await client.delete_user_sessions(owner)
        await client.delete_user_sessions(owner)
        assert list(server.state.deid_sessions.entries) == [keep.id]
    finally:
        await client.aclose()
