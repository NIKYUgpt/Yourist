"""Проверка профилей без обращения к провайдерам. Существующие настройки не затираем."""

import asyncio

from app.db.session import SessionLocal, engine
from app.modules.ai.models import AISettings
from app.modules.ai.profiles import Mode, Task, with_defaults
from app.modules.ai.service import save_config


async def main():
    try:
        async with SessionLocal() as session:
            row = await session.get(AISettings, 1)
            config = with_defaults(row.config if row else {"mode": "api"})
            for task in Task:
                mode, model = config.resolve(task)
                if mode != Mode.API or model.provider != "yandex" or config.rerank:
                    raise RuntimeError(
                        f"{task}: нужен профиль API Яндекса без локального реранкера"
                    )
            if row is None:
                await save_config(session, config, None)
            print("Проверены облачные профили Яндекса:", len(Task))
    finally:
        await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
