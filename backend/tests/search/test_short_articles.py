from dataclasses import replace

import pytest
from sqlalchemy import select

from app.modules.corpus.models import ArticleVersion
from app.modules.search import retrieval
from app.modules.search.models import Chunk
from tests.search.conftest import BEFORE_AGENCIES, NOW


@pytest.fixture
async def parts(db, synced):
    # Две версии одной статьи. Вставляем части в обратном порядке, чтобы
    # идентификаторы фрагментов не совпадали с их порядком в законе.
    versions = list(await db.scalars(select(ArticleVersion).where(ArticleVersion.key == "81")))
    assert len(versions) == 2
    for version in versions:
        for i in [7, 4, 1]:
            db.add(
                Chunk(
                    version_id=version.id,
                    ord={7: 2, 4: 1, 1: 0}[i],
                    text=f"часть {i}, версия {version.id}" + (" опоздание" if i == 7 else ""),
                    refs=[[["часть", str(i)]]],
                    context="ТК РФ",
                )
            )
    await db.flush()


async def test_whole_short_article_preserves_rank_and_version(db, parts):
    versions = set()
    for day in [NOW, BEFORE_AGENCIES]:
        raw = await retrieval.search(db, None, "опоздание", day, k=1, complete_articles=False)
        found = await retrieval.search(db, None, "опоздание", day, k=1)
        [anchor] = raw.hits
        [full] = found.hits
        assert anchor.refs == [[["часть", "7"]]]
        version = (await db.get(Chunk, anchor.chunk_id)).version_id
        versions.add(version)
        assert full == replace(
            anchor,
            text="\n".join(f"часть {n}, версия {version}" for n in (1, 4, 7)) + " опоздание",
            refs=[[["часть", str(n)]] for n in (1, 4, 7)],
        )
    assert len(versions) == 2


async def test_no_duplicate_expansion_with_two_hits(db, parts):
    raw = await retrieval.search(db, None, "ст. 81", NOW, k=2, complete_articles=False)
    assert len(raw.hits) == 2
    assert (await retrieval.search(db, None, "ст. 81", NOW, k=2)).hits == raw.hits


@pytest.mark.parametrize("cap", ["MAX_ADDED_CHARS", "MAX_SOURCE_CHARS", "SHORT_ARTICLE_CHARS"])
async def test_article_is_added_only_in_full(db, parts, monkeypatch, cap):
    raw = await retrieval.search(db, None, "опоздание", NOW, k=1, complete_articles=False)
    full = await retrieval.search(db, None, "опоздание", NOW, k=1)
    limit = len(full.hits[0].text)
    if cap == "MAX_ADDED_CHARS":
        limit -= len(raw.hits[0].text)
    monkeypatch.setattr(retrieval, cap, limit - 1)
    assert (await retrieval.search(db, None, "опоздание", NOW, k=1)).hits == raw.hits
    monkeypatch.setattr(retrieval, cap, limit)
    assert (await retrieval.search(db, None, "опоздание", NOW, k=1)).hits == full.hits


async def test_merge_before_expansion_keeps_issue_numbers(db, parts):
    found, links = await retrieval.search_issues(db, None, "опоздание", ["опоздание"], NOW)
    assert links == [[1]]
    assert len(found.hits) == 1
    assert len(found.hits[0].refs) == 3
