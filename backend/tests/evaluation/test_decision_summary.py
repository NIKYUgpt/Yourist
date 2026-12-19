import pytest

from app.evaluation.decision_summary import articles_are_found, build_summary, decision_is_correct


def case(case_id="N01", decision="entailed", articles=None):
    issue = {
        "id": "issue",
        "decision": decision,
        "evidence_alternatives": articles or [[{"article": "125"}]],
    }
    return {"case_id": case_id, "label": {"issues": [issue]}}


def test_decision_is_correct_compares_issue_map():
    gold = case()
    assert decision_is_correct(
        {"answer": {"issues": [{"id": "issue", "decision": "entailed"}]}}, gold
    )
    assert not decision_is_correct(
        {"answer": {"issues": [{"id": "issue", "decision": "contradicted"}]}}, gold
    )


def test_articles_found_requires_one_complete_alternative_group():
    gold = case(articles=[[{"article": "125"}, {"article": "126"}], [{"article": "127"}]])
    assert articles_are_found(
        {"answer": {"citations": [{"article": "125"}, {"article": "126"}]}}, gold
    )
    assert articles_are_found({"answer": {"citations": [{"article": "127"}]}}, gold)
    assert not articles_are_found({"answer": {"citations": [{"article": "125"}]}}, gold)


def test_summary_counts_failures_timings_and_baseline():
    report = {
        "variants": ["B0"],
        "rows": [
            {
                "case": "N01",
                "variant": "B0",
                "status": "ok",
                "elapsed_ms": 1000,
                "answer": {
                    "issues": [{"id": "issue", "decision": "entailed"}],
                    "citations": [{"article": "125"}],
                },
            },
            {"case": "N02", "variant": "B0", "status": "error", "elapsed_ms": 9000, "answer": {}},
        ],
        "synthetic_reference": {"cases": [case(), case("N02", "contradicted")]},
    }
    summary = build_summary(report)
    item = summary["variants"]["B0"]
    assert item["correct"] == 1
    assert item["article_found"] == 1
    assert item["article_denominator"] == 1
    assert item["mean_seconds"] == pytest.approx(1.0)
    assert item["median_seconds"] == pytest.approx(1.0)
    assert item["failures"] == [{"case": "N02", "variant": "B0", "status": "error"}]
