# Проверки клиента 24.11.2026

- `node --test client/tests/*.test.mjs`: **13 passed**, 0 failed.
- `node --check client/app.mjs`, `api.mjs`, `identity.mjs`: успешно.
- Отдельный headless Edge через установленный Playwright: **passed**.
  Сервер `http://127.0.0.1:18025/`, только файлы client worktree,
  API подменён синтетическими ответами (7 запросов к assistant).
- Браузер: login/dialog;409 exact replay; photo stale422 с fresh_identity,
  новый hash и сброс выбранных actorIDs; ручное имя+местоимение после emoji;
  expiry отдельно от409 identity; logout очищает вопрос.
- Строка `<script>window.untrusted=true</script>` из ответа показана текстом,
  не выполнена. localStorage+sessionStorage=0. Ошибок JavaScript нет.
- Desktop1280 и mobile390: форма читается, горизонтального переполнения нет.
  Визуально просмотрены `identity-desktop.png`, `identity-mobile.png`.

Это проверки UI и контракта на синтетике. Реальные OCR/STT, модели, БД и
развёрнутый `/client/` проверяет корневой исполнитель после объединения.
Публикация не выполнялась.
