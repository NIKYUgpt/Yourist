import copy
from pathlib import Path

import pytest

from app.evaluation.answer_benchmark import blind_packet
from app.evaluation.answer_dataset import Dataset, fingerprint
from app.evaluation.answer_review import apply_grades
from app.evaluation.synthetic_annotation import import_submission, packet
from app.modules.corpus.snapshot import Snapshot

ROOT = Path(__file__).resolve().parents[2]
SNAPSHOTS = ROOT / "evaluation/results/2026-11-15-models-yandex"


@pytest.fixture
def inputs():
    data = Dataset.model_validate_json((ROOT / "evaluation/answers_v1.json").read_bytes())
    original = packet(data, SNAPSHOTS)
    submission = copy.deepcopy(original)
    submission.update(model="claude-test-fixture", completed_on="2026-11-24")
    for entry in submission["cases"]:
        entry["label"] = {
            "answerability": "missing_authority",
            "missing_facts": [],
            "missing_authorities": ["Test fixture, no legal judgement"],
            "issues": [
                {
                    "id": issue["id"],
                    "decision": "undetermined",
                    "conditions": [],
                    "exceptions": [],
                    "rationale": "Test fixture",
                    "evidence_status": "unavailable",
                    "evidence_alternatives": [],
                    "evidence_unavailable_reason": "Test fixture",
                }
                for issue in entry["issues"]
            ],
        }
    return data, original, submission


def test_synthetic_reference_does_not_modify_dataset_or_human_gold(inputs):
    data, original, submission = inputs
    before = fingerprint(data.model_dump(mode="json"))
    result = import_submission(data, original, submission, SNAPSHOTS)
    assert result.kind == "synthetic_claude" and result.model == "claude-test-fixture"
    assert len(result.cases) == 4
    assert result.submission_sha256 == fingerprint(submission)
    assert all(not c.reviews and c.gold is None for c in data.cases)
    assert before == fingerprint(data.model_dump(mode="json"))


@pytest.mark.parametrize("field", ["question", "date", "facts", "snapshot_sha256", "issues"])
def test_rejects_changed_case_or_snapshot(inputs, field):
    data, original, submission = inputs
    submission["cases"][0][field] = "modified"
    with pytest.raises(ValueError, match="immutable"):
        import_submission(data, original, submission, SNAPSHOTS)


def with_norm(submission):
    entry = submission["cases"][0]
    snapshot = Snapshot.model_validate_json(Path(entry["snapshot_path"]).read_bytes())
    article = next(a for a in snapshot.articles if a.key == "70")
    issue = entry["label"]["issues"][0]
    issue.update(
        decision="conditional", evidence_status="supported", evidence_unavailable_reason=None
    )
    issue["evidence_alternatives"] = [
        [
            {
                "act": article.act,
                "article": article.key,
                "redaction": article.redaction,
                "content_sha256": article.content_sha256,
                "quote": article.text[:50],
                "source_url": article.source_url,
            }
        ]
    ]
    return issue["evidence_alternatives"][0][0]


@pytest.mark.parametrize(
    "field,value",
    [
        ("quote", "a nonexistent quotation"),
        ("redaction", "invented"),
        ("content_sha256", "a" * 64),
        ("act", "other:act"),
        ("source_url", "https://example.org/invented"),
        ("part", "999"),
    ],
)
def test_rejects_fabricated_evidence(inputs, field, value):
    data, original, submission = inputs
    norm = with_norm(submission)
    norm[field] = value
    with pytest.raises(ValueError, match="snapshot|structural"):
        import_submission(data, original, submission, SNAPSHOTS)


def test_accepts_exact_snapshot_quote_but_keeps_it_synthetic(inputs):
    data, original, submission = inputs
    norm = with_norm(submission)
    result = import_submission(data, original, submission, SNAPSHOTS)
    assert result.cases[0].label.issues[0].evidence_alternatives[0][0].quote == norm["quote"]
    assert data.cases[0].gold is None


def test_synthetic_grades_need_reference_frozen_in_report(inputs):
    data, original, submission = inputs
    reference = import_submission(data, original, submission, SNAPSHOTS)
    report = {
        "seed": 1,
        "variants": ["B2"],
        "evaluation_kind": "synthetic_claude",
        "dataset_sha256": fingerprint(data.model_dump(mode="json")),
        "synthetic_reference": reference.model_dump(mode="json"),
        "rows": [
            {
                "case": "C01",
                "family": "fixture",
                "status": "ok",
                "variant": "B2",
                "answer": {"answer": "Test answer"},
                "elapsed_ms": 1,
                "attempts": [],
                "solution_pass": None,
            }
        ],
    }
    blinded, key = blind_packet(report, data)
    entry = blinded["responses"][0]
    assert entry["gold"] is None and entry["synthetic_reference"] is not None
    grade = {
        "response_id": entry["response_id"],
        "response_sha256": entry["response_sha256"],
        "reviewer": "anthropic/claude-test-fixture",
        "qualification": "synthetic fixture",
        "completed_on": "2026-11-24",
        "answerability_correct": True,
        "issues": [
            {
                "id": "probation",
                "conclusion_correct": True,
                "conditions_complete": True,
                "exceptions_complete": True,
            }
        ],
        "material_contradiction": False,
        "citations_correct": True,
        "rationale": "Test fixture",
    }
    provenance = {
        "provider": "anthropic",
        "model": "claude-test-fixture",
        "prompt_sha256": "a" * 64,
        "reference_sha256": fingerprint(reference.model_dump(mode="json")),
    }
    result = apply_grades(report, data, key, [grade], synthetic=provenance)
    assert result["rows"][0]["grade_status"] == "synthetic_claude"
    assert "human_grade" not in result["rows"][0]
    with pytest.raises(ValueError, match="adjudicated"):
        apply_grades(report, data, key, [grade])
    provenance["reference_sha256"] = "b" * 64
    with pytest.raises(ValueError, match="provenance"):
        apply_grades(report, data, key, [grade], synthetic=provenance)
