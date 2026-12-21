"""Удаление старой истории. Карту диалога удаляем перед фиксацией удаления в БД."""

import asyncio
import logging
from datetime import timedelta

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import Settings
from app.core.time import utcnow
from app.modules.assistant.models import Dialog, Question
from app.modules.deid.api import DeidClient

logger = logging.getLogger(__name__)
BATCH = 100


async def cleanup_history(
    sessions: async_sessionmaker[AsyncSession], deid: DeidClient, days: int
) -> None:
    if days <= 0:
        return
    cutoff = utcnow() - timedelta(days=days)
    async with sessions() as session:
        while True:
            ids = (
                select(Question.id)
                .where(Question.dialog_id.is_(None), Question.created_at < cutoff)
                .order_by(Question.created_at)
                .limit(BATCH)
                .with_for_update(skip_locked=True)
            )
            result = await session.execute(
                delete(Question)
                .where(Question.id.in_(ids))
                .execution_options(synchronize_session=False)
            )
            await session.commit()
            if result.rowcount < BATCH:
                break

        # Ход удерживает блокировку строки диалога. Занятые пропускаем до следующего раза.
        while True:
            dialog = await session.scalar(
                select(Dialog)
                .where(Dialog.updated_at < cutoff)
                .order_by(Dialog.updated_at)
                .limit(1)
                .with_for_update(skip_locked=True)
            )
            if dialog is None:
                return
            await deid.delete_session(dialog.deid_session_id, dialog.user_id)
            await session.delete(dialog)
            await session.commit()


async def run_cleanup(sessions, deid: DeidClient, settings: Settings) -> None:
    while True:
        try:
            await cleanup_history(sessions, deid, settings.history_retention_days)
        except Exception as exc:
            # В журнал не выводим запросы и параметры подключения.
            logger.error("Ошибка очистки истории (%s)", type(exc).__name__)
        await asyncio.sleep(settings.history_cleanup_interval_seconds)
