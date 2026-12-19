"""Исследовательский прототип повторного использования проверенных решений.

Не подключён к продукту и API. Чистые функции: без моделей, сети и БД.
Сходство формулировок не равно тождеству ситуации: похожий вопрос допускается
только при совпадении нормализованных фактов. Это прототип проверки идеи, а не
подтверждение пользы на реальных вопросах.
"""

import argparse
import json
import re
from collections import Counter
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.modules.corpus.snapshot import Snapshot, fingerprint

Split = Literal["train", "dev", "test"]
# Только проверки, которые не сводятся к черновику модели.
CheckKind = Literal["human_expert", "independent_review", "source_citation_check"]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class NormRef(Strict):
    act: str = Field(min_length=1)
    article: str = Field(pattern=r"^\d+(?:[.-]\d+)*$")
    redaction: str = Field(min_length=1)
    content_sha256: str = Field(pattern=r"^[a-f0-9]{64}$")


class Versions(Strict):
    model: str = Field(min_length=1)
    prompt: str = Field(min_length=1)
    corpus: str = Field(min_length=1)


class Record(Strict):
    question: str = Field(min_length=1)
    facts: dict[str, str]
    legal_as_of: date
    conclusion: str = Field(min_length=1)
    norms: list[NormRef] = Field(min_length=1)
    versions: Versions
    check_kind: CheckKind
    split: Split


# Причины отказа при приёме записи и решения о повторе (ключи для подсчёта).
R_EXACT = "exact_hit"
R_SIMILAR = "similar_same_facts"
R_FACTS = "facts_differ"
R_NOT_SIMILAR = "question_not_similar"
R_NORM_MISSING = "norm_missing"
R_NORM_REPEALED = "norm_repealed"
R_NORM_CHANGED = "norm_changed"
R_MODEL = "model_version_changed"
R_PROMPT = "prompt_version_changed"
R_CORPUS = "corpus_version_changed"
R_PD = "personal_data_like"
R_TEST = "split_test"
R_NO_PROVENANCE = "no_check_provenance"
R_SCHEMA = "invalid_record"
R_EMPTY = "no_candidates"

REUSE_REASONS = frozenset({R_EXACT, R_SIMILAR})

_PHONE = re.compile(r"(?<!\d)(?:\+7|8)[\s\-()]*\d{3}[\s\-()]*\d{3}[\s\-]*\d{2}[\s\-]*\d{2}(?!\d)")
_EMAIL = re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+")
_FIO = re.compile(r"\b[А-ЯЁ][а-яё]+(?:-[А-ЯЁ][а-яё]+)?\s+[А-ЯЁ][а-яё]+\s+[А-ЯЁ][а-яё]+\b")
_WORD = re.compile(r"[a-zа-я0-9]+")
_STOP = frozenset(
    {
        "а",
        "бы",
        "в",
        "для",
        "до",
        "его",
        "ей",
        "ему",
        "если",
        "же",
        "за",
        "и",
        "из",
        "или",
        "их",
        "к",
        "как",
        "ли",
        "мне",
        "можно",
        "на",
        "нам",
        "не",
        "ни",
        "но",
        "о",
        "об",
        "от",
        "по",
        "при",
        "с",
        "то",
        "у",
        "что",
        "это",
    }
)


def looks_like_personal_data(text: str) -> bool:
    return bool(_PHONE.search(text) or _EMAIL.search(text) or _FIO.search(text))


def _tokens(text: str) -> list[str]:
    return _WORD.findall(text.lower().replace("ё", "е"))


def normalize_text(text: str) -> str:
    return " ".join(_tokens(text))


def normalize_facts(facts: dict[str, str]) -> dict[str, str]:
    return {normalize_text(k): normalize_text(v) for k, v in facts.items()}


def exact_key(question: str, facts: dict[str, str]) -> str:
    return fingerprint({"q": normalize_text(question), "f": normalize_facts(facts)})


