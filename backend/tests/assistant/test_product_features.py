# ruff: noqa: F811
import json
from datetime import date

import pytest
from sqlalchemy import select

from app.modules.ai.service import load_config, save_config
from app.modules.assistant.models import Answer, Question
from app.modules.corpus.navigation import CorpusNavigator
from app.modules.corpus.snapshot import freeze
from app.modules.search.retrieval import SearchResult
from tests.assistant.test_pipeline import (
    API,
    QUESTION,
    SUPPORTED,
    good_answer,
    is_deid,
    is_verify,
    ollama,  # noqa: F401
    user,  # noqa: F401
)


async def enable(db):
    config = await load_config(db)
    config.corpus_navigation = True
    await save_config(db, config, None)


async def selector(db, key="81"):
    snapshot = await freeze(db, date(2026, 10, 1))
    nav = CorpusNavigator(snapshot)
    return next(k for k, s in nav.sections.items() if any(a.key == key for a in s["articles"]))


def choose(messages, section, keys):
    if "Выбирай дополнительные нормы" not in messages[0]["content"]:
        return None
    payload = json.loads(messages[1]["content"])
    return json.dumps({"section_id": section} if "contents" in payload else {"keys": keys})


async def test_navigation_rescues_empty_search_without_leaking_identity(
    client, db, indexed, ollama, user, monkeypatch
):
    await enable(db)
    section = await selector(db)

    async def empty(*args, **kwargs):
        return SearchResult(QUESTION, date(2026, 10, 1), [], [])

    monkeypatch.setattr("app.modules.assistant.pipeline.search", empty)
    ollama.reply = lambda m: (
        choose(m, section, ["81"])
        or ('{"entities": []}' if is_deid(m) else SUPPORTED if is_verify(m) else good_answer(m))
    )
    response = await client.post(API, json={"text": QUESTION, "date": "2026-10-01"}, headers=user)
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["answer"]["verdict"] == "passed"
    assert body["answer"]["sources"][0]["origin"] == "navigation"
    assert len(body["trace"]["navigation"]["tools"]) == 3
    choices = [
        c for c in ollama.chat_calls if "Выбирай дополнительные" in c["messages"][0]["content"]
    ]
    assert len(choices) == 2
    assert all("Петров" not in str(c) and "89161234567" not in str(c) for c in choices)
    stored = await db.scalar(select(Question))
    assert "Петров" not in str(stored.trace)


@pytest.mark.parametrize("reply", ['{"section_id":"invented"}', "not json"])
async def test_bad_navigation_preserves_original_search(client, db, indexed, ollama, user, reply):
    await enable(db)
    ollama.reply = lambda m: (
        reply
        if "Выбирай дополнительные" in m[0]["content"]
        else '{"entities": []}'
        if is_deid(m)
        else SUPPORTED
        if is_verify(m)
        else good_answer(m)
    )
    response = await client.post(API, json={"text": QUESTION, "date": "2026-10-01"}, headers=user)
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["answer"]["verdict"] == "passed"
    assert body["trace"]["navigation"]["choices"][-1]["status"] == "error"


async def test_missing_norms_are_verified_and_sources_belong_to_each_attempt(
    client, db, indexed, ollama, user, monkeypatch
):
    from app.modules.search.retrieval import search

    await enable(db)

    async def only_81(*args, **kwargs):
        found = await search(*args, **kwargs)
        found.hits = [h for h in found.hits if h.key == "81"][:1]
        return found

    monkeypatch.setattr("app.modules.assistant.pipeline.search", only_81)
    verifications = iter(
        [
            json.dumps(
                {
                    "verdict": "unsupported",
                    "issues": [],
                    "missing": "Документы",
                    "missing_norms": [
                        {"act": act, "article": key, "claim": "Документы", "reason": "Проверка"}
                        for act, key in (
                            ("pravo_actual:64284", "58"),
                            ("foreign:64284", "81"),
                            ("pravo_actual:64284", "999"),
                        )
                    ],
                }
            ),
            SUPPORTED,
        ]
    )

    def reply(m):
        if "Выбирай дополнительные" in m[0]["content"]:
            return '{"section_id": null}'
        if is_deid(m):
            return '{"entities": []}'
        if is_verify(m):
            return next(verifications)
        return good_answer(m)

    ollama.reply = reply
    response = await client.post(API, json={"text": QUESTION, "date": "2026-10-01"}, headers=user)
    assert response.status_code == 201, response.text
    rows = list(await db.scalars(select(Answer).order_by(Answer.attempt)))
    assert len(rows) == 2 and rows[1].is_final
    assert [s["key"] for s in rows[0].sources] == ["81"]
    assert [s["key"] for s in rows[1].sources] == ["81", "58"]
    assert [t["status"] for t in response.json()["trace"]["missing_norms"]["tools"]] == [
        "ok",
        "error",
        "error",
    ]


