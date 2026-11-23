# Синтетическая разметка Claude — 24.11.2026

Решение владельца: доступа к юристам нет, используем синтетическую разметку
для учебной исследовательской работы. Её происхождение явно сохраняется в
пакете, принятом эталоне, отчётах и оценках. Это development-набор из четырёх
ранее просмотренных случаев. Человеческую юридическую валидацию не заявляем.

## Задание Claude

Рабочий каталог для команд — `A:\work\Yourist\backend`.
Прочитай `PROMPT.md`, `packet.json`, `label-schema.json` в этом каталоге
разметки. В `packet.json` перечислены четыре `snapshot_path`, относительные к
`backend`. Открывай только эти corpus-файлы, без results.json и ответов пилотов.
Корпус содержит нормативные тексты, а не готовые решения случаев.

Заполни копию `packet.json` как `submission.json`. Укажи реальный ID модели и
дату. Вопросы, факты, подвопросы, даты и хеши сохраняй. Каждый вывод обоснуй,
проверь применимость условий и исключений. Если нормы нет в снимке, явно укажи
отсутствие основания. Источники вне корпуса не придумывай.

Не меняй код, исходный answers_v1.json, исторические результаты, БД и контейнеры.
Это отдельная задача разметки; реализацию C/D ведёт Codex. Не выполняй эту
реализацию повторно. Владелец передаёт файл задания вручную.

## Приём результата

Из `backend`:

```powershell
.\.venv\Scripts\python.exe -m app.evaluation.synthetic_annotation --dataset evaluation/answers_v1.json --snapshots evaluation/results/2026-11-15-models-yandex --packet evaluation/annotation/claude-synthetic-v1 --submission evaluation/annotation/claude-synthetic-v1/submission.json --out evaluation/annotation/claude-synthetic-v1/reference.json
```

Импорт проверяет покрытие случаев и подвопросов, неизменность исходного пакета,
снимки на дату, существование норм, редакции, цитаты, структурные единицы, URL
и SHA-256. Это проверка целостности, не автоматическое доказательство
правильности юридического вывода. `reviews`/`adjudication` исходного набора
остаются прежними. Пустые шаблоны не являются выполненной разметкой.

## Следующий новый эксперимент

После проверки `reference.json` передай его через `--synthetic-reference`
в `app.evaluation.answer_benchmark`. Генератор и проверяющий не видят эталон;
только диагностический O получает его нормы. Стенд сверяет хеши снимков
с эталоном до ответов и сохраняет эталон в новом отчёте. Старые пилоты не
пересчитываются задним числом. Пример (требуются рабочая БД корпуса и Ollama):

```powershell
.\.venv\Scripts\python.exe -m app.evaluation.answer_benchmark --dataset evaluation/answers_v1.json --synthetic-reference evaluation/annotation/claude-synthetic-v1/reference.json --out evaluation/results/claude-reference-new-run --variants B0 B1 B2 B3 C-hybrid C-missing
```

Не запускай новый эксперимент, пока не проверено окружение и назначение задачи.
`blind-review.json` нового запуска содержит анонимные ответы и
`synthetic_reference`. Для оценки Claude использует рубрику
`synthetic-grade-schema.json`. Итог — JSON с `provider`, `model`, `prompt_sha256`,
`reference_sha256` (канонический fingerprint эталона) и списком `grades`.
В каждом grade заполняются поля рубрики, без человеческих reviewer/qualification.
Сохрани текст промпта оценщика и его хеш; не называй согласие одной модели
с собственной разметкой независимой человеческой проверкой.

Импорт оценок: `python -m app.evaluation.answer_review <каталог нового запуска>
<файл оценок> --synthetic --out <новый graded-results.json>`.
В отчёте сохраняются `evaluation_kind=synthetic_claude`, `synthetic_grader`,
`synthetic_grade`, а в сводках — `grade_origins`.
