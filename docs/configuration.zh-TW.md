# OmpBuddy 設定參考

[← 返回 README](../README.zh-TW.md)

<p><a href="configuration.md">English</a> · <a href="configuration.zh-CN.md">简体中文</a> · <strong>繁體中文</strong> · <a href="configuration.ja.md">日本語</a> · <a href="configuration.ko.md">한국어</a> · <a href="configuration.ru.md">Русский</a> · <a href="configuration.ar.md">العربية</a></p>

本文件以英文為預設且為正式（canonical）版本。各語言翻譯可能落後於英文版。

本文件列出 OmpBuddy 使用的所有設定介面：目錄配置、環境變數、設定檔 schema、內嵌 omp 核心設定、工作區／工作樹規則，以及建置／封裝設定。`electron/paths.ts` 是路徑解析的真相來源。

## 1. 三個隔離的網域

| 網域 | 根目錄 | 備註 |
| --- | --- | --- |
| 主機 omp | `%USERPROFILE%\.omp`（`~/.omp`） | 從不讀取或寫入；核心行程透過 `PI_CONFIG_ROOT` 隔離 |
| OmpBuddy debug | `%APPDATA%\OmpBuddy-debug` + `%LOCALAPPDATA%\OmpBuddy-debug\worktrees` | `npm run dev`、`out/debug`、`npm start` |
| OmpBuddy prod | `%APPDATA%\OmpBuddy` + `%LOCALAPPDATA%\OmpBuddy\worktrees` | `out/prod` 與封裝建置；封裝模式一律為 prod |

變體解析（`resolveVariant`）：

1. `app.isPackaged === true` → `prod`；
2. 否則讀取 `<bundleDir>/variant.json`（`out/<variant>/variant.json`）；檔案缺少或無效時中止並回報錯誤。

封裝後的應用程式會忽略 `OB_HOME`、`OB_DEFAULT_CWD`、`OB_BUN`、`OB_OMP_CLI` 與 `OB_DEV_URL`，且一律使用真正的 prod 設定檔。

## 2. 目錄配置（每個設定檔內）

