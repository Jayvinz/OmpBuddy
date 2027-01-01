<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/svg/logo-horizontal-tagline-dark.svg">
    <img src="brand/svg/logo-horizontal-tagline.svg" width="560" alt="OmpBuddy — код и повседневная работа с открытым помощником.">
  </picture>
</p>

<h1 align="center">OmpBuddy</h1>

<p align="center">Открытый настольный агент для программирования на базе omp — для кода, повседневной работы и офисных задач.</p>

<p align="center"><a href="https://ompbuddy.atoken.tech">ompbuddy.atoken.tech</a> · <a href="https://github.com/Jayvinz/OmpBuddy/releases">Релизы</a></p>

<p align="center"><a href="README.md">English</a> · <a href="README.zh-CN.md">简体中文</a> · <a href="README.zh-TW.md">繁體中文</a> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a> · <strong>Русский</strong> · <a href="README.ar.md">العربية</a></p>

Английская версия этого документа является версией по умолчанию и канонической. Переводы могут отставать от неё.

OmpBuddy — открытая настольная версия агента для программирования [oh-my-pi](https://github.com/can1357/oh-my-pi) (`omp`). Она встраивает исходный код omp непосредственно в приложение Electron в качестве ядра выполнения, поэтому OmpBuddy никогда не вызывает локально установленный `omp` и никогда не читает и не записывает `~/.omp`. Приложение работает в Windows, macOS и Linux и ориентировано на локальную работу: данные приложения, учётные данные и сессии остаются на вашей машине, а запросы к моделям отправляются только тем провайдерам, которых вы настроили.

Интерфейс создан для настольных рабочих процессов. Он сохраняет возможности агента уровня терминала и добавляет рабочее пространство для документов, файлов, Git и повседневных задач. Интерфейс доступен на семи языках: английском, упрощённом китайском, традиционном китайском, японском, корейском, русском и арабском (RTL).

<p align="center">
  <img src="docs/assets/ompbuddy-main-window.png" alt="Главное окно OmpBuddy" width="860">
</p>

## Возможности

- **Сессии и рабочие области** — создавайте, возобновляйте, переименовывайте, закрепляйте и удаляйте сессии; организуйте их в группы рабочих областей; перетаскиванием меняйте порядок групп и закреплённых элементов; перемещайте задачи между группами; выполняйте пакетные действия; ищите по всем сессиям и быстро переключайтесь между ними.
- **Чат и инструменты** — потоковые ответы и процесс размышления, Markdown с подсветкой синтаксиса, вложения изображений и файлов, вопросы по скриншоту, выбор модели и уровня размышления, разбивка использования контекста, запросы подтверждения, живые карточки инструментов, статус цели/цикла и компактный режим терминала CLI, встраивающий TUI omp.
- **Рабочая панель справа** — дерево файлов рабочей области и предпросмотр, изменения Git (объединённые/разделённые диффы, stage/unstage/discard/restore/delete, коммит, push), несколько терминалов, встроенный браузер и временные боковые беседы.
- **Git и worktrees** — поиск веток, локальные и удалённые ветки, pull, переключение веток с защитой от грязных worktree и изолированные worktrees для задач с безопасным предпросмотром массовой очистки.
- **Центр возможностей** — управляйте навыками, экспертами (субагентами) и коннекторами MCP из боковой панели. Создавайте и редактируйте определения, импортируйте локальные папки, ZIP-архивы, пакеты экспертов, пакеты плагинов-коннекторов или обычный `mcp.json`; проверяйте перед сохранением, тестируйте коннекторы с реальной конфигурацией, сохраняйте резервные копии при перезаписи, отслеживайте внешние изменения и перезагружайте навыки и экспертов через omp.
- **Автоматизации и рабочие процессы** — разовые, интервальные и cron-автоматизации, запускающие запрос (в новой или переиспользуемой сессии) либо команду оболочки, с историей запусков, уведомлениями, таймаутами и восстановлением пропущенных запусков; а также управление целями и циклами, центр памяти, роли моделей и модель-советник.
- **Модели и разрешения** — пользовательские провайдеры моделей, отрисовываемые в `models.yml`, внедрение переменных окружения, модель по умолчанию и роли моделей, четыре режима подтверждения, сопоставленные с omp, и полноценный редактор настроек omp с проверкой и перезагрузкой.
- **Локальность и изоляция** — одно ядро omp на рабочую область, изолированные каталоги конфигурации/профиля, атомарные записи настроек с резервными копиями и отсутствие доступа к профилю хоста `~/.omp`.
- **Внешний вид и язык** — светлая, тёмная, системная и именованные темы; семь языков интерфейса, включая арабский с письмом справа налево.

## Быстрый старт

Требования:

- Node.js `>= 22.12` и npm.
- Linux: `python3`, `make` и `g++` для сборки `node-pty` во время первого `npm install`.
- Git LFS необязателен: если артефакты среды выполнения LFS отсутствуют, `npm run vendor:install` скачивает Bun и нативный аддон `pi_natives` для текущей платформы из npm. В Windows скачанный Bun помещается в `vendor/runtime/bun/downloads/`, чтобы файлы, отслеживаемые LFS, оставались нетронутыми.

```bash
git lfs install && git lfs pull   # optional: fetch win32-x64 bun.exe and the native addon
npm install                       # first Linux install needs python3/make/g++ for node-pty
npm run vendor:install            # fetch the host runtime and install embedded omp dependencies
npm run dev                       # Vite + Electron development (debug variant)
npm run build:debug               # build debug variant into out/debug
npm run build:prod                # build production variant into out/prod
npm start                         # run out/debug (debug profile)
npm test                          # build debug electron and run unit tests
npm run package                   # build and package prod for the host platform into release/
```

`npm run package` создаёт переносимый каталог для платформы хоста в `release/OmpBuddy-<platform>-<arch>/` (Windows `OmpBuddy.exe`, macOS `OmpBuddy.app`, Linux `OmpBuddy`) и нативный установщик (NSIS `.exe` для Windows, `.dmg` для macOS, `.deb` для Linux). CI также публикует архивы и установщики для Windows, Linux и macOS (NSIS `.exe` для Windows и `.dmg` для arm64 и x64 кросс-собираются на Linux-раннере); см. [Релизы](https://github.com/Jayvinz/OmpBuddy/releases).

## Данные и изоляция

| Домен | Расположение | Примечания |
| --- | --- | --- |
| Host omp | `~/.omp` | Никогда не читается и не записывается |
| OmpBuddy debug | Windows: `%APPDATA%\OmpBuddy-debug` и `%LOCALAPPDATA%\OmpBuddy-debug\worktrees`; macOS: `~/Library/Application Support/OmpBuddy-debug`; Linux: `~/.config/OmpBuddy-debug` | `npm run dev`, `out/debug`, `npm start`; `OB_HOME` применяется только к неупакованным сборкам |
| OmpBuddy prod | Windows: `%APPDATA%\OmpBuddy` и `%LOCALAPPDATA%\OmpBuddy\worktrees`; macOS: `~/Library/Application Support/OmpBuddy`; Linux: `~/.config/OmpBuddy` | `out/prod` и упакованные сборки (всегда prod) |

- Каждый профиль содержит `settings.json`, `omp/` (`PI_CONFIG_ROOT`), `omp/agent/` (`PI_CODING_AGENT_DIR`) и `logs/`.
- Рабочие области по умолчанию находятся в `~/OmpBuddy/workspaces` (prod) и `~/OmpBuddy-debug/workspaces` (debug).
- Ядро всегда получает `PI_CONFIG_ROOT=<profile>/omp`, `PI_CODING_AGENT_DIR=<profile>/omp/agent` и `PI_NO_PTY=1`. Переменные хоста `OB_*`, `PI_*` и `OMP_*` удаляются, а `settings.json` не может переопределять зарезервированные ключи.
- Переменные `OB_*` (`OB_HOME`, `OB_DEFAULT_CWD`, `OB_BUN`, `OB_OMP_CLI`, `OB_DEV_URL`) применяются только к неупакованным сборкам. `npm run start:prod` требует, чтобы `OB_HOME` был абсолютным путём, чтобы он не мог затронуть настоящий профиль prod.

## Архитектура

```text
OmpBuddy (Electron 37 + React 18 + TypeScript + Vite 6)
├─ electron/main.ts            window, IPC surface, kernel registry
├─ electron/paths.ts           variant/profile/directory resolution
├─ electron/omp/kernel.ts      embedded omp process (RPC UI mode) and JSONL framing
├─ electron/sessions.ts        JSONL session scanner
├─ electron/capabilities.ts    skill/expert/connector discovery, transactional installs, watching
├─ electron/store.ts           settings.json → models.yml and kernel environment
├─ src/                        desktop renderer (sidebar, chat, CLI, right panel, settings)
└─ vendor/
   ├─ oh-my-pi/                embedded omp 19.8.16 source (MIT)
   └─ runtime/bun/bun.exe      Bun 1.5.0 runtime for the embedded omp kernel
```

Цепочка ядра: рендерер → preload IPC → `OmpKernel` → `bun vendor/oh-my-pi/packages/coding-agent/src/cli.ts --mode rpc-ui` → omp JSONL RPC v2 (пересборка чанков) → события, отправленные обратно рендереру.

Единственное изменение в вендоренном исходном коде omp заставляет `getBaseConfigRoot()` в `vendor/oh-my-pi/packages/utils/src/dirs.ts` учитывать абсолютный `PI_CONFIG_ROOT`, что удерживает каждое ядро внутри профиля OmpBuddy.

## Конфигурация и документация

- [Справочник по конфигурации](docs/configuration.ru.md) — структура каталогов, переменные окружения, схема `settings.json`, конфигурация встроенного omp (`models.yml`, `config.yml`, `mcp.json`, навыки/агенты), рабочие области и worktrees, настройка сборки/упаковки и константы безопасности среды выполнения.
- Переводы: [English](docs/configuration.md) · [简体中文](docs/configuration.zh-CN.md) · [繁體中文](docs/configuration.zh-TW.md) · [日本語](docs/configuration.ja.md) · [한국어](docs/configuration.ko.md) · [Русский](docs/configuration.ru.md) · [العربية](docs/configuration.ar.md)

Краткая справка:

- **Настройки** — `<profile>/settings.json` хранит рабочие области, язык, тему, провайдеров, переменные окружения, режим подтверждения и состояние закрепления/групп. Настройки и сгенерированные файлы записываются атомарно, с резервными копиями там, где это применимо.
- **Пользовательские провайдеры** — настраиваются в разделе «Настройки → Модели и ключи» и отрисовываются в `<agentDir>/models.yml`; перед сохранением выполняется проверка через `omp models --json`. Переменные окружения (например, `DEEPSEEK_API_KEY=...`) внедряются в процесс ядра.
- **Настройки omp** — раздел настроек omp в диалоге читает и записывает `<agentDir>/config.yml` через собственный реестр omp, охватывая всю поверхность `omp config list/get/set/reset`, с поиском, проверкой, сбросом и обработкой скрытых значений. `approvalMode` остаётся синхронизированным с `tools.approvalMode`.
- **Возможности** — навыки, агенты и серверы MCP находятся в `<agentDir>/skills/`, `<agentDir>/agents/` и `<agentDir>/mcp.json`; метаданные отображения — в `<profile>/capabilities.json`. Импортированные коннекторы начинают отключёнными; `env`/`headers` коннектора хранятся в `mcp.json` в открытом виде.
- **Безопасность данных** — приложение никогда не читает `~/.omp`, держит процессы ядра на изолированных путях, ограничивает навигацию и списки разрешённых путей для `openPath`, а также поставляет производственную CSP, внедряемую во время сборки.

## Известные ограничения

- Пакеты — это переносимые каталоги, собранные для платформы хоста с помощью `@electron/packager`, также упаковываемые в нативные установщики (NSIS `.exe` для текущего пользователя, `.dmg` для macOS, `.deb` для Linux). Сборки macOS подписаны ad-hoc, но не нотаризованы.
- Упаковка для Linux зависит от `node-pty/build/Release/pty.node`, собранного во время `npm ci`; скриншоты в macOS/Linux зависят от системного разрешения на запись экрана и наличия настольной сессии (Wayland может откатиться к Electron `desktopCapturer`).
- Запросы omp `form` пока не отрисовываются; `ask` поддерживается. Голосовой ввод (STT) не подключён.
- Облачные функции WorkBuddy (маркетплейс навыков/экспертов/коннекторов, облачная синхронизация и публикация, команды экспертов, проверка при публикации, облачное сканирование безопасности, серверная авторизация коннекторов, облачные расписания/задачи, коннекторы WeCom/Feishu, плагины computer-use) не воспроизводятся. Центр возможностей поддерживает локальные импорты папок/ZIP и пользовательские определения, но не удалённый маркетплейс; локальный OAuth-поток не предоставляется (используйте токены через headers/env или вручную завершайте ввод учётных данных после импорта пакета коннектора); импорт экспертов поддерживает только пакеты с одним агентом (`members`-команды отклоняются), хуки и bin из пакета сохраняются, но не выполняются, а «Ask only» сопоставляется с `/plan on` для новой сессии.
- Проверки работоспособности коннекторов выполняются в отдельном вспомогательном процессе Bun и сообщают о последнем результате теста, а не о живом состоянии ядра. Изменения коннекторов требуют перезапуска ядра; выполняющаяся задача перезапустит ядро после завершения. Навыки и эксперты перезагружаются через `/reload`.
- Источники навыков/экспертов только для чтения (проектные, расширения, встроенные, каталоги других агентов) можно включать и отключать, но не редактировать и не удалять. Переключатели навыков/экспертов записывают ключи конфигурации omp (`disabledExtensions`/`enabledExtensions`, `task.disabledAgents`, `skills.manualSkills`).
- Worktrees в старом расположении `<profile>/worktrees` не переносятся автоматически; старые сессии по-прежнему открываются, но исключаются из массовой очистки, а диагностика показывает предупреждение.
- Нативный аддон Windows использует предсобранный npm-пакет `@oh-my-pi/pi-natives-win32-x64@19.8.16`. Для пересборки Rust-частей требуется Bun 1.5.0 (`bun --cwd=packages/natives run build`).

## Лицензия и уведомления

- Код проекта распространяется по лицензии MIT (см. [`LICENSE`](LICENSE)); встроенный исходный код omp — по лицензии MIT (см. `vendor/oh-my-pi/LICENSE`) с изменениями, зафиксированными в `vendor/oh-my-pi/OMPBUDDY_VENDOR.md`.
- Названия брендов, логотипы, цвета и рекомендации по копирайтингу находятся в [`brand/README.md`](brand/README.md); брендовые материалы лучше переиспользовать с атрибуцией CC BY 4.0.
- OmpBuddy — независимый открытый проект, построенный на omp; он не связан со Stencil Labs или Tencent WorkBuddy и не одобрен ими. WorkBuddy использовался только как референс взаимодействия интерфейса, и этот проект не содержит кода или ресурсов WorkBuddy.