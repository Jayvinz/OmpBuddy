# Справочник по конфигурации OmpBuddy

[← Назад к README](../README.ru.md)

<p><a href="configuration.md">English</a> · <a href="configuration.zh-CN.md">简体中文</a> · <a href="configuration.zh-TW.md">繁體中文</a> · <a href="configuration.ja.md">日本語</a> · <a href="configuration.ko.md">한국어</a> · <strong>Русский</strong> · <a href="configuration.ar.md">العربية</a></p>

Английская версия этого документа является версией по умолчанию и канонической. Переводы могут отставать от неё.

В этом документе перечислены все поверхности конфигурации, которые использует OmpBuddy: структура каталогов, переменные окружения, схемы файлов конфигурации, конфигурация встроенного ядра omp, правила рабочих областей и worktree, а также конфигурация сборки и упаковки. Источник истины для разрешения путей — `electron/paths.ts`.

## 1. Три изолированных домена

| Домен | Корень | Примечания |
| --- | --- | --- |
| Host omp | `%USERPROFILE%\.omp` (`~/.omp`) | Никогда не читается и не записывается; процессы ядра изолированы через `PI_CONFIG_ROOT` |
| OmpBuddy debug | `%APPDATA%\OmpBuddy-debug` + `%LOCALAPPDATA%\OmpBuddy-debug\worktrees` | `npm run dev`, `out/debug`, `npm start` |
| OmpBuddy prod | `%APPDATA%\OmpBuddy` + `%LOCALAPPDATA%\OmpBuddy\worktrees` | `out/prod` и упакованные сборки; упакованный режим всегда prod |

Разрешение варианта (`resolveVariant`):

1. `app.isPackaged === true` → `prod`;
2. иначе читается `<bundleDir>/variant.json` (`out/<variant>/variant.json`); отсутствующий или недействительный файл приводит к аварийному завершению с ошибкой.

Упакованные приложения игнорируют `OB_HOME`, `OB_DEFAULT_CWD`, `OB_BUN`, `OB_OMP_CLI` и `OB_DEV_URL` и всегда используют настоящий профиль prod.

## 2. Структура каталогов (внутри каждого профиля)