| 路徑 | 擁有者 | 內容 |
| --- | --- | --- |
| `<profile>/settings.json` | OmpBuddy | 主要設定，請參閱第 5 節 |
| `<profile>/settings.json.bak` | OmpBuddy | 上一次成功儲存的設定（讀取失敗時的最佳努力備援） |
| `<profile>/last-good.json` | OmpBuddy | 變更前最後一次可運作的模型／環境設定快照；核心成功啟動後清除，僅用於在重新啟動時回退未經驗證的儲存 |
| `<profile>/settings.json.corrupt-*` | OmpBuddy | 保留無法解析的主要檔案，避免預設值默默覆寫它 |
| `<profile>/session-status.json` | OmpBuddy | 工作階段執行狀態，請參閱第 5.4 節 |
| `<profile>/sessions-meta.json` | OmpBuddy | 工作階段分組與工作樹中繼資料，請參閱第 5.5 節 |
| `<profile>/automations.json` | OmpBuddy | 自動化定義與執行歷史（`{version:1, automations, runs}`；每個自動化最多保留 100 次執行，輸出截斷為 4000 個字元）；毀損時重新命名為 `.corrupt-<ts>` 並以空白狀態啟動 |
| `<profile>/logs/kernel.log` | OmpBuddy | 僅附加的核心 stderr 日誌 |
| `<profile>/omp/` | omp | `PI_CONFIG_ROOT` |
| `<profile>/omp/agent/` | omp | `PI_CODING_AGENT_DIR` |
| `<profile>/omp/agent/models.yml` | 由 OmpBuddy 產生 | 自訂模型供應商，請參閱第 6.1 節 |
| `<profile>/omp/agent/config.yml` | omp | omp 設定，請參閱第 6.2 節 |
| `<profile>/omp/agent/mcp.json` | 使用者／omp | MCP 伺服器（`mcpServers` 加上 `disabledServers`／`enabledServers` 覆寫），請參閱第 6.3 節 |
| `<profile>/omp/agent/agents/*.md` | 使用者／omp | 具體化的子代理／專家定義，請參閱第 6.4 節 |
| `<profile>/omp/agent/skills/` | 使用者／omp | 技能目錄，請參閱第 6.4 節 |
| `<profile>/omp/agent/experts/<id>/` | OmpBuddy | 正式專家套件副本（`plugin.json`、代理、資源、技能），請參閱第 6.4 節 |
| `<profile>/omp/agent/.ompbuddy-tmp/` | OmpBuddy | 能力安裝交易目錄：每次重新命名前寫入 `journal.json`，成功時寫入 `committed` 標記，然後清理；啟動時依日誌回退未完成的交易並移除殘留物 |
| `<profile>/capabilities.json` | OmpBuddy | 能力顯示中繼資料（專家顯示欄位、`ownedSkills`、連接器說明／驗證提示）；毀損時忽略並重新產生 |
| `<profile>/capability-assets/` | OmpBuddy | 專家頭像（≤512 KiB，透過 IPC 以 data URL 傳回） |
| `<profile>/capability-packages/` | OmpBuddy | 匯入的連接器外掛套件副本（用於相對命令與 `${PLUGIN_ROOT}` 解析） |
| `<profile>/capability-data/<id>/` | OmpBuddy | 連接器 `${PLUGIN_DATA}` 資料目錄 |
| `<profile>/omp/agent/sessions/**/*.jsonl` | omp | 工作階段記錄（OmpBuddy 僅以唯讀方式掃描並改寫標題） |
| `<profile>/{Cache,Local Storage,IndexedDB,...}` | Electron | 轉譯器儲存；`userData` 與 `sessionData` 皆指向 `<profile>` |
| `%LOCALAPPDATA%\<profile>\worktrees\` | OmpBuddy | Git 任務工作樹（不與漫遊設定同步） |
| `%USERPROFILE%\<profile>\workspaces\` | OmpBuddy | 預設工作區與新群組的根目錄 |

`<profile>` 在 prod 中為 `OmpBuddy`，在 debug 中為 `OmpBuddy-debug`。

舊版位置：若 `<profile>/worktrees` 存在，不會自動遷移；舊工作階段仍可透過絕對路徑開啟，但不會納入新工作樹根目錄下的大量清理清單，且診斷頁面會顯示警告。

預設工作區：`<workspaceRoot>`（prod 為 `~/OmpBuddy/workspaces`，debug 為 `~/OmpBuddy-debug/workspaces`）。當 `settings.json` 的 `defaultWorkspace` 等於受管理的預設工作區時，目錄會在啟動時建立；使用者選取的工作區不會自動建立。

## 3. 環境變數

### 3.1 應用程式變數（僅限未封裝建置）

| 變數 | 預設值 | 說明 |
| --- | --- | --- |
| `OB_HOME` | — | 絕對路徑。覆寫每個執行階段目錄：`<OB_HOME>` 成為 userData，其下包含 `omp/`、`logs/`、`worktrees/` 與 `workspaces/`。相對路徑會被忽略並顯示警告 |
| `OB_DEFAULT_CWD` | `<workspaceRoot>` | 絕對路徑；覆寫預設工作區。相對路徑會被忽略並顯示警告 |
| `OB_BUN` | `<repo>/vendor/runtime/bun/bun.exe`（缺少時 Windows 回退至 `vendor/runtime/bun/downloads/<platform>-<arch>/bun.exe`） | 覆寫未封裝建置所使用的 Bun 可執行檔 |
| `OB_OMP_CLI` | `<repo>/vendor/oh-my-pi/packages/coding-agent/src/cli.ts` | 覆寫未封裝建置所使用的 omp CLI 進入點 |
| `OB_DEV_URL` | — | 開發伺服器 URL；僅當 `OB_DEV=1` 且 URL 使用 `http:` 並指向迴送主機（`localhost`、`127.0.0.1` 或 `[::1]`）時才會採用 |
| `OB_DEV` | — | 由 `scripts/dev.mjs` 注入為 `1`；若無此變數，`OB_DEV_URL` 會被忽略 |

應用程式讀取的系統環境變數：`APPDATA`（透過 `app.getPath("appData")`）、`LOCALAPPDATA`（工作樹根目錄；缺少或為相對路徑時回退至 `<profile>/worktrees`），以及 `USERPROFILE`（透過 `os.homedir()`）。`OB_*` 變數永遠不會傳遞給核心子行程。

### 3.2 建置指令碼環境變數

| 變數 | 值 | 說明 |
| --- | --- | --- |
| `OB_BUILD_VARIANT` | `debug` / `prod` | 由 `scripts/build.mjs` 傳遞給 Vite，用於選取 `out/<variant>/renderer`；與 Vite 的 `mode` 脫鉤（一律採用正式環境語意） |
| `ELECTRON_GET_USE_PROXY` | 任意 | 非應用程式設定；當網路受限時，Electron 封裝用來擷取校驗碼（搭配 `HTTPS_PROXY`） |

### 3.3 核心子行程環境（`buildKernelEnv`）

建構順序：

1. 複製主機行程環境並移除所有 `OB_*`、`PI_*`、`OMP_*`，以及 `ELECTRON_RUN_AS_NODE` 與 `NODE_OPTIONS`；
2. 設定 `NO_COLOR=1` 與 `FORCE_COLOR=0`；
3. 合併 `settings.json` 中的 `env` 欄位（有效鍵：`^[A-Za-z_][A-Za-z0-9_]*$`；`OB_*` 與保留鍵會被丟棄；空白值不會儲存；值會原樣保留，不進行修剪）；
4. 強制設定隔離變數。

保留鍵（從主機環境移除、儲存 `settings.json` 時拒絕，最後對核心覆寫）：

| 鍵 | 值 |
| --- | --- |
| `PI_CONFIG_ROOT` | `<profile>/omp` |
| `PI_CODING_AGENT_DIR` | `<profile>/omp/agent` |
| `PI_NO_PTY` | `1` |
| `PI_CONFIG_DIR` | 取消設定（避免變更 omp 的預設設定目錄名稱） |
| `PI_PROFILE` / `OMP_PROFILE` | 取消設定（避免 omp 切換至 `<PI_CONFIG_ROOT>/profiles/<name>`，否則會破壞假設的代理目錄） |
| `NODE_OPTIONS` / `ELECTRON_RUN_AS_NODE` | 取消設定（避免執行階段選項注入） |

相同的環境規則適用於核心子行程與 omp 設定輔助程式（`settings-helper`）。

## 4. 核心啟動參數（固定設定）

`bun <omp-cli> --mode rpc-ui [--model <defaultModel>] [--approval-mode <approvalMode>]`，以工作區絕對路徑作為工作目錄，並設定 `windowsHide: true`。

- 協定：omp JSONL RPC v2（組裝 `rpc_chunk`，上限由 ready 框架中宣告的 `maxReassembledFrameBytes` 決定，預設 64 MiB）。
- 逾時：核心啟動 90 秒；一般 RPC 請求 60 秒；IPC 請求 90 秒；`get_available_models` 120 秒；omp 設定輔助程式 60 秒。
- `--approval-mode` 值：`yolo`（完整存取）、`write`（預設權限）、`always-ask`（寫入與命令前詢問）、`always-ask-cached`（記住核准）。缺少或無效的值預設為 `write`。變更 `settings.json.approvalMode` 亦會寫入 omp 的 `tools.approvalMode`，且啟動時會補齊缺少或不一致的通用值；讀取 omp 設定不會產生寫入副作用。
- 每個工作區一個核心行程；核心鍵在 win32 上會正規化為小寫路徑。

## 5. OmpBuddy 設定檔

所有寫入皆為原子操作：寫入唯一暫存檔、`fsync`，然後重新命名；失敗時視需要直接覆寫目標。`settings.json` 另外維護 `.bak`（最佳努力）。若寫入 `settings.json` 或 `models.yml` 失敗，`settings.json` 會回退並傳回錯誤。若主要檔案與 `.bak` 皆毀損，主要檔案會保留為 `settings.json.corrupt-*`，改用預設值，且設定頁面會顯示 `appInfo.settingsRecoveryWarning`。

### 5.1 `<profile>/settings.json`

| 欄位 | 型別 | 預設值／規則 |
| --- | --- | --- |
| `version` | `1` | 固定為 1 |
| `language` | `"zh-CN" \| "zh-TW" \| "en" \| "ja" \| "ko" \| "ru" \| "ar"` | UI 語言。無效值會被丟棄並使用系統地區設定；在此鍵存在前建立的設定檔會保留 `zh-CN` |
| `theme` | `string` | `light`、`dark`、`system`、`bamboo-mist`、`warm-paper`、`sea-salt`、`deep-sea` 之一；無效值正規化為 `light` |
| `workspaces` | `string[]` | 僅限修剪後的絕對路徑；在 Windows 上以不區分大小寫方式去重；為空時預設為預設工作區 |
| `workspaceNames` | `Record<string,string>` | 鍵為已登錄的工作區路徑（解析後），值為非空白且修剪後的顯示名稱；無效項目會被丟棄 |
| `pinnedItems` | `{kind:"session"\|"group", id:string}[]` | 群組 id 會解析為絕對路徑，且必須存在於 `workspaces` 中；依 `kind+id` 去重（群組 id 不區分大小寫） |
| `groupSortMode` | `"updatedAt" \| "manual"` | 除 `manual` 以外的任何值都會變成 `updatedAt` |
| `groupOrder` | `string[]` | 僅保留已登錄的工作區；未列出的工作區會依 `workspaces` 順序附加在後 |
| `defaultWorkspace` | `string?` | 解析後的絕對路徑；在 Windows 上以不區分大小寫方式比對；缺少或未登錄時預設為 `workspaces[0]` |
| `defaultModel` | `string?` | 僅供舊版相容：啟動時遷移一次至 `<agentDir>/config.yml` 的 `modelRoles.default`，然後清除；核心不再從此欄位接收 `--model` |
| `approvalMode` | `"yolo" \| "write" \| "always-ask" \| "always-ask-cached"` | 預設為 `write`；無效值回退為 `write`；以 `--approval-mode` 傳遞 |
| `thinkingLevel` | `string?` | 可接受的值：`off`、`minimal`、`low`、`medium`、`high`、`xhigh`、`max`、`persistent`、`inherit`；`auto` 視為未設定 |
| `providers` | `CustomProvider[]` | 參閱第 5.2 節 |
| `env` | `Record<string,string>` | 自訂環境變數；儲存時拒絕保留鍵（第 3.3 節）；注入核心時會丟棄 `OB_*` |

### 5.2 `providers[]`（`CustomProvider`）

| 欄位 | 型別 | 預設值／規則 |
| --- | --- | --- |
| `id` | `string` | 必填；儲存時依 `^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$` 驗證，且必須在不區分大小寫下唯一；可與內建供應商 id 相同以覆寫其設定 |
| `name` | `string?` | 僅為 OmpBuddy 顯示標籤；不會寫入 `models.yml` |
| `api` | `string?` | 定義模型或 `type` 時預設為 `openai-completions`；僅覆寫項目則省略 |
| `type` | `string?` | 原生供應商端點類型（服務引擎，例如 `ollama` 或 `lm-studio`） |
| `baseUrl` | `string?` | 定義 `models` 時必填；僅覆寫項目則為選用 |
| `apiKey` | `string?` | 原生 `apiKey` 值：文字、環境變數名稱（整字串比對，由 omp 在執行階段解析）或 `!command` |
| `auth` | `"apiKey" \| "none" \| "oauth"`? | 原生 `auth`；`none` 不需金鑰 |
| `headers` | `Record<string,string>`? | 原生 `headers` |
| `discovery` | `{type, timeoutMs?, injectV1?, advertisedReasoning?}`? | 原生 `discovery`（type 列舉依 omp schema） |
| `modelOverrides` / `compat` / `extra` | `object?` | 傳遞的原生欄位（`extra` 承載其他 ProviderConfig 欄位） |
| `models` | `CustomModelConfig[]` | 可為空（依賴探索或覆寫設定） |

`CustomModelConfig`：`id`、`name`（預設為 `id`）、`reasoning`（預設 `true`）、`input`（`text|image|audio|video`，預設 `["text","image"]`）、`contextWindow`（預設 `128000`）、`maxTokens`（預設 `16384`）、`cost`、`compat`、`imageCountBudget`、`kind`、`extra`（傳遞的其他原生模型欄位）。儲存時，模型 `id` 必須非空、不得含空白字元，且在供應商內唯一。

正規化之前，`settings:save` 會執行 `validateSettingsInput`：拒絕無效／重複的供應商 id、無效／重複的模型 id、不支援的思考等級，以及無效或保留的環境變數名稱。接著會以原生 `omp models --json` 驗證候選的 `providers` 與 `env`（見 `electron/omp/models.ts`）。

### 5.3 `<agentDir>/models.yml`（產生檔案）

由 `settings.json.providers` 輸出，並在每次儲存設定與啟動時重新寫入；沒有供應商時刪除。標頭註解說明此檔案由 OmpBuddy 產生，手動編輯會被覆寫。YAML 字串使用 JSON 雙引號跳脫。結構：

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

儲存前，主行程會將候選的 `providers` 輸出至暫存的 `PI_CODING_AGENT_DIR`，以候選的 `env` 執行原生 `omp models --json`，並在出現 `models.yml validation failed` 等警告時封鎖儲存。在模型／環境變更前，先前的設定會寫入 `<profile>/last-good.json` 並備份於 `<profile>/backups/models/`（保留 10 份）。若核心啟動失敗且錯誤指向 models.yml／供應商設定，OmpBuddy 會先使用記憶體內的快照回退，否則使用 `last-good.json`（`config.yml` 錯誤不會回退設定）；核心成功啟動後會清除 `last-good.json`。供應商啟用／停用狀態與 omp 設定會先透過 `omp-settings:validate` 一併驗證，再提交至 `config.yml` 的 `disabledProviders`；預設模型則透過單一 `model-role` 輔助動作呼叫 omp 的 `setModelRole` 寫入 `modelRoles.default`。模型連線測試使用草稿 `providers`、`env`、目前工作區與選取的憑證模式。

### 5.4 `<profile>/session-status.json`

```json
{
  "version": 1,
  "sessions": {
    "<sessionId>": { "status": "working|completed|failed|pending|planning", "updatedAt": 0, "reason": "…" }
  }
}
```

載入時，殘留的 `working`／`pending`／`planning` 狀態會改寫為 `failed`，並附上 `reason: "interrupted"`。檔案缺少或毀損時，從空白狀態開始。

### 5.5 `<profile>/sessions-meta.json`

`Record<sessionId, SessionMetaEntry>`：

| 欄位 | 說明 |
| --- | --- |
| `sessionId` | 主鍵（非空且修剪後的字串） |
| `groupCwd` | 任務所屬工作區群組的絕對路徑；空字串會明確將其從群組移除 |
| `worktree` | 選用：`{ path, branch, baseBranch, repoCwd, baseRef? }`；所有路徑皆使用 `path.resolve` |
| `createdAt` | 毫秒時間戳 |

僅當 `sessions-meta.json` 缺少或毀損時，才會讀取舊版檔案 `<profile>/session-worktrees.json` 以相容。寫入會序列化（行程內佇列）並以原子方式取代。

### 5.6 日誌

`<profile>/logs/kernel.log`：僅附加的核心 stderr（stdout 承載 RPC 協定，絕不寫入磁碟）。

## 6. 內嵌的 omp 核心設定

omp 設定位於 `<profile>/omp/agent`（絕非 `~/.omp`）。OmpBuddy 修補一個隨附的 omp 檔案：`vendor/oh-my-pi/packages/utils/src/dirs.ts` 中的 `getBaseConfigRoot()` 會遵循絕對路徑的 `PI_CONFIG_ROOT`。

### 6.1 `models.yml`

見第 5.3 節；透過 omp 自身的模型設定載入器載入。

### 6.2 `config.yml`

由 omp 設定登錄表管理的原生 omp 設定，涵蓋 `omp config list/get/set/reset` 支援的每個鍵（對話框的 omp 設定區段會將它們分為外觀／模型／互動／上下文／記憶／檔案／終端機／工具／任務／供應商／進階）。

- 讀寫進入點：設定對話框 → omp 設定；OmpBuddy 使用 `settings-helper` 呼叫 omp 的登錄表以進行驗證、正規化、重設與祕密遮罩。
- 模型角色矩陣與顧問開關：設定對話框 → 模型與金鑰會直接讀寫 `config.yml` 的 `modelRoles` 與 `advisor.enabled`（不新增 OmpBuddy 持久化欄位；`default` 列仍透過 `onSaveDefaultModel` 處理）。
- 雙向同步鍵：`tools.approvalMode` ↔ `settings.json.approvalMode`（儲存設定／套用 omp 設定時同步，啟動時修補缺少或不一致的值；讀取清單不會寫入磁碟）。
- 儲存前，`settings-helper` 的 `validate` 動作會在記憶體中驗證每個待處理鍵（不寫入、不傳回完整快照），然後以原子方式批次寫入。
- 列會顯示 `effective` 與通用值之間的差異，以及專案／環境覆寫提示。
- 變更會讓核心視需要重新載入／重新啟動（`tools.approvalMode` 與類似需要重新啟動的鍵會由 OmpBuddy 重新啟動；模型角色與顧問則透過設定監看器重新載入）。

### 6.3 `mcp.json` 與連接器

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

位於 `<agentDir>/mcp.json`。實際啟用規則遵循 omp：`disabledServers` 永遠優先；`enabledServers` 可覆寫項目的 `enabled:false`。當能力中心寫入此檔案時：

- 名稱驗證與 omp 一致：`^[a-zA-Z0-9_.:-]+(?: [a-zA-Z0-9_.:-]+)*$`，≤100 個字元；stdio 需要 `command`，http/sse 需要 `url`，且 `command` 與 `url` 不得同時設定。
- 啟用／停用會同時更新項目的 `enabled` 欄位與 `disabledServers`／`enabledServers`，並保留未知欄位、其他伺服器與 `$schema`。
- `env`／`headers` 以純文字儲存；UI 僅列出鍵，絕不顯示值。
- 匯入的連接器（純 `mcp.json`、資料夾或 WorkBuddy 連接器外掛套件）會以 `enabled:false` 開始且不會加入 `enabledServers`；使用者必須確認才能啟用。外掛套件的相對 `command`／`cwd` 會解析至 `<profile>/capability-packages/connector-<id>/`，`${PLUGIN_ROOT}`／`${PLUGIN_DATA}` 會相應展開，且 `skills/` 會安裝至 `<agentDir>/skills/` 並記錄擁有權。
- 連接器變更會重新啟動核心；若有任務執行中，會在任務結束後重新啟動，或使用者可在能力中心點選「重新啟動核心以套用」。
- 編輯連接器僅覆寫表單擁有的欄位（`type/command/args/cwd/env/url/headers/enabled`）；項目上的其他未知欄位（例如 `timeout`）與頂層未知欄位會保留。
- 健康檢查：`mcp-test` 使用獨立的 Bun 輔助行程以目前設定連線並列出工具（45 秒逾時），傳回結構化的成功／失敗／需要驗證結果。它不會反映核心的即時狀態。首次 stdio 測試前，UI 會顯示確切的命令／參數／工作目錄／環境變數鍵並要求確認；設定變更後，必須再次確認。

### 6.4 `agents/*.md`、`skills/` 與專家套件

- `<agentDir>/agents/*.md`：omp 子代理／專家定義（frontmatter `name`/`description`，完整 omp schema）。能力中心僅顯示 omp 實際探索到的項目；來自內建／專案／外部目錄的項目會標示為唯讀，僅能啟用或停用。
- `<agentDir>/skills/<slug>/SKILL.md`：由 omp 原生供應商載入的技能目錄；frontmatter 至少須包含 `name` 與 `description`，且 Bun 輔助程式會在儲存或匯入前以 omp 的剖析器驗證。
- 專家匯入支援：單一 `.md` 檔案、包含 `.codebuddy-plugin/plugin.json`（或 `plugin.json`）的資料夾／ZIP，或恰好包含一個 `.md` 檔案的資料夾／ZIP。`members` 專家團隊與多代理套件會以 `UNSUPPORTED:` 拒絕。
- 正式專家套件副本儲存於 `<agentDir>/experts/<id>/`；代理定義會具體化至 `<agentDir>/agents/<name>.md`，其主體中在套件內存在的相對路徑（例如 `assets/guide.md`）會改寫為絕對安裝路徑（`${OMP_PLUGIN_ROOT}`／`${CLAUDE_PLUGIN_ROOT}`／`${PLUGIN_ROOT}`／`${PLUGIN_DATA}` 也會展開）；套件的 `skills/` 會安裝至 `<agentDir>/skills/` 並記錄於 `capabilities.json` 的 `ownedSkills`。刪除專家會移除具體化檔案、套件副本，以及未被其他專家／連接器參照的擁有技能。
- 開關：停用技能會將 `skill:<name>` 附加至 `disabledExtensions`（並從 `enabledExtensions` 移除）；「僅手動叫用」會寫入 `skills.manualSkills`；停用專家會寫入 `task.disabledAgents`。全部皆透過 omp 設定輔助程式讀寫 `<agentDir>/config.yml`；核心設定監看器會重新載入設定，工作階段則透過 `/reload` 重新整理技能／代理。
- 能力中心對 `skills/`、`agents/`、`experts/`、`mcp.json` 與 `capabilities.json` 使用 `fs.watch`（300 毫秒防抖），以在外部變更後推送 `ompbuddy:capabilities:changed` 並重新整理清單。
- 所有目錄安裝／移除皆經由 `<agentDir>/.ompbuddy-tmp/` 中的交易進行：在同容量的暫存區驗證、備份目標、重新命名以提交，失敗時依相反順序回退；每次重新命名會將目標／備份對應附加至交易的 `journal.json`，成功時寫入 `committed` 標記，啟動時的 `recoverCapabilityTransactions` 會回退未標記的交易（刪除部分輸出並還原備份）並移除已提交的殘留物。由其他專家擁有的專家套件目錄 id 絕不會被覆寫；確認以重新命名的代理覆寫相同 id 時，會遷移並刪除舊專家／擁有技能；連接器外掛覆寫會移除新套件捨棄的擁有技能與舊外掛套件。ZIP 匯入限制為 2000 個項目／每檔 20 MiB／總計 100 MiB，並拒絕 `..`、絕對路徑、磁碟代號、符號連結與加密項目；ZIP 相依套件宣告為 `yauzl`。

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

僅為顯示與擁有權中繼資料；並非啟用狀態的真相來源（後者位於 `config.yml`／`mcp.json`）。若毀損，清單仍可從磁碟復原；變更以交易／原子取代方式儲存。

### 6.6 `sessions/**/*.jsonl`

`<agentDir>/sessions` 下的 omp 工作階段檔案，深度 ≤3。掃描時，OmpBuddy：

- 僅解析前 64 KiB 與後 64 KiB 以判定標題／時間／工作區；空白工作階段會隱藏；
- 透過改寫標題行來重新命名：第一行標題槽固定為 256 位元組（以空格填補），`session`／`title` 行中的 `title` 欄位也會更新，並保留行長度；透過暫存檔以原子方式取代；
- 僅操作 `<agentDir>/sessions` 下的檔案。

## 7. 工作區與工作樹設定

| 項目 | 規則 |
| --- | --- |
| 預設工作區 | `OB_DEFAULT_CWD`（未封裝且為絕對路徑）否則 `<workspaceRoot>` |
| 新群組 | 建立 `<workspaceRoot>/<name>` 並加入 `workspaces`；名稱不得包含 `\ / : * ? " < > |`、超過 255 個字元、為 `.`／`..`，或使用 Windows 保留裝置名稱（`con`/`prn`/`aux`/`nul`/`com1-9`/`lpt1-9`）；結果必須留在 `<workspaceRoot>` 內；在 Windows 上以不區分大小寫方式偵測重複，並重用既有的已登錄路徑 |
| 工作區路徑 | 儲存與載入時僅限修剪後的絕對路徑；在 Windows 上 `defaultWorkspace`／`workspaceNames`／`groupOrder`／`pinnedItems` 與 `workspaces` 以不區分大小寫方式比對 |
| 工作樹根目錄 | Windows：`%LOCALAPPDATA%\<profile>\worktrees`（`LOCALAPPDATA` 缺少／非絕對路徑時回退至 `<profile>/worktrees`）；macOS／Linux：`<userData>/worktrees` |
| 工作樹路徑 | `<worktreeRoot>/<repo dir name>/<base branch slug>-<8 random hex>` |
| 任務分支前綴 | `workbuddy/`；任務分支名稱為 `workbuddy/<slug>-<uid>`；任務分支不得作為基底分支；僅由 OmpBuddy 清理任務分支 |
| 基底分支 | 必須為 `HEAD`、`refs/heads/*` 或 `refs/remotes/*`，且能解析為提交 |
| 大量清理 | 僅清理根目錄內、位於 `workbuddy/` 分支、未使用中、沒有未提交變更、沒有未推送提交、未鎖定、目錄存在且符合年齡要求的工作樹；年齡依工作樹目錄修改時間計算 |

