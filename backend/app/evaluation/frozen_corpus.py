"""Переносимый снимок норм. Хеш текста не означает юридическую проверку."""

from app.evaluation.answer_dataset import Case, Label
from app.modules.corpus.snapshot import Article, Snapshot, freeze  # noqa: F401


def oracle_sources(case: Case, snapshot: Snapshot, *, reference: Label | None = None) -> list[dict]:
    """Только принятые нормы, все OR-варианты. Полные статьи — привилегированная диагностика."""
    snapshot.verify()
    if snapshot.legal_as_of != case.legal_as_of:
        raise ValueError("oracle snapshot date differs from the case")
    label = reference if reference is not None else case.gold
    if label is None:
        raise ValueError("oracle requires adjudicated gold")
    available = {(a.act, a.key): a for a in snapshot.articles if not a.is_repealed}
    selected = {}
    for issue in label.issues:
        for group in issue.evidence_alternatives:
            for norm in group:
                article = available.get((norm.act, norm.article))
                if (
                    article is None
                    or article.redaction != norm.redaction
                    or article.content_sha256 != norm.content_sha256
                    or norm.quote not in article.text
                    or norm.source_url != article.source_url
                ):
                    raise ValueError("gold norm missing, stale or quote not in snapshot")
                # Точная структурная единица также должна существовать, если задана.
                units = [("часть", norm.part), ("пункт", norm.point), ("абзац", norm.paragraph)]
                required = [[kind, value] for kind, value in units if value is not None]
                if required and not any(
                    all(unit in frag.get("ref", []) for unit in required)
                    and norm.quote in frag["text"]
                    for frag in article.fragments
                ):
                    raise ValueError("gold quote does not match requested structural unit")
                selected[(article.act, article.key)] = article.model_dump(mode="json")
    return list(selected.values())
