from datetime import date

import pytest

from app.modules.corpus.models import ArticleVersion, RedactionArticle
from app.modules.corpus.queries import redaction_on
from app.modules.search.models import Chunk
from app.modules.search.retrieval import search, search_issues
from tests.search.conftest import BEFORE_AGENCIES

DAY = date(2026, 12, 20)
QUESTION = (
    "Работника уволили за прогул, письменное объяснение у него не попросили. Законно ли увольнение?"
)
ISSUE = "обязанность работодателя получить письменное объяснение работника перед увольнением"


@pytest.fixture
async def discipline(db, synced, indexed):
    # В урезанном ТК тестов нет ст. 193. Добавляем только в последнюю редакцию,
    # без вектора, чтобы её нельзя было получить из первых векторных совпадений.
    red = await redaction_on(db, synced.id, DAY)
    article = ArticleVersion(
        act_id=synced.id,
        key="193",
        heading="Статья 193. Порядок применения дисциплинарных взысканий",
        title="Порядок применения дисциплинарных взысканий",
        text="Работодатель должен затребовать от работника письменное объяснение.",
        path=[],
        fragments=[],
        notes=[],
        is_repealed=False,
        content_hash="test-193",
    )
    db.add(article)
    await db.flush()
    db.add(RedactionArticle(redaction_id=red.id, key="193", version_id=article.id, position=5))
    db.add(
        Chunk(
            version_id=article.id,
            ord=0,
            text=article.text,
            context=article.heading,
            refs=[[["часть", "1"]]],
        )
    )
    await db.flush()


async def test_explanation_in_whole_and_issue_results(db, discipline, gateway):
    result, [links] = await search_issues(db, gateway, QUESTION, [ISSUE], DAY)
    [n] = [i for i, h in enumerate(result.hits, 1) if h.key == "193"]
    assert n <= 4 and n in links
    assert result.hits[n - 1].refs == [[["часть", "1"]]]
    assert any(h.key == "81" for h in result.hits)


async def test_topic_after_word_limit_respects_date_and_expansion(db, discipline):
    query = " ".join(f"слово{i}" for i in range(24)) + ". Уволили без объяснительной."
    [hit] = (await search(db, None, query, DAY, k=1)).hits
    assert hit.key == "193" and not hit.explicit
    assert not (await search(db, None, query, DAY, expand=False)).hits
    assert not (await search(db, None, query, BEFORE_AGENCIES)).hits


async def test_topic_never_displaces_explicit_reference(db, discipline):
    [hit] = (await search(db, None, f"Ст. 58. {QUESTION}", DAY, k=1)).hits
    assert hit.key == "58" and hit.explicit


async def test_explanation_without_discipline_does_not_force_topic(db, discipline):
    prefix = " ".join(f"слово{i}" for i in range(24))
    query = f"{prefix}. Письменное объяснение причин ущерба во время прогулки."
    assert not (await search(db, None, query, DAY)).hits
