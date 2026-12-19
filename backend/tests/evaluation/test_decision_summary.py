import json
from pathlib import Path

import pytest

from app.evaluation.decision_summary import articles_found, build_summary, markdown

RESULTS = Path(__file__).parents[2] / "evaluation" / "results"


def issue(id_="a", decision="entailed", groups=(("125",),)):
    alternatives = [[{"article": article} for article in group] for group in groups]
    return {"id": id_, "decision": decision, "evidence_alternatives": alternatives}


def row(decisions, articles=(), status="ok", elapsed=1000, case="N01"):
    answer = {
        "issues": [{"id": key, "decision": value} for key, value in decisions.items()],
        "citations": [{"article": article} for article in articles],
    }
    return {
        "case": case,
        "variant": "B0",
        "status": status,
        "elapsed_ms": elapsed,
        "answer": answer if status == "ok" else None,
    }


def report(rows, issues):
    cases = [{"case_id": "N01", "label": {"issues": issues}}]
    return {"variants": ["B0"], "rows": rows, "synthetic_reference": {"cases": cases}}


def test_articles_need_one_complete_group():
    gold = issue(groups=(("125", "126"), ("127",)))

    def found(*articles):
        return articles_found({"citations": [{"article": a} for a in articles]}, gold)

    assert found("125", "126") and found("127")
    assert not found("125")
    assert articles_found({"citations": []}, issue(groups=())) is None


def test_each_issue_of_a_case_is_counted():
    issues = [issue("a"), issue("b", "contradicted", (("81",),)), issue("c", "entailed", ())]
    rows = [row({"a": "entailed", "b": "conditional"}, ["125"])]
    summary = build_summary(report(rows, issues))
    item = summary["variants"]["B0"]
    assert (item["correct"], item["total"]) == (1, 3)
    assert (item["article_found"], item["article_total"]) == (1, 2)
    assert item["errors"] == {("contradicted", "conditional"): 1, ("entailed", "нет ответа"): 1}
    assert (summary["baseline_answer"], summary["baseline_correct"]) == ("entailed", 2)


def test_failed_answers_stay_in_denominator():
    rows = [row({"a": "entailed"}, ["125"]), row({}, status="error", elapsed=9000)]
    summary = build_summary(report(rows, [issue()]))
    item = summary["variants"]["B0"]
    assert (item["correct"], item["total"]) == (1, 2)
    assert (item["article_found"], item["article_total"]) == (1, 2)
    assert item["mean_seconds"] == item["median_seconds"] == pytest.approx(1.0)
    assert item["failures"] == [{"case": "N01", "variant": "B0", "status": "error"}]
    assert "- B0 / N01: `error`" in markdown(summary)


def test_unknown_case_is_an_error():
    with pytest.raises(ValueError, match="N99"):
        build_summary(report([row({}, case="N99")], [issue()]))


def load(name):
    return build_summary(json.loads((RESULTS / name / "results.json").read_text("utf-8")))


def test_saved_run_v2_matches_report():
    summary = load("2026-12-04-claude-reference-v2")
    table = {
        name: (
            f"{v['correct']}/{v['total']}",
            f"{v['article_found']}/{v['article_total']}",
            round(v["mean_seconds"], 1),
            round(v["median_seconds"], 1),
        )
        for name, v in summary["variants"].items()
    }
    assert table == {
        "B0": ("5/17", "9/16", 4.9, 4.3),
        "B1": ("5/17", "12/16", 5.6, 5.2),
        "B2": ("5/17", "13/16", 8.9, 9.1),
        "B3": ("4/17", "13/16", 46.5, 45.1),
    }
    assert summary["baseline_answer"] == "entailed"
    assert (summary["baseline_correct"], summary["baseline_total"]) == (6, 17)


def test_saved_run_v1_has_no_correct_decisions():
    variants = load("2026-12-04-claude-reference")["variants"]
    assert len(variants) == 6
    assert all((v["correct"], v["total"]) == (0, 6) for v in variants.values())
