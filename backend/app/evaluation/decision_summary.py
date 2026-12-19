"""Сводка повторяемого сравнения ответов моделей по синтетическому эталону."""

import argparse
import json
import statistics
from collections import Counter
from pathlib import Path
from typing import Any

MISSING = "нет ответа"


def issue_decisions(answer: dict[str, Any] | None) -> dict[str, str]:
    return {str(i["id"]): str(i["decision"]) for i in (answer or {}).get("issues", [])}


def articles_found(answer: dict[str, Any] | None, issue: dict[str, Any]) -> bool | None:
    """Названы ли все статьи хотя бы одной группы эталона. None — статей в эталоне нет.

    Статьи модель указывает на весь ответ, а не на отдельный вопрос.
    """
    groups = [{str(a["article"]) for a in g} for g in issue.get("evidence_alternatives") or [] if g]
    if not groups:
        return None
    named = {str(c.get("article")) for c in (answer or {}).get("citations", [])}
    return any(group <= named for group in groups)


def summarize_variant(
    rows: list[dict[str, Any]], reference: dict[str, list[dict[str, Any]]]
) -> dict[str, Any]:
    """Считает по вопросам (issue), а не по случаям: в одном случае их бывает несколько.

    Вопросы из сбойных ответов остаются в знаменателе.
    """
    elapsed = [
        row["elapsed_ms"] / 1000
        for row in rows
        if row["status"] == "ok" and row.get("elapsed_ms") is not None
    ]
    total = correct = article_total = article_found = 0
    failures: list[dict[str, Any]] = []
    errors: Counter[tuple[str, str]] = Counter()

    for row in rows:
        case_id = str(row["case"])
        if case_id not in reference:
            raise ValueError(f"случая {case_id} нет в эталоне")
        ok = row["status"] == "ok"
        answer = row.get("answer") if ok else None
        if not ok:
            failures.append({key: row.get(key) for key in ("case", "variant", "status")})
        decisions = issue_decisions(answer)
        for issue in reference[case_id]:
            total += 1
            gold, model = str(issue["decision"]), decisions.get(str(issue["id"]), MISSING)
            if model == gold:
                correct += 1
            elif ok:
                errors[gold, model] += 1
            found = articles_found(answer, issue)
            if found is not None:
                article_total += 1
                article_found += found

    return {
        "total": total,
        "correct": correct,
        "article_found": article_found,
        "article_total": article_total,
        "mean_seconds": statistics.mean(elapsed) if elapsed else None,
        "median_seconds": statistics.median(elapsed) if elapsed else None,
        "failures": failures,
        "errors": errors,
    }


def build_summary(report: dict[str, Any]) -> dict[str, Any]:
    reference = {
        str(case["case_id"]): case["label"]["issues"]
        for case in report["synthetic_reference"]["cases"]
    }
    rows = report["rows"]
    variants = report.get("variants") or sorted({str(row["variant"]) for row in rows})
    gold = Counter(str(issue["decision"]) for issues in reference.values() for issue in issues)
    baseline_answer, baseline_correct = gold.most_common(1)[0]
    return {
        "variants": {
            str(variant): summarize_variant([r for r in rows if r["variant"] == variant], reference)
            for variant in variants
        },
        "baseline_answer": baseline_answer,
        "baseline_correct": baseline_correct,
        "baseline_total": gold.total(),
    }


def format_seconds(value: float | None) -> str:
    return "—" if value is None else f"{value:.1f}".replace(".", ",")


def markdown(summary: dict[str, Any]) -> str:
    variants = summary["variants"]
    lines = [
        "# Сводка сравнения решений",
        "",
        "Единица счёта — вопрос случая. Эталон синтетический, юрист его не проверял.",
        "",
        "| Вариант | Верный вид ответа | Нужные статьи | Среднее, с | Медиана, с |",
        "|---|---:|---:|---:|---:|",
    ]
    for variant, item in variants.items():
        lines.append(
            f"| {variant} | {item['correct']} из {item['total']} | "
            f"{item['article_found']} из {item['article_total']} | "
            f"{format_seconds(item['mean_seconds'])} | {format_seconds(item['median_seconds'])} |"
        )
    lines += [
        "",
        f"Если всегда отвечать `{summary['baseline_answer']}`: "
        f"{summary['baseline_correct']} из {summary['baseline_total']}.",
        "",
        "## Сбои",
        "",
    ]
    failures = [failure for item in variants.values() for failure in item["failures"]]
    lines += [f"- {f['variant']} / {f['case']}: `{f['status']}`" for f in failures] or [
        "Сбоев нет."
    ]
    lines += [
        "",
        "## Ошибки по видам ответа",
        "",
        "| Эталон | Ответ модели | " + " | ".join(variants) + " |",
        "|---|---|" + "---:|" * len(variants),
    ]
    for gold, model in sorted({pair for item in variants.values() for pair in item["errors"]}):
        counts = " | ".join(str(item["errors"][gold, model]) for item in variants.values())
        lines.append(f"| {gold} | {model} | {counts} |")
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

    try:
        text = markdown(build_summary(report))
    except ValueError as exc:
        parser.error(str(exc))
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(text, "utf-8")
    print(text, end="")


if __name__ == "__main__":
    main()