## 8. 建置設定

### 8.1 變體產物配置

```text
out/debug/{package.json, variant.json, electron/*.js(+.map), renderer/…}   # source maps, unminified renderer
out/prod/{package.json, variant.json, electron/*.js, renderer/…}          # minified renderer
release/OmpBuddy-<platform>-<arch>/                                         # host-platform prod package (win32/darwin/linux)
```

變體的 `package.json`：`{ name: "ompbuddy", productName: "OmpBuddy", version, description, main: "electron/main.js" }`；`variant.json`：`{"variant":"<variant>"}`。

### 8.2 npm 指令碼

| 命令 | 行為 |
| --- | --- |
| `npm run dev` | 編譯 `out/debug/electron` → Vite 開發伺服器（連接埠 5273）→ `electron out/debug`，並注入 `OB_DEV_URL` + `OB_DEV=1` |
| `npm run build:debug` / `build:prod` | `scripts/build.mjs <variant>`：tsc（debug 使用 `--sourceMap`）+ Vite 建置（`OB_BUILD_VARIANT`） |
| `npm run build` | 同 `build:prod` |
| `npm run typecheck` | `tsc -p tsconfig.json --noEmit` + `tsc -p tsconfig.electron.json --noEmit` |
| `npm run start` | `electron out/debug`（變體讀自 `out/debug/variant.json`） |
| `npm run start:prod` | 執行 `out/prod`；**要求 `OB_HOME` 為絕對路徑**，否則拒絕啟動 |
| `npm test` | 編譯 debug electron → `node --test tests/*.test.cjs` |
| `npm run package` | `build:prod` → `@electron/packager` 為目前平台／架構封裝 `out/prod` → 複製主機 Bun、原生附加元件與隨附 omp → `release/`（macOS 會加上隨機簽署） |
| `npm run vendor:install` | 缺少時從 npm 下載主機 Bun 執行階段與 `pi_natives` 原生附加元件，然後以內嵌的 Bun 執行 `install --frozen-lockfile` 以安裝 `vendor/oh-my-pi/node_modules` |