| Путь | Владелец | Содержимое |
| --- | --- | --- |
| `<profile>/settings.json` | OmpBuddy | Основная конфигурация, см. раздел 5 |
| `<profile>/settings.json.bak` | OmpBuddy | Предыдущая успешно сохранённая конфигурация (резервный вариант при сбое чтения) |
| `<profile>/last-good.json` | OmpBuddy | Снимок последней рабочей конфигурации моделей/окружения перед изменением; очищается после успешного запуска ядра, используется только для отката непроверенных сохранений между перезапусками |
| `<profile>/settings.json.corrupt-*` | OmpBuddy | Сохранённый нечитаемый основной файл, чтобы значения по умолчанию не могли молча его перезаписать |
| `<profile>/session-status.json` | OmpBuddy | Статус выполнения сессий, см. раздел 5.4 |
| `<profile>/sessions-meta.json` | OmpBuddy | Группировка сессий и метаданные worktree, см. раздел 5.5 |
| `<profile>/automations.json` | OmpBuddy | Определения автоматизаций и история запусков (`{version:1, automations, runs}`; до 100 запусков на автоматизацию, вывод усекается до 4000 символов); при повреждении файл переименовывается в `.corrupt-<ts>` и запускается пустым |
| `<profile>/logs/kernel.log` | OmpBuddy | Лог stderr ядра, только дополняется |
| `<profile>/omp/` | omp | `PI_CONFIG_ROOT` |
| `<profile>/omp/agent/` | omp | `PI_CODING_AGENT_DIR` |
| `<profile>/omp/agent/models.yml` | Генерируется OmpBuddy | Пользовательские провайдеры моделей, см. раздел 6.1 |
| `<profile>/omp/agent/config.yml` | omp | Настройки omp, см. раздел 6.2 |
| `<profile>/omp/agent/mcp.json` | Пользователь/omp | Серверы MCP (`mcpServers` плюс переопределения `disabledServers`/`enabledServers`), см. раздел 6.3 |
| `<profile>/omp/agent/agents/*.md` | Пользователь/omp | Материализованные определения субагентов/экспертов, см. раздел 6.4 |
| `<profile>/omp/agent/skills/` | Пользователь/omp | Каталоги навыков, см. раздел 6.4 |
| `<profile>/omp/agent/experts/<id>/` | OmpBuddy | Каноническая копия пакета эксперта (`plugin.json`, агенты, ресурсы, навыки), см. раздел 6.4 |
| `<profile>/omp/agent/.ompbuddy-tmp/` | OmpBuddy | Каталог транзакций установки возможностей: записывает `journal.json` перед каждым переименованием, при успехе записывает маркер `committed`, затем очищается; при запуске откатывает незавершённые транзакции из журнала и удаляет остатки |
| `<profile>/capabilities.json` | OmpBuddy | Метаданные отображения возможностей (поля отображения экспертов, `ownedSkills`, описания коннекторов и подсказки по авторизации); при повреждении игнорируется и создаётся заново |
| `<profile>/capability-assets/` | OmpBuddy | Аватары экспертов (≤512 KiB, возвращаются по IPC как data URL) |
| `<profile>/capability-packages/` | OmpBuddy | Копии импортированных пакетов плагинов-коннекторов (для относительных команд и разрешения `${PLUGIN_ROOT}`) |
| `<profile>/capability-data/<id>/` | OmpBuddy | Каталог данных `${PLUGIN_DATA}` коннектора |
| `<profile>/omp/agent/sessions/**/*.jsonl` | omp | Записи сессий (OmpBuddy только сканирует их в режиме чтения и перезаписывает заголовки) |
| `<profile>/{Cache,Local Storage,IndexedDB,...}` | Electron | Хранилище рендерера; `userData` и `sessionData` оба указывают на `<profile>` |
| `%LOCALAPPDATA%\<profile>\worktrees\` | OmpBuddy | Worktree задач Git (не синхронизируются с roaming-настройками) |
| `%USERPROFILE%\<profile>\workspaces\` | OmpBuddy | Рабочая область по умолчанию и корень для новых групп |

`<profile>` — это `OmpBuddy` в prod и `OmpBuddy-debug` в debug.

Старое расположение: если `<profile>/worktrees` существует, он не переносится автоматически; старые сессии по-прежнему можно открыть по абсолютному пути, но они не включаются в список массовой очистки под новым корнем worktree, а страница диагностики сообщает предупреждение.

Рабочая область по умолчанию: `<workspaceRoot>` (`~/OmpBuddy/workspaces` в prod, `~/OmpBuddy-debug/workspaces` в debug). Когда `defaultWorkspace` из `settings.json` совпадает с управляемой рабочей областью по умолчанию, каталог создаётся при запуске; рабочие области, выбранные пользователем, автоматически не создаются.

## 3. Переменные окружения

### 3.1 Переменные приложения (только неупакованные сборки)

| Переменная | По умолчанию | Описание |
| --- | --- | --- |
| `OB_HOME` | — | Абсолютный путь. Переопределяет все каталоги среды выполнения: `<OB_HOME>` становится userData, а внутри него находятся `omp/`, `logs/`, `worktrees/` и `workspaces/`. Относительные пути игнорируются с предупреждением |
| `OB_DEFAULT_CWD` | `<workspaceRoot>` | Абсолютный путь; переопределяет рабочую область по умолчанию. Относительные пути игнорируются с предупреждением |
| `OB_BUN` | `<repo>/vendor/runtime/bun/bun.exe` (в Windows при отсутствии используется `vendor/runtime/bun/downloads/<platform>-<arch>/bun.exe`) | Переопределяет исполняемый файл Bun для неупакованных сборок |
| `OB_OMP_CLI` | `<repo>/vendor/oh-my-pi/packages/coding-agent/src/cli.ts` | Переопределяет точку входа omp CLI для неупакованных сборок |
| `OB_DEV_URL` | — | URL сервера разработки; учитывается только когда `OB_DEV=1` и URL использует `http:` с loopback-хостом (`localhost`, `127.0.0.1` или `[::1]`) |
| `OB_DEV` | — | Внедряется как `1` скриптом `scripts/dev.mjs`; без него `OB_DEV_URL` игнорируется |

Системное окружение, читаемое приложением: `APPDATA` (через `app.getPath("appData")`), `LOCALAPPDATA` (корень worktree; при отсутствии или относительном пути откатывается к `<profile>/worktrees`) и `USERPROFILE` (через `os.homedir()`). Переменные `OB_*` никогда не передаются дочерним процессам ядра.

### 3.2 Окружение скриптов сборки

| Переменная | Значение | Описание |
| --- | --- | --- |
| `OB_BUILD_VARIANT` | `debug` / `prod` | Передаётся `scripts/build.mjs` в Vite для выбора `out/<variant>/renderer`; не связан с Vite `mode` (всегда производственная семантика) |
| `ELECTRON_GET_USE_PROXY` | любое | Не настройка приложения; используется упаковщиком Electron для загрузки контрольных сумм в условиях ограниченной сети (вместе с `HTTPS_PROXY`) |

### 3.3 Окружение дочернего процесса ядра (`buildKernelEnv`)

Порядок сборки:

1. Копируется окружение процесса хоста и удаляются все `OB_*`, `PI_*`, `OMP_*`, а также `ELECTRON_RUN_AS_NODE` и `NODE_OPTIONS`;
2. Устанавливаются `NO_COLOR=1` и `FORCE_COLOR=0`;
3. Объединяется поле `env` из `settings.json` (допустимые ключи: `^[A-Za-z_][A-Za-z0-9_]*$`; `OB_*` и зарезервированные ключи отбрасываются; пустые значения не сохраняются; значения сохраняются дословно без обрезки);
4. Принудительно задаются переменные изоляции.

Зарезервированные ключи (удаляются из окружения хоста, отклоняются при сохранении `settings.json` и в итоге перезаписываются для ядра):

| Ключ | Значение |
| --- | --- |
| `PI_CONFIG_ROOT` | `<profile>/omp` |
| `PI_CODING_AGENT_DIR` | `<profile>/omp/agent` |
| `PI_NO_PTY` | `1` |
| `PI_CONFIG_DIR` | Не задана (предотвращает изменение стандартного имени каталога конфигурации omp) |
| `PI_PROFILE` / `OMP_PROFILE` | Не заданы (не дают omp переключиться на `<PI_CONFIG_ROOT>/profiles/<name>`, что нарушило бы предполагаемое расположение каталога агента) |
| `NODE_OPTIONS` / `ELECTRON_RUN_AS_NODE` | Не заданы (предотвращает внедрение параметров среды выполнения) |

Те же правила окружения применяются к дочерним процессам ядра и вспомогательному процессу настроек omp (`settings-helper`).

## 4. Аргументы запуска ядра (фиксированная конфигурация)

`bun <omp-cli> --mode rpc-ui [--model <defaultModel>] [--approval-mode <approvalMode>]`, с абсолютным путём рабочей области в качестве рабочего каталога и `windowsHide: true`.

- Протокол: omp JSONL RPC v2 (пересборка `rpc_chunk`, ограниченная объявленным в ready-кадре `maxReassembledFrameBytes`, по умолчанию 64 MiB).
- Таймауты: запуск ядра 90 с; обычные RPC-запросы 60 с; IPC-запросы 90 с; `get_available_models` 120 с; вспомогательный процесс настроек omp 60 с.
- Значения `--approval-mode`: `yolo` (полный доступ), `write` (разрешения по умолчанию), `always-ask` (спрашивать перед записью и командами), `always-ask-cached` (запомненные подтверждения). Отсутствующие или недействительные значения по умолчанию становятся `write`. Изменение `settings.json.approvalMode` также записывает omp `tools.approvalMode`, а при запуске заполняется отсутствующее или несогласованное глобальное значение; чтение настроек omp не имеет побочных эффектов записи.
- Один процесс ядра на рабочую область; ключи ядра на win32 нормализуются к нижнему регистру путей.

## 5. Файлы конфигурации OmpBuddy

Все записи атомарны: записывается уникальный временный файл, выполняется `fsync`, затем переименование; при сбое целевой файл при необходимости перезаписывается напрямую. `settings.json` дополнительно поддерживает `.bak` (по возможности). Если запись `settings.json` или `models.yml` завершается неудачей, `settings.json` откатывается и возвращается ошибка. Если и основной файл, и `.bak` повреждены, основной файл сохраняется как `settings.json.corrupt-*`, используются значения по умолчанию, а страница настроек показывает `appInfo.settingsRecoveryWarning`.

### 5.1 `<profile>/settings.json`

| Поле | Тип | По умолчанию/правила |
| --- | --- | --- |
| `version` | `1` | Фиксировано на 1 |
| `language` | `"zh-CN" \| "zh-TW" \| "en" \| "ja" \| "ko" \| "ru" \| "ar"` | Язык интерфейса. Недействительные значения отбрасываются и используется системная локаль; файлы настроек, созданные до появления этого ключа, сохраняют `zh-CN` |
| `theme` | `string` | Одно из `light`, `dark`, `system`, `bamboo-mist`, `warm-paper`, `sea-salt`, `deep-sea`; недействительные значения нормализуются к `light` |
| `workspaces` | `string[]` | Только обрезанные абсолютные пути; на Windows дедупликация без учёта регистра; при пустом значении по умолчанию используется рабочая область по умолчанию |
| `workspaceNames` | `Record<string,string>` | Ключи — зарегистрированные пути рабочих областей (разрешённые), значения — непустые обрезанные отображаемые имена; недействительные записи отбрасываются |
| `pinnedItems` | `{kind:"session"\|"group", id:string}[]` | Идентификаторы групп разрешаются в абсолютные пути и должны существовать в `workspaces`; дедупликация по `kind+id` (идентификаторы групп без учёта регистра) |
| `groupSortMode` | `"updatedAt" \| "manual"` | Любое значение, кроме `manual`, становится `updatedAt` |
| `groupOrder` | `string[]` | Сохраняются только зарегистрированные рабочие области; невключённые рабочие области добавляются в порядке `workspaces` |
| `defaultWorkspace` | `string?` | Разрешённый абсолютный путь; сопоставляется без учёта регистра на Windows; при отсутствии или отсутствии в реестре по умолчанию становится `workspaces[0]` |
| `defaultModel` | `string?` | Только для обратной совместимости: один раз при запуске переносится в `modelRoles.default` из `<agentDir>/config.yml`, затем очищается; ядро больше не получает `--model` из этого поля |
| `approvalMode` | `"yolo" \| "write" \| "always-ask" \| "always-ask-cached"` | По умолчанию `write`; недействительные значения откатываются к `write`; передаётся как `--approval-mode` |
| `thinkingLevel` | `string?` | Допустимые значения: `off`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max`, `persistent`, `inherit`; `auto` трактуется как незаданное |
| `providers` | `CustomProvider[]` | См. раздел 5.2 |
| `env` | `Record<string,string>` | Пользовательские переменные окружения; зарезервированные ключи отклоняются при сохранении (раздел 3.3); `OB_*` отбрасываются при внедрении в ядро |

