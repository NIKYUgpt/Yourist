"""Bounded real-provider API smoke on an explicitly isolated development database."""

import argparse
import asyncio
import hashlib
import json
import subprocess
import time
from dataclasses import asdict
from datetime import UTC, datetime
from pathlib import Path

import httpx
from sqlalchemy import func, select, text

from app.db.registry import Base
from app.db.session import SessionLocal, engine
from app.modules.ai.config import get_provider_settings
from app.modules.ai.profiles import DEFAULT_CONFIG
from app.modules.ai.registry import build_registry
from app.modules.ai.service import save_config
from app.modules.corpus.models import (
    Act,
    ArticleVersion,
    Redaction,
    RedactionArticle,
    RedactionStatus,
)
from app.modules.corpus.snapshot import Snapshot
from app.modules.search.indexer import Indexer

KEYS = {"22", "62", "70", "71", "72", "81", "136", "137", "138", "312.6", "312.9"}


async def seed(snapshot_path):
    """Only adds a bounded law fixture to the task's empty, ephemeral DB."""
    from sqlalchemy.engine import make_url

    from app.core.config import get_settings

    url = make_url(get_settings().database_url)
    if url.host != "127.0.0.1" or url.port != 55435 or url.database != "yourist_real_flow":
        raise ValueError("seed requires the dedicated localhost:55435/yourist_real_flow database")
    snapshot = Snapshot.model_validate_json(snapshot_path.read_bytes())
    snapshot.verify()
    async with engine.begin() as conn:
        for schema in sorted({t.schema for t in Base.metadata.tables.values() if t.schema}):
            await conn.execute(text(f'CREATE SCHEMA IF NOT EXISTS "{schema}"'))
        await conn.execute(text("CREATE EXTENSION IF NOT EXISTS vector"))
        await conn.run_sync(Base.metadata.create_all)
    async with SessionLocal() as db:
        if await db.scalar(select(func.count()).select_from(Act)):
            raise ValueError("fixture already seeded; refusing to overwrite")
        article = snapshot.articles[0]
        source, external = article.act.split(":", 1)
        act = Act(
            source=source,
            external_id=external,
            external_hash="real-flow-fixture",
            title="Трудовой кодекс Российской Федерации",
            short_title="ТК РФ",
            is_tracked=True,
        )
        db.add(act)
        await db.flush()
        red = Redaction(
            act_id=act.id,
            external_id=article.redaction,
            valid_from=article.valid_from,
            status=RedactionStatus.PARSED,
            articles_count=len(KEYS),
            warnings=[],
        )
        db.add(red)
        await db.flush()
        for position, a in enumerate(snapshot.articles):
            if a.key not in KEYS:
                continue
            version = ArticleVersion(
                act_id=act.id,
                key=a.key,
                heading=a.heading,
                title=a.heading,
                text=a.text,
                path=a.path,
                fragments=a.fragments,
                notes=[],
                is_repealed=a.is_repealed,
                content_hash=a.parser_content_hash,
            )
            db.add(version)
            await db.flush()
            db.add(
                RedactionArticle(
                    redaction_id=red.id, key=a.key, version_id=version.id, position=position
                )
            )
        config = DEFAULT_CONFIG.model_copy(deep=True)
        config.corpus_navigation = True
        await save_config(db, config, None)
    registry = build_registry(get_provider_settings())
    try:
        result = await Indexer(engine, registry, embed_batch=8).run()
        print(json.dumps(asdict(result), ensure_ascii=False), flush=True)
    finally:
        await registry.aclose()
        await engine.dispose()