### 8.3 Vite（`vite.config.mts`）

- `base: "./"`、`root: "."`；開發伺服器：`port: 5273`、`strictPort: true`；
- `build.target: "chrome138"`；輸出 `out/<variant>/renderer`、`emptyOutDir: true`；
- debug：`sourcemap: true`、`minify: false`；prod：`sourcemap: false`、`minify: "esbuild"`；
- 建置時 CSP `<meta>` 注入（`apply: "build"`）：
  `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; font-src 'self' data:`

### 8.4 TypeScript

- `tsconfig.json`：轉譯器（React JSX、ESM、bundler 解析、strict）。
- `tsconfig.electron.json`：Electron 主行程（CommonJS、`moduleResolution: Node`、`rootDir: electron`、無固定 `outDir`——由建置指令碼以 `out/<variant>/electron` 傳入，strict、`node` 型別）。

### 8.5 封裝（`scripts/package.mjs`）

| 項目 | 值 |
| --- | --- |
| 來源目錄 | `out/prod`（若缺少 `electron/main.js` 或 `renderer/index.html` 則拒絕） |
| 輸出 | `release/OmpBuddy-<platform>-<arch>/`；Windows `OmpBuddy.exe`、macOS `OmpBuddy.app`、Linux `OmpBuddy` |
| 中繼資料 | `name: OmpBuddy`、`executableName: OmpBuddy`、`appBundleId: com.ompbuddy.app`；Windows 另外設定 `ProductName`/`FileDescription`/`CompanyName`/`InternalName` |
| 圖示 | Windows `brand/icon.ico` 與 macOS `brand/icon.icns` 嵌入應用程式；Linux 與 Windows 於執行階段透過 `extraResource` 提供 `icon-512.png`／`icon.ico`；`BrowserWindow.icon` 在開發時直接讀取 `brand/` |
| 平台／架構 | 主機平台／架構（`win32`/`darwin`/`linux` × `x64`/`arm64`），`asar: false`、`prune: false`、`overwrite: true` |
| Electron 版本 | 讀自根目錄 `package.json` 的 `devDependencies.electron`（目前為 `37.10.3`） |
| Fuses | `RunAsNode=false`、`EnableNodeOptionsEnvironmentVariable=false`、`EnableNodeCliInspectArguments=false` |
| 隨附資源 | `resources/bun(.exe)` + `resources/pi_natives.<platform>-<arch>.node` + 執行階段相依套件（node-pty、koffi、node-screenshots 與平台套件、yauzl）+ 平台圖示（Windows `icon.ico`、Linux `icon-512.png`）；`vendor/oh-my-pi` → `resources/oh-my-pi`（解參照的副本，跳過 `tests`/`test`/`__tests__`/`site`/`bench`/`.github`/`docs`/`.git` 與 `pi_natives.*.node`）；macOS 資源位於 `OmpBuddy.app/Contents/Resources` |