### 5.2 `providers[]` (`CustomProvider`)

| Поле | Тип | По умолчанию/правила |
| --- | --- | --- |
| `id` | `string` | Обязательно; проверяется при сохранении по `^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$` и должно быть уникальным без учёта регистра; может совпадать с идентификатором встроенного провайдера для переопределения его конфигурации |
| `name` | `string?` | Только отображаемая метка OmpBuddy; не записывается в `models.yml` |
| `api` | `string?` | По умолчанию `openai-completions` при определении моделей или `type`; опускается для записей, только переопределяющих конфигурацию |
| `type` | `string?` | Тип нативной конечной точки провайдера (движок обслуживания, например `ollama` или `lm-studio`) |
| `baseUrl` | `string?` | Обязателен при определении `models`; необязателен для записей, только переопределяющих конфигурацию |
| `apiKey` | `string?` | Нативное значение `apiKey`: литерал, имя переменной окружения (совпадение всей строки, разрешается omp во время выполнения) или `!command` |
| `auth` | `"apiKey" \| "none" \| "oauth"`? | Нативное `auth`; `none` не требует ключа |
| `headers` | `Record<string,string>`? | Нативные `headers` |
| `discovery` | `{type, timeoutMs?, injectV1?, advertisedReasoning?}`? | Нативное `discovery` (перечисление типов соответствует схеме omp) |
| `modelOverrides` / `compat` / `extra` | `object?` | Нативные поля, передаваемые как есть (`extra` содержит другие поля ProviderConfig) |
| `models` | `CustomModelConfig[]` | Может быть пустым (полагается на discovery или переопределение конфигурации) |

