"""Fresh identity previews survive local/HTTP transport without retaining source text."""

import hashlib
from uuid import uuid4

import pytest
from httpx import ASGITransport

from app.deid_main import create_app
from app.modules.ai.profiles import ModelRef
from app.modules.deid.api import DeidClient, DeidSettings
from app.modules.deid.identity import IdentityBindingError, IdentityRequired
from app.modules.deid.media import with_document
from app.modules.deid.sessions import SessionBusy
from tests.deid.identity_helpers import resolution
from tests.fakes import fake_registry

NAME = "Иванов Иван Иванович"
ORIGINAL = f"{NAME} пришёл. {NAME} получил копию."


@pytest.fixture(params=[False, True], ids=["local", "http"])
async def edge_client(request):
    registry = fake_registry()
    server = create_app()
    server.state.ai_registry = registry
    client = DeidClient(
        DeidSettings(deid_url="http://deid" if request.param else ""),
        registry,
        transport=ASGITransport(app=server) if request.param else None,
    )
    yield client, registry, server if request.param else None
    await client.aclose()


@pytest.mark.parametrize("kind", ["voice", "photo"])
async def test_changed_media_returns_fresh_challenge_and_requires_new_bindings(edge_client, kind):
    client, registry, server = edge_client
    owner = uuid4()
    session = await client.create_session(owner)
    store = server.state.deid_sessions if server is not None else client.sessions
    registry.get("whisper").transcript = ORIGINAL
    registry.get("ollama").document_text = ORIGINAL
    changed = NAME + " получил копию."

    async def send(binding=None):
        context = {"session_id": session.id, "user_id": owner, "person_resolution": binding}
        if kind == "voice":
            return await client.from_audio(
                b"audio",
                "source.ogg",
                ModelRef(provider="whisper", model="fixture"),
                None,
                **context,
            )
        return await client.from_image(
            b"image",
            "source.jpg",
            "image/jpeg",
            "Проверь документ",
            ModelRef(provider="ollama", model="fixture"),
            None,
            **context,
        )

    with pytest.raises(IdentityRequired) as raised:
        await send()
    old_source = ORIGINAL if kind == "voice" else with_document("Проверь документ", ORIGINAL)
    old = resolution(old_source, (NAME, "a"), (NAME, "b"))
    assert raised.value.detail["text_sha256"] == old.text_sha256
    registry.get("whisper").transcript = changed
    registry.get("ollama").document_text = changed
    with pytest.raises(IdentityBindingError) as raised:
        await send(old)
    detail = raised.value.detail
    assert detail["code"] == "invalid_person_resolution"
    assert detail["reason"] == "text_changed"
    assert "Иванов" not in str(detail) and "Иванов" not in str(raised.value)
    assert not store.entries[session.id].mapping
    assert not store.entries[session.id].mapping.aliases
    fresh_source = changed if kind == "voice" else with_document("Проверь документ", changed)
    fresh = detail["fresh_identity"]
    assert fresh["text_sha256"] == hashlib.sha256(fresh_source.encode()).hexdigest()
    assert len(fresh["groups"][0]["mentions"]) == 1
    result = await send(resolution(fresh_source, (NAME, "a")))
    assert "Иванов" not in result.deid.text and "[ФИО_1]" in result.deid.text
    assert len(store.entries[session.id].mapping) == 1
    assert not registry.get("ollama").chat_calls


async def test_busy_session_keeps_its_meaning_over_http(edge_client):
    client, _, server = edge_client
    owner = uuid4()
    session = await client.create_session(owner)
    store = server.state.deid_sessions if server is not None else client.sessions
    async with store.use(session.id, owner):
        with pytest.raises(SessionBusy):
            await client.deidentify("Вопрос", None, session_id=session.id, user_id=owner)