封裝後的資產位置：核心使用 `resources/bun(.exe)` + `resources/oh-my-pi/packages/coding-agent/src/cli.ts`（原生附加元件位於 Bun 旁，讓 omp 的載入器可透過其 execDir 候選找到它）；轉譯器為 `resources/app/renderer/index.html`（導覽允許清單僅允許該檔案及其雜湊／查詢變體）。

### 8.6 儲存庫層級前置需求（`scripts/vendor.mjs` 與 `.gitattributes`）

- Node.js `>= 22.12.0`（`package.json.engines`）。
- Git LFS 追蹤 `vendor/runtime/bun/bun.exe`（Bun 1.5.0）與 `vendor/oh-my-pi/packages/natives/native/pi_natives.win32-x64.node`；在非 Windows 上或缺少／仍為 LFS 指標時，`npm run vendor:install` 會透過 `npm pack @oven/bun-*`／`@oh-my-pi/pi-natives-<platform>-<arch>` 從 npm 下載它們：Windows 將 Bun 寫入 `vendor/runtime/bun/downloads/<platform>-<arch>/`（不覆寫受 LFS 追蹤的檔案），其他平台寫入 `vendor/runtime/bun/`；下載內容會寫入暫存檔並以原子方式重新命名。
- 必須存在 `vendor/oh-my-pi/node_modules`（`npm run vendor:install`）。
- `.gitignore`：`node_modules/`、`out/`、`.tmp/`、`release/`、`*.log`、`vendor/runtime/bun/bun`、`vendor/runtime/bun/pi_natives.*.node`、`vendor/runtime/bun/downloads/`。
- CI（`.github/workflows/ci.yml`）：PR／推送會執行 Linux + Windows（typecheck／test／package）；macOS 僅於 `v*` 標籤或手動 `workflow_dispatch` 執行；產物在上傳前會封存為 `tar.gz` 以保留 Unix 權限與符號連結。
- 已知版本：Electron `37.10.3`、TypeScript `5.7.x`、Vite `6.x`、內嵌 omp `19.8.16`。