`CustomModelConfig`: `id`, `name` (по умолчанию `id`), `reasoning` (по умолчанию `true`), `input` (`text|image|audio|video`, по умолчанию `["text","image"]`), `contextWindow` (по умолчанию `128000`), `maxTokens` (по умолчанию `16384`), `cost`, `compat`, `imageCountBudget`, `kind`, `extra` (другие нативные поля модели, передаваемые как есть). При сохранении `id` модели должен быть непустым, не содержать пробельных символов и быть уникальным в пределах провайдера.

До нормализации `settings:save` запускает `validateSettingsInput`: отклоняет недействительные/дублирующиеся идентификаторы провайдеров, недействительные/дублирующиеся идентификаторы моделей, неподдерживаемые уровни размышления и недействительные или зарезервированные имена переменных окружения. Затем кандидаты `providers` и `env` проверяются нативным `omp models --json` (см. `electron/omp/models.ts`).

### 5.3 `<agentDir>/models.yml` (генерируемый файл)

Отрисовывается из `settings.json.providers` и перезаписывается при каждом сохранении настроек и запуске; удаляется, когда провайдеров нет. Комментарий в заголовке сообщает, что файл сгенерирован OmpBuddy и ручные правки будут перезаписаны. Строки YAML используют экранирование двойными кавычками JSON. Структура:

```yaml
providers:
  "<provider.id>":
    type: "<type>"            # optional
    baseUrl: "<baseUrl>"
    api: "openai-completions"
    apiKey: "DEEPSEEK_API_KEY" # literal / env var name / !command
    auth: "none"               # apiKey | none | oauth (optional)
    headers: {"X-Title":"OmpBuddy"}
    discovery: {"type":"ollama"}   # optional
    compat: {...}
    modelOverrides: {...}
    models:                    # optional (discovery / override entries)
      - id: "<id>"
        name: "<name>"
        reasoning: true|false
        input: ["text","image"]
        contextWindow: 128000
        maxTokens: 16384
```

Перед сохранением основной процесс отрисовывает кандидатов `providers` во временный `PI_CODING_AGENT_DIR`, запускает нативный `omp models --json` с кандидатом `env` и блокирует сохранение, если появляются предупреждения вроде `models.yml validation failed`. Перед изменениями моделей/окружения предыдущая конфигурация записывается в `<profile>/last-good.json` и резервируется в `<profile>/backups/models/` (хранится 10 копий). Если запуск ядра завершается ошибкой, указывающей на models.yml/конфигурацию провайдера, OmpBuddy откатывается сначала с помощью снимка в памяти, а иначе — `last-good.json` (ошибки `config.yml` не приводят к откату настроек); успешный запуск ядра очищает `last-good.json`. Состояние включения/отключения провайдеров и настройки omp вместе проверяются через `omp-settings:validate` перед фиксацией в `disabledProviders` из `config.yml`; модель по умолчанию записывается в `modelRoles.default` через единственное действие вспомогательного процесса `model-role`, вызывающее omp `setModelRole`. Тесты подключения моделей используют черновые `providers`, `env`, текущую рабочую область и выбранный режим учётных данных.

### 5.4 `<profile>/session-status.json`

```json
{
  "version": 1,
  "sessions": {
    "<sessionId>": { "status": "working|completed|failed|pending|planning", "updatedAt": 0, "reason": "…" }
  }
}
```

При загрузке оставшиеся статусы `working` / `pending` / `planning` перезаписываются на `failed` с `reason: "interrupted"`. Отсутствующий или повреждённый файл начинает с пустого состояния.

### 5.5 `<profile>/sessions-meta.json`

`Record<sessionId, SessionMetaEntry>`:

| Поле | Описание |
| --- | --- |
| `sessionId` | Первичный ключ (непустая обрезанная строка) |
| `groupCwd` | Абсолютный путь к группе рабочей области, которой принадлежит задача; пустая строка явно удаляет её из группы |
| `worktree` | Необязательно: `{ path, branch, baseBranch, repoCwd, baseRef? }`; все пути используют `path.resolve` |
| `createdAt` | Временная метка в миллисекундах |

Читает старый файл `<profile>/session-worktrees.json` для совместимости только тогда, когда `sessions-meta.json` отсутствует или повреждён. Записи сериализуются (очередь внутри процесса) и заменяются атомарно.

### 5.6 Логи

`<profile>/logs/kernel.log`: stderr ядра, только дополняется (stdout содержит протокол RPC и никогда не записывается на диск).

## 6. Конфигурация встроенного ядра omp

Конфигурация omp находится в `<profile>/omp/agent` (никогда в `~/.omp`). OmpBuddy патчит один вендоренный файл omp: `getBaseConfigRoot()` в `vendor/oh-my-pi/packages/utils/src/dirs.ts` учитывает абсолютный `PI_CONFIG_ROOT`.

