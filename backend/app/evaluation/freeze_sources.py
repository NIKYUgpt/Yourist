"""Один раз находит нормы поиском проекта (как B2) и сохраняет их для model_comparison.

На экран выводятся только числа, чтобы скрытый набор оставался скрытым.
"""

import argparse
import asyncio
from pathlib import Path

from sqlalchemy import select, text

from app.db.session import SessionLocal, engine
from app.evaluation.answer_dataset import Case, write_json
from app.evaluation.model_comparison import load_cases
from app.modules.ai.config import get_provider_settings
from app.modules.ai.registry import build_registry
from app.modules.ai.service import AIGateway, load_config
from app.modules.corpus.models import Act
from app.modules.search.retrieval import search


async def freeze(cases: list[Case]) -> dict:
    registry = build_registry(get_provider_settings())
    rows = []
    try:
        async with SessionLocal() as session:
            await session.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY"))
            config = (await load_config(session)).model_copy(deep=True)
            config.rerank = False
            ai = AIGateway(registry, config)
            acts = {a.id: f"{a.source}:{a.external_id}" for a in await session.scalars(select(Act))}
            for case in cases:
                found = await search(
                    session,
                    ai,
                    case.question,
                    case.legal_as_of,
                    explicit=False,
                    rerank=False,
                    expand=True,
                )
                if found.notes:
                    raise ValueError("поиск выполнен не полностью")
                sources = [
                    {
                        "act": acts[h.act_id],
                        "key": h.key,
                        "text": h.text,
                        "refs": h.refs,
                        "heading": h.heading,
                        "redaction_id": h.redaction_id,
                        "valid_from": h.valid_from.isoformat(),
                    }
                    for h in found.hits
                ]
                rows.append({"case": case.id, "variant": "B2", "sources": sources})
    finally:
        await registry.aclose()
        await engine.dispose()
    return {"rows": rows}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--dataset", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    report = asyncio.run(freeze(load_cases(args.dataset)))
    write_json(args.out, report)
    counts = [len(r["sources"]) for r in report["rows"]]
    print("случаев", len(counts), "норм на случай от", min(counts), "до", max(counts))


if __name__ == "__main__":
    main()