async def test_restoration_only_changes_outgoing_answer_and_can_be_disabled(
    client, db, indexed, ollama, user
):
    text = "Я Иванов Иван Иванович, уволен за прогул. Что делать?"
    ollama.reply = lambda m: (
        '{"entities": []}'
        if is_deid(m)
        else SUPPORTED
        if is_verify(m)
        else "Для [ФИО_1]: не позднее 3 рабочих дней [1]."
    )
    response = await client.post(API, json={"text": text}, headers=user)
    assert response.status_code == 201, response.text
    assert response.json()["text"] == text
    assert (
        response.json()["answer"]["text"]
        == "Для Иванова Ивана Ивановича: не позднее 3 рабочих дней [1]."
    )
    stored = await db.scalar(select(Answer))
    assert stored.text == "Для [ФИО_1]: не позднее 3 рабочих дней [1]."
    saved = (await client.get(f"{API}/{response.json()['id']}", headers=user)).json()
    assert "Иванов" not in str(saved)
    config = await load_config(db)
    config.restore_grammar = False
    await save_config(db, config, None)
    response = await client.post(API, json={"text": text}, headers=user)
    assert response.json()["answer"]["text"].startswith("Для Иванов Иван Иванович:")


async def test_navigation_does_not_use_future_redaction(client, db, indexed, ollama, user):
    await enable(db)
    response = await client.post(API, json={"text": QUESTION, "date": "2001-01-01"}, headers=user)
    assert response.status_code == 201
    assert response.json()["answer"]["verdict"] == "no_sources"
    assert not any(
        "Выбирай дополнительные" in c["messages"][0]["content"] for c in ollama.chat_calls
    )


async def test_navigation_timeout_keeps_original_sources(monkeypatch):
    import asyncio
    from types import SimpleNamespace

    from app.modules.assistant.navigation import Navigation
    from app.modules.corpus.navigation import Limits
    from tests.evaluation.test_navigation import snapshot

    # Подготовка оглавления и схемы не должна исчерпать бюджет до вызова chat.
    # Подменяем часы только в навигации. Таймер asyncio остаётся настоящим.
    clock = SimpleNamespace(monotonic=lambda: 0.0)
    monkeypatch.setattr("app.modules.corpus.navigation.time", clock)
    monkeypatch.setattr("app.modules.assistant.navigation.time", clock)

    class Slow:
        cancelled = False

        async def chat(self, *args, **kwargs):
            try:
                await asyncio.Event().wait()
            except asyncio.CancelledError:
                self.cancelled = True
                raise

    ai = Slow()
    nav = Navigation(
        CorpusNavigator(snapshot(), Limits(seconds=0.01)), None, ai, date(2026, 11, 15)
    )
    async with asyncio.timeout(5):
        sources = await nav.supplement("masked question", [], ["original-source"])
    assert ai.cancelled
    assert sources == ["original-source"]
    assert nav.calls[-1] == {"status": "error", "error_type": "TimeoutError"}


async def test_invalid_snapshot_falls_back_to_search(
    client, db, indexed, ollama, user, monkeypatch
):
    await enable(db)

    async def invalid(*args, **kwargs):
        raise ValueError("fixture")

    monkeypatch.setattr("app.modules.assistant.navigation.freeze", invalid)
    response = await client.post(API, json={"text": QUESTION}, headers=user)
    assert response.status_code == 201, response.text
    assert response.json()["answer"]["verdict"] == "passed"
    assert response.json()["trace"]["navigation"] == {"error_type": "ValueError"}