### 6.1 `models.yml`

См. раздел 5.3; загружается через собственный загрузчик конфигурации моделей omp.

### 6.2 `config.yml`

Нативная конфигурация omp, управляемая реестром настроек omp, охватывающая каждый ключ, поддерживаемый `omp config list/get/set/reset` (раздел настроек omp в диалоге группирует их по категориям appearance/model/interaction/context/memory/files/terminal/tools/tasks/providers/advanced).

- Точка входа чтения/записи: диалог «Настройки → Настройки omp»; OmpBuddy использует `settings-helper`, чтобы вызвать реестр omp для проверки, нормализации, сброса и маскирования секретов.
- Матрица ролей моделей и переключатель Advisor: диалог «Настройки → Модели и ключи» читает и записывает `modelRoles` и `advisor.enabled` из `config.yml` напрямую (новых полей хранения в OmpBuddy нет; строка `default` по-прежнему проходит через `onSaveDefaultModel`).
- Ключ двунаправленной синхронизации: `tools.approvalMode` ↔ `settings.json.approvalMode` (синхронизируется при сохранении настроек/применении настроек omp, исправляется при запуске, если отсутствует или несогласован; чтение списка не пишет на диск).
- Перед сохранением действие `validate` у `settings-helper` проверяет каждый ожидающий ключ в памяти (без записи, без возврата полного снимка), затем атомарно записывает пакет.
- Строки показывают различия между `effective` и глобальными значениями, а также подсказки о переопределениях проекта/окружения.
- Изменения заставляют ядро перезагружаться/перезапускаться по мере необходимости (ключи, требующие перезапуска, такие как `tools.approvalMode`, перезапускаются OmpBuddy; роли моделей и Advisor перезагружаются через наблюдатель конфигурации).

### 6.3 `mcp.json` и коннекторы

```json
{
  "$schema": "… (optional)",
  "mcpServers": {
    "<name>": {
      "type": "stdio | http | sse",
      "command": "…", "args": ["…"], "cwd": "…", "env": { "KEY": "VALUE" },
      "url": "…", "headers": { "KEY": "VALUE" },
      "enabled": true
    }
  },
  "disabledServers": ["…"],
  "enabledServers": ["…"]
}
```

Расположен в `<agentDir>/mcp.json`. Эффективное включение подчиняется правилам omp: `disabledServers` всегда имеет приоритет; `enabledServers` может переопределить `enabled:false` отдельной записи. Когда центр возможностей записывает этот файл:

- Проверка имени соответствует omp: `^[a-zA-Z0-9_.:-]+(?: [a-zA-Z0-9_.:-]+)*$`, ≤100 символов; stdio требует `command`, http/sse требуют `url`, а `command` и `url` не должны быть заданы одновременно.
- Включение/отключение обновляет как поле `enabled` записи, так и `disabledServers`/`enabledServers`, сохраняя неизвестные поля, другие серверы и `$schema`.
- `env`/`headers` хранятся в открытом виде; интерфейс перечисляет только ключи, никогда не значения.
- Импортированные коннекторы (обычный `mcp.json`, папка или пакет плагина-коннектора WorkBuddy) начинают с `enabled:false` и не добавляются в `enabledServers`; пользователь должен подтвердить их включение. Относительные `command`/`cwd` пакета плагина разрешаются в `<profile>/capability-packages/connector-<id>/`, `${PLUGIN_ROOT}`/`${PLUGIN_DATA}` раскрываются соответствующим образом, а `skills/` устанавливается в `<agentDir>/skills/` с записью владения.
- Изменения коннектора перезапускают ядро; если задача выполняется, оно перезапускается после её завершения, либо пользователь может нажать «Перезапустить ядро для применения» в центре возможностей.
- Редактирование коннектора перезаписывает только поля, принадлежащие форме (`type/command/args/cwd/env/url/headers/enabled`); другие неизвестные поля записи (например, `timeout`) и неизвестные поля верхнего уровня сохраняются.
- Проверка работоспособности: `mcp-test` использует отдельный вспомогательный процесс Bun, чтобы подключиться с текущей конфигурацией и получить список инструментов (таймаут 45 с), возвращая структурированные результаты успеха/сбоя/требуемой авторизации. Он не отражает живое состояние ядра. Перед первым stdio-тестом интерфейс показывает точную команду/аргументы/рабочий каталог/ключи переменных окружения и требует подтверждения; после изменения конфигурации подтверждение требуется снова.

### 6.4 `agents/*.md`, `skills/` и пакеты экспертов

