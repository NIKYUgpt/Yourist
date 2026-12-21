"""Стенд сравнения моделей: бюджет, порядок полей, подсчёт."""

import json

import pytest

from app.evaluation import model_comparison as mc
from app.evaluation.answer_dataset import Dataset

DATASET = "evaluation/answers_v2.json"


def case(index=3):
    with open(DATASET, "rb") as stream:
        return Dataset.model_validate_json(stream.read()).cases[index]


def test_reasoning_goes_before_decision_in_schema():
    fields = list(mc.schema_for("new", case())["$defs"]["ReasonedIssue"]["properties"])
    assert fields.index("explanation") < fields.index("decision")
    assert fields.index("missing") < fields.index("decision")


def test_generator_does_not_see_source_or_reference():
    text = json.dumps(mc.messages_for("new", case(), [{"act": "a", "key": "1"}]))
    for secret in ("candidate_articles", "machine_draft", "adaptation"):
        assert secret not in text


def test_ledger_stops_before_the_limit_and_survives_restart(tmp_path):
    path = tmp_path / "ledger.json"
    message = [{"role": "user", "content": "я" * 2000}]
    ledger = mc.Ledger(path, 5)
    reserved = ledger.reserve("yandexgpt-5.1", message, 1000)
    assert reserved == pytest.approx(1.6)
    ledger.settle(reserved, 0.5)
    assert mc.Ledger(path, 5).spent == 0.5
    # Неизвестный расход считается по худшему случаю.
    ledger.settle(ledger.reserve("yandexgpt-5.1", message, 1000), None)
    assert ledger.spent == pytest.approx(2.1)
    with pytest.raises(mc.BudgetExceeded):
        mc.Ledger(path, 3).reserve("yandexgpt-5.1", message, 1000)


def test_model_without_price_is_refused(tmp_path):
    with pytest.raises(mc.BudgetExceeded):
        mc.Ledger(tmp_path / "l.json", 100).reserve("новая-модель", [], 10)


async def test_foreign_provider_is_refused(tmp_path):
    class Registry:
        def get(self, name):
            return None

    ledger = mc.Ledger(tmp_path / "l.json", 100)
    with pytest.raises(ValueError):
        await mc.call(Registry(), ledger, "openai:gpt", [], {}, 1, {"calls": []})


def test_summary_counts_failed_rows_as_wrong():
    reference = {
        "A": [
            {"id": "x", "decision": "contradicted", "evidence_alternatives": [[{"article": "99"}]]},
            {"id": "y", "decision": "entailed", "evidence_alternatives": []},
        ]
    }
    answer = {
        "issues": [{"id": "x", "decision": "contradicted"}, {"id": "y", "decision": "conditional"}],
        "citations": [{"article": "99"}],
    }
    base = {"case": "A", "variant": "m|new", "elapsed_ms": 1000, "calls": [{"cost_rub": 0.5}]}
    rows = [
        {**base, "repeat": 0, "status": "ok", "answer": answer},
        {**base, "repeat": 1, "status": "failed"},
    ]
    item = mc.summarize(rows, reference)["m|new"]
    assert item["correct_per_repeat"] == [1, 0]
    assert item["refuted"] == [1, 2] and item["articles"] == [1, 2]
    assert item["failures"] == 1 and item["cost_rub"] == 1.0


def test_russian_verdict_is_mapped_to_the_reference_label():
    item = case(1)
    issue = {
        "id": item.issues[0].id,
        "rule": "r",
        "result": "r",
        "claim": "c",
        "missing": "нет",
        "explanation": "e",
        "decision": "Утверждение неверно",
        "conditions": [],
    }
    body = {"issues": [issue], "citations": [], "answerability": "answerable", "answer": "a"}
    assert mc.parse("new", json.dumps(body), item)["issues"][0]["decision"] == "contradicted"
    issue["decision"] = "наверное"
    with pytest.raises(KeyError):
        mc.parse("new", json.dumps(body), item)


@pytest.mark.parametrize(("retries", "status"), [(0, "failed"), (1, "ok")])
async def test_broken_answer_is_retried_once(tmp_path, retries, status):
    from app.modules.ai.providers.base import ChatResult

    item = case(1)
    issue = {"id": item.issues[0].id, "decision": "утверждение верно", "conditions": []}
    issue.update(dict.fromkeys(("rule", "result", "claim", "missing", "explanation"), "т"))
    good = {"issues": [issue], "citations": [], "answerability": "answerable", "answer": "о"}
    replies = ["{", json.dumps(good)]

    class Fake:
        def get(self, name):
            return self

        async def chat(self, model, messages, **kwargs):
            return ChatResult(replies.pop(0), "ollama", model, 1, finish_reason="stop")

    ledger = mc.Ledger(tmp_path / "l.json", 1)
    row = await mc.solve(Fake(), ledger, "ollama:m", "new", item, [], 1, 0, retries)
    assert row["status"] == status
    assert len(row["calls"]) == retries + 1
