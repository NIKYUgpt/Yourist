from app.modules.ai.profiles import Mode, Task
from app.modules.ai.service import load_config, save_config
from tests.conftest import bearer, login, register_verified

URL = "/api/v1/assistant/processing"


async def test_processing_notice(client, mailer, db, ai_registry):
    assert (await client.get(URL)).status_code == 401
    email = "notice@example.org"
    await register_verified(client, mailer, email)
    headers = bearer(await login(client, email))

    async def notice():
        r = await client.get(URL, headers=headers)
        assert r.status_code == 200
        return r.json()

    local = dict.fromkeys(["text", "deid", "voice", "photo"], False)
    assert await notice() == local
    config = await load_config(db)
    config.mode = Mode.API
    await save_config(db, config, None)
    assert await notice() == dict.fromkeys(local, True)

    config.mode = Mode.LOCAL
    for task in (Task.OCR, Task.VERIFY, Task.DEID, Task.ANALYZE):
        config.tasks[task].mode = Mode.API
    config.deid_llm = config.verify = config.analyze = False
    await save_config(db, config, None)
    assert await notice() == {**local, "photo": True}
    config.verify = True
    await save_config(db, config, None)
    assert await notice() == {**local, "photo": True, "text": True}
    for provider in ai_registry.providers.values():
        assert not (provider.chat_calls or provider.embed_calls or provider.media_calls)
