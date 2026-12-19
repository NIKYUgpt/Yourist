# Yourist — рабочее окружение

Проверено24.11.2026. Backend: Python3.12/FastAPI/PostgreSQL+pgvector;
код `backend/app`, миграции `backend/migrations`, тесты `backend/tests`.
Клиент: `client/`, HTML/CSS/ES modules без сборки, same-origin `/api/v1`.
FastAPI отдаёт его на `/client/`; в Compose подключён `./client:/client:ro`.

Штатный Compose: `docker-compose.yml`, проект `yourist`, APIlocalhost8000,
корпус8001, PostgreSQL5432. Deid доступен API по внутренней сети на8002.
Штатный volume `pgdata` не использовать для деструктивных тестов.

Текущая изолированная задача — `dev/tasks/2026-11-24-real-flow/TASK.md`.
Интеграционная копия `A:\work\Yourist-wt-real-flow`, ветка
`feature/20261124-real-flow`; основная копия `A:\work\Yourist` сохранена.
Параллельные субагенты использовали отдельные client-identity/deid-edge worktree.

Demo: native uvicorn localhost18024, отдельный DockerPGlocalhost55435,
БД `yourist_real_flow`, контейнер `yourist-real-flow-db-20261124`, tmpfs.
Корпус — ограниченная фикстура11статей снимка на01.09.2026, не полный актуальный
корпус. Тесты используют отдельную БД `yourist_real_flow_test`.
Секретов и `.env` в этой копии нет; credentials дымового теста — вымышленные.
Python используется из `.venv` основной копии с cwd текущего `backend`.

Процедура запуска/остановки, переменные тестового режима и ограничения:
`dev/tasks/2026-11-24-real-flow/RUN.md`. Тесты могут пересоздать схемы своей БД,
поэтому TEST_DATABASE_URL перед запуском проверяется отдельно.
Модели Ollama вызываются последовательно; CPU embedding/STT не занимают GPU.