async def smoke(base, out, cases, assets):
    if out.exists():
        raise ValueError("use a new output path for each smoke")
    report = {
        "started_at": datetime.now(UTC).isoformat(),
        "kind": "real_provider_smoke",
        "legal_date": "2026-09-01",
        "corpus": "11-article bounded snapshot fixture",
        "not_legal_quality_assessment": True,
        "rows": [],
        "git_commit": subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip(),
        "code_sha256": {
            name: hashlib.sha256(Path(name).read_bytes()).hexdigest()
            for name in (
                "app/main.py",
                "app/modules/assistant/prompts.py",
                "app/modules/assistant/verifier.py",
                "app/modules/deid/service.py",
                "app/modules/deid/names.py",
                "app/modules/assistant/pipeline.py",
                "app/evaluation/real_flow.py",
            )
        },
    }
    out.parent.mkdir(parents=True, exist_ok=True)

    def save():
        temp = out.with_suffix(".tmp")
        temp.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
        temp.replace(out)

    async with httpx.AsyncClient(base_url=base, timeout=600, trust_env=False) as client:
        # Credentials are synthetic and stay in process; never put tokens in reports.
        email, password = "real-flow@example.com", "Real-flow-synthetic-20261124"
        await client.post(
            "/api/v1/auth/register", json={"email": email, "password": password, "pd_consent": True}
        )
        response = await client.post(
            "/api/v1/auth/login", json={"email": email, "password": password}
        )
        response.raise_for_status()
        client.headers["Authorization"] = "Bearer " + response.json()["access_token"]

        async def run(name, path, **kwargs):
            started = time.perf_counter()
            row = {"case": name, "status": "running"}
            report["rows"].append(row)
            save()
            try:
                result = await client.post(path, **kwargs)
                row.update(
                    status_code=result.status_code,
                    result=result.json(),
                    elapsed_s=round(time.perf_counter() - started, 3),
                    status="complete",
                )
            except Exception as exc:
                row.update(
                    status="error",
                    error_type=type(exc).__name__,
                    elapsed_s=round(time.perf_counter() - started, 3),
                )
            save()
            print(name, row.get("status_code"), row.get("elapsed_s"), flush=True)
            return row

        api = "/api/v1/assistant/questions"
        if "grammar" in cases:
            await run(
                "grammar_display",
                api,
                json={
                    "text": "Иванов Иван Иванович запросил документы о работе. "
                    "Каков срок выдачи? Начни ответ словом «Для» и именем работника.",
                    "date": report["legal_date"],
                },
            )
        if "short" in cases:
            await run(
                "short_lowercase_name",
                api,
                json={
                    "text": "меня зовут саша. Я письменно запросил документы о работе. "
                    "Когда их должны выдать?",
                    "date": report["legal_date"],
                },
            )
        if "text" in cases:
            await run(
                "text_navigation_grammar",
                api,
                json={
                    "text": "Я Иванов Иван Иванович. Письменно запросил документы о работе. "
                    "За сколько дней их должны выдать?",
                    "date": report["legal_date"],
                },
            )
        if "identity" in cases:
            phrase = (
                "Иванов Иван Иванович спорит с Ивановым Иваном Ивановичем. "
                "Как запросить документы о работе?"
            )
            row = await run(
                "identity_hold", api, json={"text": phrase, "date": report["legal_date"]}
            )
            detail = row.get("result", {}).get("detail", {})
            if row.get("status_code") == 409 and isinstance(detail, dict) and detail.get("groups"):
                bindings = [
                    {"start": m["start"], "end": m["end"], "participant": f"actor-{i}"}
                    for i, m in enumerate(m for g in detail["groups"] for m in g["mentions"])
                ]
                await run(
                    "identity_confirm_different",
                    api,
                    json={
                        "text": phrase,
                        "date": report["legal_date"],
                        "person_resolution": {
                            "text_sha256": detail["text_sha256"],
                            "bindings": bindings,
                        },
                    },
                )
        if "dialog" in cases:
            r = await client.post("/api/v1/assistant/dialogs", json={"date": report["legal_date"]})
            r.raise_for_status()
            did = r.json()["id"]
            await run(
                "dialog_first",
                api,
                json={
                    "text": "У меня испытательный срок. "
                    "Можно ли уволиться по собственному желанию?",
                    "dialog_id": did,
                },
            )
            await run(
                "dialog_followup",
                api,
                json={"text": "За сколько дней предупредить?", "dialog_id": did},
            )
        if "voice" in cases:
            await run(
                "voice",
                api + "/voice",
                data={"date": report["legal_date"]},
                files={"file": ("synthetic.wav", (assets / "voice.wav").read_bytes(), "audio/wav")},
            )
        if "photo" in cases:
            await run(
                "photo",
                api + "/photo",
                data={
                    "date": report["legal_date"],
                    "text": "Законно ли увольнение по указанным обстоятельствам?",
                },
                files={
                    "file": ("synthetic.png", (assets / "document.png").read_bytes(), "image/png")
                },
            )
        # Persistent history must not contain the synthetic source names.
        history = await client.get(api)
        ids = [v["id"] for v in history.json().get("items", [])]
        stored = [(await client.get(api + "/" + qid)).json() for qid in ids]
        report["history_contains_source_name"] = any(
            "Иванов" in json.dumps(s, ensure_ascii=False) for s in stored
        )
    report["finished_at"] = datetime.now(UTC).isoformat()
    save()


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--seed", type=Path)
    p.add_argument("--base", default="http://127.0.0.1:18024")
    p.add_argument("--out", type=Path)
    p.add_argument("--assets", type=Path)
    p.add_argument("--cases", nargs="+", default=["text", "identity", "dialog", "voice", "photo"])
    a = p.parse_args()
    asyncio.run(seed(a.seed) if a.seed else smoke(a.base, a.out, a.cases, a.assets))


if __name__ == "__main__":
    main()
