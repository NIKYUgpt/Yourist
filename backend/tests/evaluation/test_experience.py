import hashlib
import json
from datetime import date
from pathlib import Path

from app.evaluation import experience as ex
from app.modules.corpus.snapshot import Article, Snapshot

ACT = "pravo_actual:1"
V = ex.Versions(model="m1", prompt="p1", corpus="c1")
FACTS = {"основание": "сокращение штата", "статус": "в отпуске"}


def sha(text: str) -> str:
    return hashlib.sha256(text.encode()).hexdigest()


def snapshot(on: date, texts: dict[str, str], repealed: tuple[str, ...] = ()) -> Snapshot:
    arts = [
        Article(
            act=ACT,
            act_title="t",
            key=k,
            heading="h",
            path=[],
            text=t,
            fragments=[],
            redaction="r1",
            valid_from=date(2020, 1, 1),
            content_sha256=sha(t),
            parser_content_hash="x",
            is_repealed=k in repealed,
            source_url="",
        )
        for k, t in texts.items()
    ]
    return Snapshot(legal_as_of=on, articles=arts)


def record(**kw) -> dict:
    base = {
        "question": "Можно ли уволить работника по сокращению штата, пока он в отпуске?",
        "facts": FACTS,
        "legal_as_of": "2026-01-01",
        "conclusion": "Нельзя.",
        "norms": [{"act": ACT, "article": "81", "redaction": "r1", "content_sha256": sha("old")}],
        "versions": V.model_dump(),
        "check_kind": "human_expert",
        "split": "dev",
    }
    base.update(kw)
    return base


def store_with(**kw) -> ex.Store:
    s = ex.Store()
    assert s.add(record(**kw)) is None
    return s


SNAP = snapshot(date(2026, 6, 1), {"81": "old"})
Q = "Можно ли уволить работника по сокращению штата, пока он в отпуске?"


def test_rejects_test_split_and_missing_provenance():
    assert ex.Store().add(record(split="test")) == ex.R_TEST
    no_prov = record()
    del no_prov["check_kind"]
    assert ex.Store().add(no_prov) == ex.R_NO_PROVENANCE
    assert ex.Store().add(record(check_kind="model_draft")) == ex.R_NO_PROVENANCE


def test_rejects_personal_data_without_editing():
    for bad in [
        "звоните +7 912 345-67-89",
        "пишите a.b@example.com",
        "Иванов Иван Иванович уволен",
    ]:
        s = ex.Store()
        assert s.add(record(conclusion=bad)) == ex.R_PD
        assert s.records == []
    assert ex.Store().add(record(facts={"к": "Иванов Иван"})) is None  # два слова — не ФИО


def test_exact_hit_ignores_case_and_punctuation():
    out = ex.decide(store_with(), Q.upper().replace("?", " !"), FACTS, V, SNAP)
    assert (out.reuse, out.reason) == (True, ex.R_EXACT)


def test_similar_wording_needs_same_facts():
    s = store_with()
    para = "Может ли работодатель уволить работника при сокращении штата, если он в отпуске?"
    ok = ex.decide(s, para, FACTS, V, SNAP, ex.Policy(allow_similar=True, threshold=0.4))
    assert (ok.reuse, ok.reason) == (True, ex.R_SIMILAR)
    other = {**FACTS, "статус": "на больничном"}
    bad = ex.decide(s, para, other, V, SNAP, ex.Policy(allow_similar=True, threshold=0.4))
    assert (bad.reuse, bad.reason) == (False, ex.R_FACTS)


def test_same_question_other_fact_is_not_reused():
    out = ex.decide(store_with(), Q, {**FACTS, "статус": "на больничном"}, V, SNAP)
    assert (out.reuse, out.reason) == (False, ex.R_FACTS)


def test_unrelated_question_refused_and_empty_store():
    assert ex.decide(store_with(), "Какой размер МРОТ?", FACTS, V, SNAP).reason == ex.R_NOT_SIMILAR
    assert ex.decide(ex.Store(), Q, FACTS, V, SNAP).reason == ex.R_EMPTY


def test_norm_invalidation():
    s = store_with()
    assert ex.decide(s, Q, FACTS, V, SNAP).reuse
    assert (
        ex.decide(s, Q, FACTS, V, snapshot(date(2026, 6, 1), {"82": "x"})).reason
        == ex.R_NORM_MISSING
    )
    assert (
        ex.decide(s, Q, FACTS, V, snapshot(date(2026, 6, 1), {"81": "new"})).reason
        == ex.R_NORM_CHANGED
    )
    rep = snapshot(date(2026, 6, 1), {"81": "old"}, repealed=("81",))
    assert ex.decide(s, Q, FACTS, V, rep).reason == ex.R_NORM_REPEALED


def test_version_invalidation_is_configurable():
    s = store_with()
    for field, reason in [("model", ex.R_MODEL), ("prompt", ex.R_PROMPT), ("corpus", ex.R_CORPUS)]:
        v = V.model_copy(update={field: "other"})
        assert ex.decide(s, Q, FACTS, v, SNAP).reason == reason
    v = V.model_copy(update={"model": "other"})
    assert ex.decide(s, Q, FACTS, v, SNAP, ex.Policy(check_model=False)).reuse


def test_query_with_personal_data_refused():
    assert ex.decide(store_with(), Q + " Звоните 8 900 111 22 33", FACTS, V, SNAP).reason == ex.R_PD


def test_every_decision_has_reason_and_pairs_file_is_consistent():
    root = Path(__file__).resolve().parents[2]
    pairs = json.loads((root / "evaluation/experience_v1.json").read_text(encoding="utf-8"))[
        "pairs"
    ]
    assert len(pairs) >= 16
    assert all(p["expected"]["reason"] for p in pairs)
    snaps = root / "evaluation/results/2026-11-15-models-yandex"
    files = sorted(snaps.glob("corpus-*.json"))
    if not files:
        return
    report = ex.evaluate(pairs, ex.load_snapshots(files), ex.Policy(allow_similar=True))
    assert report["false_reuse"] == 0
    assert all(r["reason"] for r in report["rows"])


def test_negation_is_not_reused_by_default():
    """Частица «не» меняет ответ, но не меняет близость: похожие по умолчанию запрещены."""
    s = ex.Store()
    yes = "Действует ли трудовой договор, если он подписан работником?"
    no = "Действует ли трудовой договор, если он не подписан работником?"
    assert ex.similarity(yes, no) == 1.0
    assert s.add(record(question=yes)) is None
    assert ex.decide(s, yes, FACTS, V, SNAP).reuse
    assert not ex.decide(s, no, FACTS, V, SNAP).reuse
    assert ex.decide(s, no, FACTS, V, SNAP, ex.Policy(allow_similar=True)).reuse  # известный дефект
