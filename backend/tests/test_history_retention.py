from datetime import timedelta

import pytest
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import async_sessionmaker

from app.core.config import Settings
from app.core.time import utcnow
from app.main import app
from app.modules.assistant.models import Answer, Dialog, Question
from app.modules.assistant.retention import cleanup_history
from app.modules.deid.api import DeidUnavailable
from tests.test_account_delete import populate


async def test_retention(client, mailer, engine, db):
    old, _ = await populate(client, mailer, "old@example.com")
    fresh, _ = await populate(client, mailer, "fresh@example.com")
    past = utcnow() - timedelta(days=15)
    await db.execute(update(Dialog).where(Dialog.user_id == old).values(updated_at=past))
    await db.execute(
        update(Question)
        .where((Question.user_id == old) | (Question.dialog_id.is_not(None)))
        .values(created_at=past)
    )
    await db.commit()
    sessions = async_sessionmaker(engine)
    deid = app.state.deid_client
    assert Settings(_env_file=None).history_retention_days == 0
    await cleanup_history(sessions, deid, 0)
    assert len(list(await db.scalars(select(Question.id)))) == 4
    # Активный ход защищён от очистки.
    await db.execute(select(Dialog.id).where(Dialog.user_id == old).with_for_update())
    await cleanup_history(sessions, deid, 14)
    assert len(deid.sessions.entries) == 2
    await db.rollback()
    await cleanup_history(sessions, deid, 14)
    assert [s.info.user_id for s in deid.sessions.entries.values()] == [fresh]
    assert list(await db.scalars(select(Dialog.user_id))) == [fresh]
    assert list(await db.scalars(select(Question.user_id))) == [fresh, fresh]
    assert len(list(await db.scalars(select(Answer.id)))) == 2


async def test_retry_after_deid_failure(client, mailer, db, engine, monkeypatch):
    await populate(client, mailer, "retry@example.com")
    await db.execute(update(Dialog).values(updated_at=utcnow() - timedelta(days=5)))
    await db.commit()
    deid = app.state.deid_client

    async def offline(*args):
        raise DeidUnavailable("offline")

    with monkeypatch.context() as patch:
        patch.setattr(deid, "delete_session", offline)
        with pytest.raises(DeidUnavailable):
            await cleanup_history(async_sessionmaker(engine), deid, 1)
    assert await db.scalar(select(Dialog.id))
    assert deid.sessions.entries
    await cleanup_history(async_sessionmaker(engine), deid, 1)
    assert not await db.scalar(select(Dialog.id))
    assert not deid.sessions.entries