def _stems(text: str) -> set[str]:
    return {t[:5] for t in _tokens(text) if t not in _STOP and len(t) > 2}


def similarity(a: str, b: str) -> float:
    """Лексическая близость (Жаккар по основам слов). Не смысловая."""
    sa, sb = _stems(a), _stems(b)
    if not sa or not sb:
        return 0.0
    return len(sa & sb) / len(sa | sb)


@dataclass(frozen=True)
class Outcome:
    reuse: bool
    reason: str
    score: float | None = None


def _texts(r: Record) -> Iterable[str]:
    yield r.question
    yield r.conclusion
    for k, v in r.facts.items():
        yield k
        yield v


def check_record(r: Record) -> str | None:
    """Причина отказа принять запись или None. Запись не правится."""
    if r.split == "test":
        return R_TEST
    if any(looks_like_personal_data(t) for t in _texts(r)):
        return R_PD
    return None


def parse_record(data: dict) -> tuple[Record | None, str | None]:
    """Происхождение проверки обязательно: отсутствие или неизвестное значение — отказ."""
    if not data.get("check_kind"):
        return None, R_NO_PROVENANCE
    try:
        r = Record.model_validate(data)
    except ValueError:
        if data.get("check_kind") not in {
            "human_expert",
            "independent_review",
            "source_citation_check",
        }:
            return None, R_NO_PROVENANCE
        return None, R_SCHEMA
    return r, check_record(r)


@dataclass(frozen=True)
class Policy:
    # Похожие вопросы по умолчанию не используем: на независимых парах
    # поиск спутал 12 из 12 вопросов с разным ответом (experience_adversarial_v1.json).
    allow_similar: bool = False
    threshold: float = 0.5
    check_model: bool = True
    check_prompt: bool = True
    check_corpus: bool = True


class Store:
    def __init__(self) -> None:
        self.records: list[Record] = []

    def add(self, data: dict) -> str | None:
        """None — принято, иначе причина отказа."""
        record, reason = parse_record(data)
        if reason is None and record is not None:
            self.records.append(record)
        return reason


def _norm_problem(norms: list[NormRef], snapshot: Snapshot) -> str | None:
    index = {(a.act, a.key): a for a in snapshot.articles}
    for n in norms:
        a = index.get((n.act, n.article))
        if a is None:
            return R_NORM_MISSING
        if a.is_repealed:
            return R_NORM_REPEALED
        if a.content_sha256 != n.content_sha256:
            return R_NORM_CHANGED
    return None


def _version_problem(r: Record, v: Versions, p: Policy) -> str | None:
    if p.check_model and r.versions.model != v.model:
        return R_MODEL
    if p.check_prompt and r.versions.prompt != v.prompt:
        return R_PROMPT
    if p.check_corpus and r.versions.corpus != v.corpus:
        return R_CORPUS
    return None


def decide(
    store: Store,
    question: str,
    facts: dict[str, str],
    versions: Versions,
    snapshot: Snapshot,
    policy: Policy = Policy(),
) -> Outcome:
    """Решение о повторе для нового вопроса на дату снимка. Всегда с причиной."""
    if any(looks_like_personal_data(t) for t in [question, *facts, *facts.values()]):
        return Outcome(False, R_PD)
    key = exact_key(question, facts)
    nf = normalize_facts(facts)
    best: tuple[float, Record] | None = None
    exact = False
    facts_mismatch = False
    for r in store.records:
        if exact_key(r.question, r.facts) == key:
            best, exact = (1.0, r), True
            break
        score = similarity(question, r.question)
        same_question = normalize_text(question) == normalize_text(r.question)
        if not same_question and (not policy.allow_similar or score < policy.threshold):
            continue
        if normalize_facts(r.facts) != nf:
            facts_mismatch = True
            continue
        if best is None or score > best[0]:
            best = (score, r)
    if best is None:
        if facts_mismatch:
            return Outcome(False, R_FACTS)
        return Outcome(False, R_NOT_SIMILAR if store.records else R_EMPTY)
    score, rec = best
    problem = _version_problem(rec, versions, policy) or _norm_problem(rec.norms, snapshot)
    if problem:
        return Outcome(False, problem, score)
    return Outcome(True, R_EXACT if exact else R_SIMILAR, score)


