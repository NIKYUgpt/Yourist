# Повторение изолированного smoke

Рабочая копия: `A:\work\Yourist-wt-real-flow`. Python берётся из существующей
`.venv` основной копии; код приложения импортируется из текущего cwd/backend.
Перед началом проверить AGENTS.md и синхронизацию ветки. Соседние контейнеры
и основную БД не менять. Используются вымышленные данные.

1. Локальный Ollama с yandexgpt-5-lite:8b,qwen3:8b,bge-m3,qwen2.5vl:7b;
   для Whisper нужен кеш large-v3-turbo. Модели/digests в результатах smoke.
2. Собственный PostgreSQL с pgvector, порт127.0.0.1:55435, БДyourist_real_flow,
   tmpfs. Команда создания (только если контейнера задачи ещё нет):

```powershell
docker run --detach --name yourist-real-flow-db-20261124 --publish 127.0.0.1:55435:5432 --env POSTGRES_USER=yourist --env POSTGRES_PASSWORD=yourist --env POSTGRES_DB=yourist_real_flow --tmpfs /var/lib/postgresql/data pgvector/pgvector:pg16
```

3. Из backend: задать DATABASE_URL на эту БД и один раз выполнить
   `python -m app.evaluation.real_flow --seed evaluation/results/2026-11-15-models-yandex/corpus-2026-09-01.json`.
   Seed отказывается работать на любом другом адресе и в непустом корпусе,
   не удаляет схемы/данные. Загружает11 статей исторического снимка и37фрагментов,
   создаёт настоящие embeddings. Это ограниченный smoke, не полный корпус.
4. Запустить API на localhost18024 с тем же DATABASE_URL. Для этого временного
   demoENV: REQUIRE_VERIFIED_EMAIL=false,AI_RETRIES=0,AI_TIMEOUT_SEC=180,
   OLLAMA_KEEP_ALIVE=10m,DEID_URL пусто. Это изолированный локальный режим, не prod.
5. `python -m app.evaluation.real_flow --cases text identity dialog voice photo --assets ../dev/tasks/2026-11-24-real-flow/assets --out evaluation/results/<новый каталог>/results.json`.
   Повтор после изменений можно ограничить `--cases grammar short voice photo`.
   Использовать новый output, старые результаты не переписывать.

WAV создан локальным Microsoft Irina TTS, PNG нарисован System.Drawing;
все имена и данные вымышлены. Media проверяет реальный транспорт/модель,
не естественную вариативность голоса и не качество фотографий на телефоне.
Пароль smoke-аккаунта в runner — намеренно публичная фикстура, не доступ к
настоящему аккаунту. Токены выдаются заново и не сохраняются в отчётах.
Для оставленного локального demo: `real-flow@example.com`, пароль
`Real-flow-synthetic-20261124`. Аккаунт существует только в отдельной tmpfs-БД.

Для клиента: `/client/` на origin API;13Node-тестов без зависимостей.
`client/tests/live-smoke.mjs` требует явных YOURIST_LIVE_SMOKE=1,
YOURIST_PLAYWRIGHT_MODULE (путь к уже установленному Playwright) и
YOURIST_SMOKE_PASSWORD. Сценарий допускает толькоlocalhost:18024,
не подменяет API, проверяет409/подтверждение/настоящий ответ и очистку браузера.
GPU-прогоны запускать последовательно, без параллельного Ollama inference.

После окончания или остановки demo: завершить только API18024 и контейнер
yourist-real-flow-db-20261124. Удаление контейнера удалит tmpfs-фикстуру;
результаты уже сохранены в Git. Не выключать общий Docker/Ollama, если ими
пользуется другой процесс, и не останавливать чужие контейнеры.