## 9. 安全性與執行階段常數

| 項目 | 設定 |
| --- | --- |
| 視窗 | `contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`、`preload: electron/preload.js`、自訂標題列（`titleBarStyle: "hidden"`；Windows／Linux 使用 30 px 的 `titleBarOverlay`，macOS 使用系統視窗按鈕，並為 Cmd+C/V/Q/W 提供角色選單） |
| 導覽 | 封鎖前往非允許清單 URL 的 `will-navigate`／`will-redirect`；`setWindowOpenHandler` 一律拒絕；開發模式僅允許開發伺服器來源 |
| 開啟路徑 | `openPath` 僅允許目錄與安全副檔名：`.html .htm .txt .md .json .log .png .jpg .jpeg .gif .webp .pdf` |
| 外部連結 | `openExternal` 僅允許 `http(s)://` |
| 單一執行個體 | `app.requestSingleInstanceLock()` 在 `setPath("userData")`／`setPath("sessionData")` 之後呼叫；debug 與 prod 設定檔彼此獨立，可同時執行 |
| 診斷閾值 | 記憶體：使用率 ≥90% 警告、≥98% 失敗；可用磁碟：<5 GiB 警告、<1 GiB 失敗；資料目錄 >5 GiB 警告 |

## 10. 進入點與優先順序