# ---------- прогон пар и метрики ----------


def evaluate(pairs: list[dict], snapshots: dict[date, Snapshot], policy: Policy) -> dict:
    rows = []
    for p in pairs:
        store = Store()
        rejected = store.add(p["record"])
        if rejected:
            got = Outcome(False, rejected)
        else:
            q = p["query"]
            snap = snapshots[date.fromisoformat(q["legal_as_of"])]
            got = decide(store, q["question"], q["facts"], Versions(**q["versions"]), snap, policy)
        exp = p["expected"]
        rows.append(
            {
                "id": p["id"],
                "expected_reuse": exp["reuse"],
                "expected_reason": exp["reason"],
                "reuse": got.reuse,
                "reason": got.reason,
                "score": None if got.score is None else round(got.score, 3),
                "decision_correct": got.reuse == exp["reuse"],
                "reason_correct": got.reason == exp["reason"],
            }
        )
    n = len(rows)
    should = [r for r in rows if r["expected_reuse"]]
    shouldnt = [r for r in rows if not r["expected_reuse"]]
    false_reuse = [r["id"] for r in shouldnt if r["reuse"]]
    missed = [r["id"] for r in should if not r["reuse"]]
    by_reason: dict[str, Counter] = {}
    for r in rows:
        c = by_reason.setdefault(r["reason"], Counter())
        c["total"] += 1
        c["correct_decision"] += r["decision_correct"]
    return {
        "pairs": n,
        "allow_similar": policy.allow_similar,
        "threshold": policy.threshold,
        "correct_decisions": sum(r["decision_correct"] for r in rows),
        "correct_decision_rate": round(sum(r["decision_correct"] for r in rows) / n, 4),
        "correct_reasons": sum(r["reason_correct"] for r in rows),
        "expected_reuse": len(should),
        "expected_refusal": len(shouldnt),
        "false_reuse": len(false_reuse),
        "false_reuse_rate": round(len(false_reuse) / len(shouldnt), 4) if shouldnt else None,
        "false_reuse_ids": false_reuse,
        "missed_reuse": len(missed),
        "missed_reuse_rate": round(len(missed) / len(should), 4) if should else None,
        "missed_reuse_ids": missed,
        "by_reason": {k: dict(v) for k, v in sorted(by_reason.items())},
        "rows": rows,
    }


def load_snapshots(paths: Iterable[Path]) -> dict[date, Snapshot]:
    result = {}
    for p in paths:
        s = Snapshot.model_validate_json(p.read_text(encoding="utf-8"))
        s.verify()
        result[s.legal_as_of] = s
    return result


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--pairs", type=Path, required=True)
    ap.add_argument("--snapshots", type=Path, nargs="+", required=True, help="файлы или каталоги")
    ap.add_argument("--out", type=Path, required=True, help="каталог результата")
    ap.add_argument("--threshold", type=float, default=0.5)
    ap.add_argument("--allow-similar", action="store_true", help="опыт: похожие вопросы")
    a = ap.parse_args(argv)
    files: list[Path] = []
    for s in a.snapshots:
        files.extend(sorted(s.glob("corpus-*.json")) if s.is_dir() else [s])
    pairs = json.loads(a.pairs.read_text(encoding="utf-8"))["pairs"]
    policy = Policy(allow_similar=a.allow_similar, threshold=a.threshold)
    report = evaluate(pairs, load_snapshots(files), policy)
    a.out.mkdir(parents=True, exist_ok=True)
    (a.out / "results.json").write_text(
        json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    summary = {k: v for k, v in report.items() if k != "rows"}
    print(json.dumps(summary, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