- `<agentDir>/agents/*.md`: определения субагентов/экспертов omp (frontmatter `name`/`description`, полная схема omp). Центр возможностей показывает только записи, фактически обнаруженные omp; записи из встроенных/проектных/внешних каталогов помечаются как доступные только для чтения и их можно только включать или отключать.
- `<agentDir>/skills/<slug>/SKILL.md`: каталог навыка, загружаемый нативным провайдером omp; frontmatter должен содержать как минимум `name` и `description`, а вспомогательный процесс Bun проверяет его парсером omp перед сохранением или импортом.
- Импорт экспертов поддерживает: один файл `.md`, папку/ZIP, содержащую `.codebuddy-plugin/plugin.json` (или `plugin.json`), либо папку/ZIP, содержащую ровно один файл `.md`. Команды экспертов `members` и многоагентные пакеты отклоняются с `UNSUPPORTED:`.
- Каноническая копия пакета эксперта хранится в `<agentDir>/experts/<id>/`; определение агента материализуется в `<agentDir>/agents/<name>.md`, а относительные пути в его теле, существующие в пакете (например, `assets/guide.md`), переписываются в абсолютные пути установки (переменные `${OMP_PLUGIN_ROOT}`/`${CLAUDE_PLUGIN_ROOT}`/`${PLUGIN_ROOT}`/`${PLUGIN_DATA}` также раскрываются); `skills/` пакета устанавливается в `<agentDir>/skills/` и записывается в `ownedSkills` из `capabilities.json`. Удаление эксперта удаляет материализованный файл, копию пакета и принадлежащие ему навыки, не на которые ссылается другой эксперт/коннектор.
- Переключатели: отключение навыка добавляет `skill:<name>` в `disabledExtensions` (и удаляет его из `enabledExtensions`); «только ручной вызов» записывает `skills.manualSkills`; отключение эксперта записывает `task.disabledAgents`. Всё это проходит через вспомогательный процесс настроек omp для чтения/записи `<agentDir>/config.yml`; наблюдатель настроек ядра перезагружает конфигурацию, а сессии обновляют навыки/агентов через `/reload`.
- Центр возможностей использует `fs.watch` для `skills/`, `agents/`, `experts/`, `mcp.json` и `capabilities.json` (задержка 300 мс), чтобы отправлять `ompbuddy:capabilities:changed` и обновлять список после внешних изменений.
- Все установки/удаления каталогов проходят через транзакции в `<agentDir>/.ompbuddy-tmp/`: проверка в промежуточной области того же тома, резервное копирование цели, переименование для фиксации, откат в обратном порядке при сбое; каждое переименование добавляет сопоставления цель/резервная копия в `journal.json` транзакции, при успехе записывается маркер `committed`, а при запуске `recoverCapabilityTransactions` откатывает непомеченные транзакции (удаляя частичный результат и восстанавливая резервные копии) и удаляет остатки зафиксированных транзакций. Идентификатор каталога пакета эксперта, принадлежащий другому эксперту, никогда не перезаписывается; подтверждение перезаписи для того же id с переименованным агентом переносит и удаляет старого эксперта/принадлежащие ему навыки; перезапись плагина-коннектора удаляет принадлежащие навыки, отброшенные новым пакетом, и старый пакет плагина. Импорт ZIP ограничен 2000 записями / 20 MiB на файл / 100 MiB всего и отклоняет `..`, абсолютные пути, буквы дисков, символические ссылки и зашифрованные записи; зависимость ZIP объявлена как `yauzl`.

### 6.5 `<profile>/capabilities.json`

```json
{
  "version": 1,
  "skills": { "<name>": { "source": "imported|local|expert:<id>|connector:<id>", "installedAt": 0, "updatedAt": 0 } },
  "experts": {
    "<agentName>": {
      "id": "<package dir>", "packageDir": "<id>", "agentFile": "agents/x.md",
      "displayName": "…", "profession": "…", "quickPrompts": ["…"], "defaultInitPrompt": "…",
      "avatar": "…", "version": "…", "source": "local|imported", "installedAt": 0,
      "ownedSkills": ["…"]
    }
  },
  "connectors": {
    "<serverName>": { "description": "…", "source": "custom|imported|plugin", "ownedSkills": ["…"], "authNote": "…" }
  }
}
```

Только метаданные отображения и владения; это не источник истины для включения (он находится в `config.yml` / `mcp.json`). При повреждении списки всё ещё можно восстановить с диска; изменения сохраняются с помощью транзакций/атомарной замены.

### 6.6 `sessions/**/*.jsonl`

Файлы сессий omp в `<agentDir>/sessions`, глубина ≤3. При сканировании OmpBuddy:

- Разбирает только первые 64 KiB и последние 64 KiB, чтобы определить заголовок/время/рабочую область; пустые сессии скрываются;
- Переименовывает, перезаписывая строку заголовка: слот заголовка в первой строке фиксирован на 256 байт (дополняется пробелами), а поле `title` в строках `session`/`title` также обновляется с сохранением длины строки; замена выполняется атомарно через временный файл;
- Работает только с файлами в `<agentDir>/sessions`.

## 7. Конфигурация рабочих областей и worktree

| Элемент | Правило |
| --- | --- |
| Рабочая область по умолчанию | `OB_DEFAULT_CWD` (неупакованная сборка и абсолютный путь), иначе `<workspaceRoot>` |
| Новая группа | Создаёт `<workspaceRoot>/<name>` и добавляет её в `workspaces`; имена не могут содержать `\ / : * ? " < > |`, превышать 255 символов, быть `.`/`..` или использовать зарезервированные имена устройств Windows (`con`/`prn`/`aux`/`nul`/`com1-9`/`lpt1-9`); результат должен оставаться внутри `<workspaceRoot>`; на Windows дубликаты определяются без учёта регистра, а существующие зарегистрированные пути переиспользуются |
| Пути рабочих областей | Только обрезанные абсолютные пути при сохранении и загрузке; на Windows `defaultWorkspace`/`workspaceNames`/`groupOrder`/`pinnedItems` и `workspaces` сопоставляются без учёта регистра |
| Корень worktree | Windows: `%LOCALAPPDATA%\<profile>\worktrees` (`LOCALAPPDATA` отсутствует/не абсолютен → откат к `<profile>/worktrees`); macOS/Linux: `<userData>/worktrees` |
| Путь worktree | `<worktreeRoot>/<repo dir name>/<base branch slug>-<8 random hex>` |
| Префикс ветки задачи | `workbuddy/`; имя ветки задачи `workbuddy/<slug>-<uid>`; ветки задач нельзя использовать в качестве базовой ветки; только OmpBuddy очищает ветки задач |
| Базовая ветка | Должна быть `HEAD`, `refs/heads/*` или `refs/remotes/*` и разрешаться в коммит |
| Массовая очистка | Очищает только worktree внутри корня, на ветках `workbuddy/`, не используемые, без незакоммиченных изменений, без неотправленных коммитов, не заблокированные, с существующим каталогом и соответствующие требованию по возрасту; возраст вычисляется по времени изменения каталога worktree |

