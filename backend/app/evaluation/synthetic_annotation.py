"""Пакет и импорт синтетической разметки. Отдельно от человеческих reviews/gold."""

import argparse
import json
from datetime import date
from pathlib import Path
from typing import Literal

from pydantic import Field

from app.evaluation.answer_benchmark import question_data
from app.evaluation.answer_dataset import Dataset, Label, Strict, fingerprint, write_json
from app.modules.corpus.snapshot import Snapshot

PROMPT = """Сделай синтетическую разметку четырёх учебных случаев Yourist.
Ты — Claude, машинный разметчик. Не заявляй человеческую квалификацию или
независимую юридическую валидацию. Не читай ответы моделей и результаты пилотов.
Прочитай packet.json, label-schema.json и только указанные corpus-файлы.
Сначала реши каждый подвопрос по фактам, затем подбери нормы из снимка на дату.
Наличие статьи не доказывает применимость. Не додумывай недостающие факты.
В поле label используй схему. Цитаты копируй точно из статьи, content_sha256,
redaction и source_url бери из снимка. Не придумывай источники вне корпуса.
Если основания нет, используй evidence_status=unavailable с объяснением.
Сохрани все идентификаторы, вопросы, факты, даты и хеши без изменений.
Заполни provider=anthropic, model точным ID реально использованной модели,
completed_on и все label. Запиши результат в submission.json рядом с пакетом.
Не изменяй исходный набор, код, снимки или рабочее окружение проекта.
Это development-оценка по синтетическому эталону, не человеческий gold."""


class SyntheticLabel(Strict):
    case_id: str
    snapshot_sha256: str = Field(pattern=r"^[a-f0-9]{64}$")
    label: Label


class SyntheticGrader(Strict):
    provider: Literal["anthropic"]
    model: str = Field(min_length=1, max_length=200)
    prompt_sha256: str = Field(pattern=r"^[a-f0-9]{64}$")
    reference_sha256: str = Field(pattern=r"^[a-f0-9]{64}$")


class SyntheticReference(Strict):
    kind: Literal["synthetic_claude"]
    dataset_sha256: str = Field(pattern=r"^[a-f0-9]{64}$")
    provider: Literal["anthropic"]
    model: str = Field(min_length=1)
    completed_on: date
    prompt_sha256: str = Field(pattern=r"^[a-f0-9]{64}$")
    submission_sha256: str = Field(pattern=r"^[a-f0-9]{64}$")
    cases: list[SyntheticLabel] = Field(min_length=1)

    def check_dataset(self, dataset):
        if self.dataset_sha256 != fingerprint(dataset.model_dump(mode="json")):
            raise ValueError("synthetic reference belongs to another dataset")
        by_id = {c.case_id: c for c in self.cases}
        if len(by_id) != len(self.cases) or set(by_id) != {c.id for c in dataset.cases}:
            raise ValueError("synthetic reference coverage mismatch")
        for case in dataset.cases:
            label_ids = [i.id for i in by_id[case.id].label.issues]
            if set(label_ids) != {i.id for i in case.issues} or case.split != "development":
                raise ValueError("synthetic labels require matching development issues")


def packet(dataset: Dataset, snapshot_dir: Path):
    entries = []
    for case in dataset.cases:
        path = snapshot_dir / f"corpus-{case.legal_as_of}.json"
        snapshot = Snapshot.model_validate_json(path.read_bytes())
        snapshot.verify()
        if snapshot.legal_as_of != case.legal_as_of or not snapshot.articles:
            raise ValueError("invalid snapshot date or empty corpus")
        entries.append(
            {
                "case_id": case.id,
                **question_data(case),
                "snapshot_path": path.as_posix(),
                "snapshot_sha256": snapshot.sha256,
                "label": None,
            }
        )
    return {
        "kind": "synthetic_claude",
        "dataset_sha256": fingerprint(dataset.model_dump(mode="json")),
        "provider": "anthropic",
        "model": None,
        "completed_on": None,
        "prompt_sha256": fingerprint([PROMPT]),
        "cases": entries,
    }


def import_submission(dataset, original, submission, snapshot_dir):
    expected = packet(dataset, snapshot_dir)
    if original != expected:
        raise ValueError("packet differs from source dataset, prompt or snapshots")
    for key in ("kind", "dataset_sha256", "provider", "prompt_sha256"):
        if submission.get(key) != original[key]:
            raise ValueError("submission changes provenance")
    entries = submission.get("cases", [])
    originals = {e["case_id"]: e for e in original["cases"]}
    if len(entries) != len(originals) or {e["case_id"] for e in entries} != set(originals):
        raise ValueError("submission case coverage mismatch")
    labels = []
    for entry in entries:
        fixed = originals[entry["case_id"]]
        if {k: v for k, v in entry.items() if k != "label"} != {
            k: v for k, v in fixed.items() if k != "label"
        }:
            raise ValueError("submission changes immutable case fields")
        label = Label.model_validate(entry["label"])
        snapshot = Snapshot.model_validate_json(Path(fixed["snapshot_path"]).read_bytes())
        # Проверка источников, редакций, точных цитат, структурных единиц и хешей.
        from app.evaluation.frozen_corpus import oracle_sources

        case = next(c for c in dataset.cases if c.id == entry["case_id"])
        oracle_sources(case, snapshot, reference=label)
        labels.append(
            SyntheticLabel(
                case_id=case.id,
                snapshot_sha256=snapshot.sha256,
                label=label,
            )
        )
    result = SyntheticReference(
        kind="synthetic_claude",
        dataset_sha256=original["dataset_sha256"],
        provider=submission["provider"],
        model=submission["model"],
        completed_on=submission["completed_on"],
        prompt_sha256=original["prompt_sha256"],
        submission_sha256=fingerprint(submission),
        cases=labels,
    )
    result.check_dataset(dataset)
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dataset", type=Path, required=True)
    parser.add_argument("--snapshots", type=Path, required=True)
    parser.add_argument("--packet", type=Path, required=True)
    parser.add_argument("--submission", type=Path)
    parser.add_argument("--out", type=Path)
    args = parser.parse_args()
    dataset = Dataset.model_validate_json(args.dataset.read_bytes())
    if args.submission:
        if not args.out or args.out.exists():
            parser.error("import requires a new --out path")
        result = import_submission(
            dataset,
            json.loads((args.packet / "packet.json").read_text("utf-8")),
            json.loads(args.submission.read_text("utf-8")),
            args.snapshots,
        )
        write_json(args.out, result.model_dump(mode="json"))
    else:
        args.packet.mkdir(parents=True, exist_ok=False)
        write_json(args.packet / "packet.json", packet(dataset, args.snapshots))
        write_json(args.packet / "label-schema.json", Label.model_json_schema())
        (args.packet / "PROMPT.md").write_text(PROMPT + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
