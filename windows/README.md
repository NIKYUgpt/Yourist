# Yourist Desktop для Windows (Electron · React · TypeScript)

Настольное приложение правового ИИ-ассистента **Yourist** для Windows, адаптированное из мобильной версии (`feature/mobile-app`) под ПК в визуальной концепции **«Цифровой кодекс»** (светлая редакционная и тёмная «Private Vault» темы).

> **Примечание о базовой ветке:** ветка `feature/windows-app` создана от `feature/mobile-app` (`005e2b5`), так как ветка `feature/mobile-fixes` на момент публикации отсутствовала в удалённом репозитории.

## Особенности Windows-версии

- **Нативное окно Electron 45** (`1280×820`, минимум `860×600`, `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`).
- **Собственная схема `app://yourist`** (вместо `file://` и `Origin: null`) — добавьте `app://yourist` в `CORS_ORIGINS` на бэкенде.
- **Защита токенов (152-ФЗ)**: в Electron JWT-токены сохраняются в зашифрованном виде через **Windows DPAPI (`safeStorage`)** и полностью удаляются при выходе; вне Electron — только в RAM.
- **Двухпанельный интерфейс (split-pane)** с боковой панелью диалогов, датой редакции («Машина времени»), быстрым удалением диалога и переключением темы.
- **Фото документов**: выбор файла, перетаскивание (**drag & drop**) прямо в окно чата и вставка из буфера обмена (**`Ctrl+V`**).
- **Голосовые вопросы**: запись через `MediaRecorder` с таймером и визуализацией уровня (в демо-режиме — безопасная эмуляция).
- **Экспорт обезличенной телеметрии НИР** через нативный диалог сохранения Windows (`file:saveJson`, **без** текстов вопросов, ФИО и файлов).
- **Полный контракт API Yourist**: очередь `401 /auth/refresh` (без повтора `POST`), `409 person_identity_required` / `session_expired`, `422 invalid_person_resolution`, точные **Unicode code points**.

## Быстрый старт и сборка

```powershell
cd windows
npm.cmd install
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
```

Запуск настольного окна локально:

```powershell
npm.cmd start
```

Сборка установщика Windows (`.exe` NSIS + Portable x64 в `windows/release/`):

```powershell
npm.cmd run pack:win
```

По умолчанию включён **демо-режим (моки ТК РФ)** — приложение можно тестировать без запущенного Docker/GPU.