## 8. Конфигурация сборки

### 8.1 Раскладка артефактов варианта

```text
out/debug/{package.json, variant.json, electron/*.js(+.map), renderer/…}   # source maps, unminified renderer
out/prod/{package.json, variant.json, electron/*.js, renderer/…}          # minified renderer
release/OmpBuddy-<platform>-<arch>/                                         # host-platform prod package (win32/darwin/linux)
```

Вариант `package.json`: `{ name: "ompbuddy", productName: "OmpBuddy", version, description, main: "electron/main.js" }`; `variant.json`: `{"variant":"<variant>"}`.

### 8.2 npm-скрипты

| Команда | Поведение |
| --- | --- |
| `npm run dev` | Компилирует `out/debug/electron` → сервер разработки Vite (порт 5273) → `electron out/debug`, внедряя `OB_DEV_URL` + `OB_DEV=1` |
| `npm run build:debug` / `build:prod` | `scripts/build.mjs <variant>`: tsc (debug с `--sourceMap`) + сборка Vite (`OB_BUILD_VARIANT`) |
| `npm run build` | То же, что `build:prod` |
| `npm run typecheck` | `tsc -p tsconfig.json --noEmit` + `tsc -p tsconfig.electron.json --noEmit` |
| `npm run start` | `electron out/debug` (вариант читается из `out/debug/variant.json`) |
| `npm run start:prod` | Запускает `out/prod`; **требует, чтобы `OB_HOME` был абсолютным путём**, иначе отказывается запускаться |
| `npm test` | Компилирует debug electron → `node --test tests/*.test.cjs` |
| `npm run package` | `build:prod` → `@electron/packager` упаковывает `out/prod` для платформы/архитектуры хоста → копирует Bun хоста, нативный аддон и вендоренный omp → `release/` (macOS добавляет подпись ad-hoc) |
| `npm run vendor:install` | Скачивает среду выполнения Bun хоста и нативный аддон `pi_natives` из npm, если они отсутствуют, затем запускает `install --frozen-lockfile` с встроенным Bun для установки `vendor/oh-my-pi/node_modules` |

### 8.3 Vite (`vite.config.mts`)

- `base: "./"`, `root: "."`; сервер разработки: `port: 5273`, `strictPort: true`;
- `build.target: "chrome138"`; вывод `out/<variant>/renderer`, `emptyOutDir: true`;
- debug: `sourcemap: true`, `minify: false`; prod: `sourcemap: false`, `minify: "esbuild"`;
- Внедрение CSP `<meta>` во время сборки (`apply: "build"`):
  `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; font-src 'self' data:`

### 8.4 TypeScript

- `tsconfig.json`: рендерер (React JSX, ESM, разрешение bundler, strict).
- `tsconfig.electron.json`: основной процесс Electron (CommonJS, `moduleResolution: Node`, `rootDir: electron`, без фиксированного `outDir` — передаётся скриптом сборки как `out/<variant>/electron`, strict, типы `node`).

### 8.5 Упаковка (`scripts/package.mjs`)

| Элемент | Значение |
| --- | --- |
| Исходный каталог | `out/prod` (отказывается, если отсутствует `electron/main.js` или `renderer/index.html`) |
| Вывод | `release/OmpBuddy-<platform>-<arch>/`; Windows `OmpBuddy.exe`, macOS `OmpBuddy.app`, Linux `OmpBuddy` |
| Метаданные | `name: OmpBuddy`, `executableName: OmpBuddy`, `appBundleId: com.ompbuddy.app`; Windows также задаёт `ProductName`/`FileDescription`/`CompanyName`/`InternalName` |
| Иконки | Windows `brand/icon.ico` и macOS `brand/icon.icns` встраиваются в приложение; Linux и Windows предоставляют `icon-512.png` / `icon.ico` через `extraResource` во время выполнения; `BrowserWindow.icon` читает `brand/` напрямую в режиме разработки |
| Платформа/архитектура | Платформа/архитектура хоста (`win32`/`darwin`/`linux` × `x64`/`arm64`), `asar: false`, `prune: false`, `overwrite: true` |
| Версия Electron | Читается из `devDependencies.electron` корневого `package.json` (сейчас `37.10.3`) |
| Fuses | `RunAsNode=false`, `EnableNodeOptionsEnvironmentVariable=false`, `EnableNodeCliInspectArguments=false` |
| Встроенные ресурсы | `resources/bun(.exe)` + `resources/pi_natives.<platform>-<arch>.node` + зависимости среды выполнения (node-pty, koffi, node-screenshots и платформенные пакеты, yauzl) + платформенные иконки (Windows `icon.ico`, Linux `icon-512.png`); `vendor/oh-my-pi` → `resources/oh-my-pi` (копия с разыменованием ссылок, пропускающая `tests`/`test`/`__tests__`/`site`/`bench`/`.github`/`docs`/`.git` и `pi_natives.*.node`); ресурсы macOS находятся в `OmpBuddy.app/Contents/Resources` |