1. **目錄解析優先順序**：未封裝且 `OB_HOME` 為絕對路徑 → `OB_HOME` 根目錄；否則 `appData/<profile>` + `localAppData/<profile>/worktrees` + `homeDir/<profile>/workspaces`。當 `LOCALAPPDATA` 不可用時，工作樹回退至 `<profile>/worktrees`。
2. **預設工作區優先順序**：未封裝且 `OB_DEFAULT_CWD` 為絕對路徑 → 該路徑；否則 `<workspaceRoot>`；啟動驗證後，以 `settings.defaultWorkspace` 為準。
3. **核心環境優先順序**：主機行程環境（已移除 `OB_*`／`PI_*`／`OMP_*`）→ `settings.json.env`（已移除 `OB_*` 與保留鍵）→ 強制隔離變數。
4. **UI 進入點**：側邊欄 → 能力中心（技能／專家／連接器管理、匯入、建立／編輯、健康檢查、目錄與核心同步）；設定 → 資料與目錄（執行階段變體／設定檔、設定檔、`PI_CONFIG_ROOT`、`PI_CODING_AGENT_DIR`、userData、工作樹目錄、預設工作區根目錄）；設定 → 模型與金鑰（供應商、env）；設定 → 權限（`approvalMode`）；設定 → omp 設定（所有 `config.yml` 鍵）。
5. **重設**：結束應用程式並刪除對應的 `<profile>` 目錄以重設該變體（其他變體與主機 omp 不受影響）；刪除 `out/` 以重新建置產物。