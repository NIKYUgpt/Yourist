"""Сводка повторяемого сравнения ответов моделей по синтетическому эталону."""

import argparse
import json
import statistics
from collections import Counter
from pathlib import Path
from typing import Any


def issue_decisions(answer: dict[str, Any]) -> dict[str, str]:
    return {str(issue["id"]): str(issue["decision"]) for issue in answer.get("issues", [])}


def decision_is_correct(row: dict[str, Any], reference_case: dict[str, Any]) -> bool:
    model = issue_decisions(row.get("answer") or {})
    gold = issue_decisions(reference_case.get("label") or {})
    return model == gold


def articles_are_found(row: dict[str, Any], reference_case: dict[str, Any]) -> bool | None:
    issue_alternatives: list[list[set[str]]] = []
    for issue in reference_case.get("label", {}).get("issues", []):
        alternatives = issue.get("evidence_alternatives") or []
        if alternatives:
            issue_alternatives.append(
                [{str(article["article"]) for article in group} for group in alternatives]
            )
    if not issue_alternatives:
        return None
    named = {
        str(citation["article"])
        for citation in (row.get("answer") or {}).get("citations", [])
        if citation.get("article") is not None
    }
    return all(
        any(required <= named for required in alternatives) for alternatives in issue_alternatives
    )


def summarize_variant(
    rows: list[dict[str, Any]], reference_cases: dict[str, dict[str, Any]]
) -> dict[str, Any]:
    ok_rows = [row for row in rows if row.get("status") == "ok"]
    elapsed = [
        float(row["elapsed_ms"] / 1000) for row in ok_rows if row.get("elapsed_ms") is not None
    ]

    correct = 0
    article_found = 0
    article_denominator = 0
    failures: list[dict[str, Any]] = []
    errors: Counter[tuple[str, str, str]] = Counter()

    for row in rows:
        if row.get("status") != "ok":
            failures.append(
                {
                    "case": row.get("case"),
                    "variant": row.get("variant"),
                    "status": row.get("status"),
                }
            )
            continue
        reference_case = reference_cases.get(str(row.get("case")))
        if reference_case is None:
            continue

        if decision_is_correct(row, reference_case):
            correct += 1

        articles = articles_are_found(row, reference_case)
        if articles is not None:
            article_denominator += 1
            if articles:
                article_found += 1

        model_issues = issue_decisions(row.get("answer") or {})
        gold_issues = issue_decisions(reference_case.get("label") or {})
        for issue_id in sorted(set(model_issues) | set(gold_issues)):
            gold = gold_issues.get(issue_id)
            model = model_issues.get(issue_id)
            if gold != model:
                errors[(str(gold or "нет эталона"), str(model or "нет ответа"), issue_id)] += 1

    return {
        "rows": len(rows),
        "correct": correct,
        "article_found": article_found,
        "article_denominator": article_denominator,
        "mean_seconds": statistics.mean(elapsed) if elapsed else None,
        "median_seconds": statistics.median(elapsed) if elapsed else None,
        "failures": failures,
        "errors": errors,
    }


def build_summary(report: dict[str, Any]) -> dict[str, Any]:
    reference_cases = {
        str(case["case_id"]): case
        for case in report.get("synthetic_reference", {}).get("cases", [])
    }
    variants = report.get("variants") or sorted(
        {str(row["variant"]) for row in report.get("rows", [])}
    )
    summaries = {}
    for variant in variants:
        rows = [row for row in report.get("rows", []) if str(row.get("variant")) == str(variant)]
        summaries[str(variant)] = summarize_variant(rows, reference_cases)

    gold_decisions = Counter()
    for case in reference_cases.values():
        for issue in case.get("label", {}).get("issues", []):
            gold_decisions[str(issue["decision"])] += 1

    baseline_answer = gold_decisions.most_common(1)[0][0] if gold_decisions else None
    baseline_correct = sum(
        1
        for case in reference_cases.values()
        if case.get("label", {}).get("issues")
        and all(str(issue["decision"]) == baseline_answer for issue in case["label"]["issues"])
    )

    return {
        "variants": summaries,
        "baseline_answer": baseline_answer,
        "baseline_correct": baseline_correct,
        "baseline_total": len(reference_cases),
        "gold_decisions": dict(gold_decisions),
    }


def format_seconds(value: float | None) -> str:
    return "—" if value is None else f"{value:.1f}".replace(".", ",")


def markdown(summary: dict[str, Any]) -> str:
    lines = [
        "# Сводка сравнения решений",
        "",
        "| Вариант | Верный вид ответа | Нужные статьи | Среднее, с | Медиана, с |",
        "|---|---:|---:|---:|---:|",
    ]
    failures: list[dict[str, Any]] = []
    all_errors: Counter[tuple[str, str, str]] = Counter()
    for variant, item in summary["variants"].items():
        lines.append(
            f"| {variant} | {item['correct']} из {item['rows']} | "
            f"{item['article_found']} из {item['article_denominator']} | "
            f"{format_seconds(item['mean_seconds'])} | {format_seconds(item['median_seconds'])} |"
        )
        failures.extend(item["failures"])
        all_errors.update(item["errors"])

    lines.extend(
        [
            "",
            f"Простой baseline: всегда отвечать `{summary['baseline_answer']}` — "
            f"{summary['baseline_correct']} из {summary['baseline_total']}.",
            "",
            "## Сбои",
            "",
        ]
    )
    if failures:
        for failure in failures:
            lines.append(f"- {failure['variant']} / {failure['case']}: `{failure['status']}`")
    else:
        lines.append("Сбоев нет.")

    lines.extend(
        [
            "",
            "## Ошибки по видам ответа",
            "",
            "| Эталон | Ответ модели | Случаев |",
            "|---|---|---:|",
        ]
    )
    if all_errors:
        for (gold, model, _issue), count in sorted(
            all_errors.items(), key=lambda value: (value[0][0], value[0][1], value[0][2])
        ):
            lines.append(f"| {gold} | {model} | {count} |")
    else:
        lines.append("| — | — | 0 |")
    return "\n".join(lines) + "\n"


def main() -> None:
    parser = argparse.ArgumentParser(description="Сводка сохранённого прогона сравнения моделей")
    parser.add_argument("run", type=Path, help="Каталог прогона с results.json")
    parser.add_argument("--out", type=Path, default=Path("summary.md"), help="Файл Markdown")
    args = parser.parse_args()

    results_path = args.run / "results.json"
    if not results_path.is_file():
        parser.error(f"файл не найден: {results_path}")
    report = json.loads(results_path.read_text("utf-8"))
    if not report.get("synthetic_reference", {}).get("cases"):
        parser.error("в results.json отсутствует synthetic_reference")

    text = markdown(build_summary(report))
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(text, "utf-8")
    print(text, end="")


if __name__ == "__main__":
    main()