Расположение ресурсов в упакованном приложении: ядро использует `resources/bun(.exe)` + `resources/oh-my-pi/packages/coding-agent/src/cli.ts` (нативный аддон находится рядом с Bun, чтобы загрузчик omp мог найти его через кандидата execDir); рендерер — `resources/app/renderer/index.html` (список разрешённых для навигации путей допускает только этот файл и его варианты с хешем/параметрами).

### 8.6 Предварительные требования уровня репозитория (`scripts/vendor.mjs` и `.gitattributes`)

- Node.js `>= 22.12.0` (`package.json.engines`).
- Git LFS отслеживает `vendor/runtime/bun/bun.exe` (Bun 1.5.0) и `vendor/oh-my-pi/packages/natives/native/pi_natives.win32-x64.node`; на не-Windows или когда они отсутствуют/всё ещё являются указателем LFS, `npm run vendor:install` скачивает их из npm через `npm pack @oven/bun-*` / `@oh-my-pi/pi-natives-<platform>-<arch>`: Windows записывает Bun в `vendor/runtime/bun/downloads/<platform>-<arch>/` (не перезаписывая файлы, отслеживаемые LFS), другие платформы записывают в `vendor/runtime/bun/`; загрузки записываются во временный файл и атомарно переименовываются.
- `vendor/oh-my-pi/node_modules` должен существовать (`npm run vendor:install`).
- `.gitignore`: `node_modules/`, `out/`, `.tmp/`, `release/`, `*.log`, `vendor/runtime/bun/bun`, `vendor/runtime/bun/pi_natives.*.node`, `vendor/runtime/bun/downloads/`.
- CI (`.github/workflows/ci.yml`): PR/push запускает Linux + Windows (typecheck/test/package); macOS запускается только для тегов `v*` или ручного `workflow_dispatch`; артефакты архивируются как `tar.gz` перед загрузкой для сохранения Unix-разрешений и символических ссылок.
- Известные версии: Electron `37.10.3`, TypeScript `5.7.x`, Vite `6.x`, встроенный omp `19.8.16`.

## 9. Константы безопасности и среды выполнения

| Элемент | Конфигурация |
| --- | --- |
| Окно | `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `preload: electron/preload.js`, пользовательская строка заголовка (`titleBarStyle: "hidden"`; Windows/Linux используют `titleBarOverlay` высотой 30 px, macOS использует системные кнопки управления окном с ролевыми меню для Cmd+C/V/Q/W) |
| Навигация | Блокирует `will-navigate`/`will-redirect` на URL вне белого списка; `setWindowOpenHandler` всегда запрещает; в dev разрешён только origin сервера разработки |
| Открытие пути | `openPath` разрешает только каталоги и безопасные расширения: `.html .htm .txt .md .json .log .png .jpg .jpeg .gif .webp .pdf` |
| Внешние ссылки | `openExternal` разрешает только `http(s)://` |
| Единственный экземпляр | `app.requestSingleInstanceLock()` вызывается после `setPath("userData")`/`setPath("sessionData")`; профили debug и prod независимы и могут работать одновременно |
| Пороги диагностики | Память: использование ≥90% предупреждение, ≥98% сбой; свободный диск: <5 GiB предупреждение, <1 GiB сбой; каталог данных >5 GiB предупреждение |

## 10. Точки входа и приоритет

1. **Приоритет разрешения каталогов**: неупакованная сборка с абсолютным `OB_HOME` → корень `OB_HOME`; иначе `appData/<profile>` + `localAppData/<profile>/worktrees` + `homeDir/<profile>/workspaces`. Когда `LOCALAPPDATA` недоступна, worktrees откатываются к `<profile>/worktrees`.
2. **Приоритет рабочей области по умолчанию**: неупакованная сборка с абсолютным `OB_DEFAULT_CWD` → этот путь; иначе `<workspaceRoot>`; после проверки при запуске главным является `settings.defaultWorkspace`.
3. **Приоритет окружения ядра**: окружение процесса хоста (с удалёнными `OB_*`/`PI_*`/`OMP_*`) → `settings.json.env` (с удалёнными `OB_*` и зарезервированными ключами) → принудительные переменные изоляции.
4. **Точки входа интерфейса**: боковая панель → Центр возможностей (управление навыками/экспертами/коннекторами, импорт, создание/редактирование, проверка работоспособности, синхронизация каталогов и ядра); Настройки → Данные и каталоги (вариант/профиль среды выполнения, файлы конфигурации, `PI_CONFIG_ROOT`, `PI_CODING_AGENT_DIR`, userData, каталог worktrees, корень рабочей области по умолчанию); Настройки → Модели и ключи (провайдеры, env); Настройки → Разрешения (`approvalMode`); Настройки → Настройки omp (все ключи `config.yml`).
5. **Сброс**: закройте приложение и удалите соответствующий каталог `<profile>`, чтобы сбросить этот вариант (другой вариант и host omp не затрагиваются); удалите `out/`, чтобы пересобрать артефакты.