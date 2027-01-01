<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/svg/logo-horizontal-tagline-dark.svg">
    <img src="brand/svg/logo-horizontal-tagline.svg" width="560" alt="OmpBuddy — 程式碼與日常工作，配備開源好夥伴。">
  </picture>
</p>

<h1 align="center">OmpBuddy</h1>

<p align="center">以 omp 為基礎打造的開源桌面程式設計代理，適用於程式碼、日常工作與辦公任務。</p>

<p align="center"><a href="https://ompbuddy.atoken.tech">ompbuddy.atoken.tech</a> · <a href="https://github.com/Jayvinz/OmpBuddy/releases">版本發布</a></p>

<p align="center"><a href="README.md">English</a> · <a href="README.zh-CN.md">简体中文</a> · <strong>繁體中文</strong> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a> · <a href="README.ru.md">Русский</a> · <a href="README.ar.md">العربية</a></p>

本文件以英文為預設且為正式（canonical）版本。各語言翻譯可能落後於英文版。

OmpBuddy 是 [oh-my-pi](https://github.com/can1357/oh-my-pi)（`omp`）程式設計代理的開源桌面版本。它將 omp 原始碼直接嵌入 Electron 應用程式作為執行核心，因此 OmpBuddy 從不呼叫本機安裝的 `omp`，也從不讀取或寫入 `~/.omp`。它可在 Windows、macOS 與 Linux 上執行，且為本機優先：應用程式資料、憑證與工作階段都留在你的電腦上，模型請求只會送往你設定的供應商。

介面專為桌面工作流程打造。它保留終端機等級的代理能力，並新增用於文件、檔案、Git 與日常任務的工作區。UI 提供七種語言：英文、簡體中文、繁體中文、日文、韓文、俄文與阿拉伯文（由右至左）。

<p align="center">
  <img src="docs/assets/ompbuddy-main-window.png" alt="OmpBuddy 主視窗" width="860">
</p>

## 功能

- **工作階段與工作區** — 建立、繼續、重新命名、釘選與刪除工作階段；將它們整理為工作區群組；以拖放重新排列群組與釘選項目；在各群組間移動任務；執行批次動作；搜尋所有工作階段並快速跳轉。
- **對話與工具** — 串流回應與思考過程、支援語法醒目提示的 Markdown、影像與檔案附件、螢幕截圖提問、模型與思考強度選擇器、上下文使用量細分、核准提示、即時工具卡片、目標／迴圈狀態，以及內嵌 omp TUI 的精簡 CLI 終端模式。
- **右側工作台** — 工作區檔案樹與預覽、Git 變更（整合／分割差異、暫存／取消暫存／捨棄／還原／刪除、提交、推送）、多個終端機、內嵌瀏覽器，以及暫時的側邊對話。
- **Git 與工作樹** — 分支搜尋、本機／遠端分支、拉取、具備未提交變更防護的分支切換，以及為任務提供的隔離工作樹與安全的大量清理預覽。
- **能力中心** — 從側邊欄管理技能、專家（子代理）與 MCP 連接器。建立或編輯定義、匯入本機資料夾、ZIP、專家套件、連接器外掛套件或純 `mcp.json`；儲存前驗證、以實際設定測試連接器、覆寫時保留備份、監看外部變更，並透過 omp 重新載入技能／專家。
- **自動化與工作流程** — 一次性、間隔與 cron 自動化，可執行提示（新工作階段或重用既有工作階段）或 shell 命令，包含執行歷史、通知、逾時與漏跑復原；另有目標／迴圈控制、記憶中心、模型角色與顧問模型。
- **模型與權限** — 自訂模型供應商輸出至 `models.yml`、環境變數注入、預設模型與模型角色、對應至 omp 的四種核准模式，以及具驗證與重新載入功能的完整 omp 設定編輯器。
- **本機與隔離** — 每個工作區一個 omp 核心、隔離的設定／設定檔目錄、具備備份的原子設定寫入，且無法存取主機的 `~/.omp` 設定檔。
- **外觀與語言** — 淺色、深色、系統與具名主題；七種 UI 語言，包含由右至左的阿拉伯文。

## 快速開始

需求：

- Node.js `>= 22.12` 與 npm。
- Linux：首次 `npm install` 期間建置 `node-pty` 需要 `python3`、`make` 與 `g++`。
- Git LFS 為選用：當 LFS 執行階段產物缺少時，`npm run vendor:install` 會從 npm 下載 Bun 與目前平台的 `pi_natives` 原生附加元件。在 Windows 上，下載的 Bun 會放入 `vendor/runtime/bun/downloads/`，因此受 LFS 追蹤的檔案維持不變。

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

`npm run package` 會在 `release/OmpBuddy-<platform>-<arch>/` 中為目前平台產生可攜式目錄（Windows 為 `OmpBuddy.exe`，macOS 為 `OmpBuddy.app`，Linux 為 `OmpBuddy`），並封裝原生安裝程式（Windows NSIS `.exe`、macOS `.dmg`、Linux `.deb`）。CI 也會發布 Windows、Linux 與 macOS 的封存建置與安裝程式（Windows NSIS `.exe` 與 macOS arm64 + x64 `.dmg` 均在 Linux runner 上交叉建置）；請參閱 [版本發布](https://github.com/Jayvinz/OmpBuddy/releases)。

## 資料與隔離

| 網域 | 位置 | 備註 |
| --- | --- | --- |
| 主機 omp | `~/.omp` | 從不讀取或寫入 |
| OmpBuddy debug | Windows：`%APPDATA%\OmpBuddy-debug` 與 `%LOCALAPPDATA%\OmpBuddy-debug\worktrees`；macOS：`~/Library/Application Support/OmpBuddy-debug`；Linux：`~/.config/OmpBuddy-debug` | `npm run dev`、`out/debug`、`npm start`；`OB_HOME` 僅適用於未封裝的建置 |
| OmpBuddy prod | Windows：`%APPDATA%\OmpBuddy` 與 `%LOCALAPPDATA%\OmpBuddy\worktrees`；macOS：`~/Library/Application Support/OmpBuddy`；Linux：`~/.config/OmpBuddy` | `out/prod` 與封裝建置（一律為 prod） |

- 每個設定檔包含 `settings.json`、`omp/`（`PI_CONFIG_ROOT`）、`omp/agent/`（`PI_CODING_AGENT_DIR`）與 `logs/`。
- 預設工作區位於 `~/OmpBuddy/workspaces`（prod）與 `~/OmpBuddy-debug/workspaces`（debug）。
- 核心一律會接收 `PI_CONFIG_ROOT=<profile>/omp`、`PI_CODING_AGENT_DIR=<profile>/omp/agent` 與 `PI_NO_PTY=1`。主機的 `OB_*`、`PI_*` 與 `OMP_*` 變數會被移除，且 `settings.json` 無法覆寫保留的鍵。
- `OB_*` 變數（`OB_HOME`、`OB_DEFAULT_CWD`、`OB_BUN`、`OB_OMP_CLI`、`OB_DEV_URL`）僅適用於未封裝的建置。`npm run start:prod` 要求 `OB_HOME` 為絕對路徑，因此不會觸碰真正的 prod 設定檔。

## 架構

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

核心鏈為：轉譯器 → preload IPC → `OmpKernel` → `bun vendor/oh-my-pi/packages/coding-agent/src/cli.ts --mode rpc-ui` → omp JSONL RPC v2（區塊重新組裝）→ 推回轉譯器的事件。

唯一對隨附 omp 原始碼所做的變更，是讓 `vendor/oh-my-pi/packages/utils/src/dirs.ts` 中的 `getBaseConfigRoot()` 遵循絕對路徑的 `PI_CONFIG_ROOT`，使每個核心都留在 OmpBuddy 設定檔內。

## 設定與文件

- [設定參考](docs/configuration.zh-TW.md) — 目錄配置、環境變數、`settings.json` schema、內嵌 omp 設定（`models.yml`、`config.yml`、`mcp.json`、技能／代理）、工作區與工作樹、建置／封裝設定，以及執行階段安全性常數。
- 翻譯：[English](docs/configuration.md) · [简体中文](docs/configuration.zh-CN.md) · [繁體中文](docs/configuration.zh-TW.md) · [日本語](docs/configuration.ja.md) · [한국어](docs/configuration.ko.md) · [Русский](docs/configuration.ru.md) · [العربية](docs/configuration.ar.md)

快速參考：

- **設定** — `<profile>/settings.json` 儲存工作區、語言、主題、供應商、環境變數、核准模式，以及釘選／群組狀態。設定與產生的檔案皆以原子方式寫入，並視情況保留備份。
- **自訂供應商** — 在設定 → 模型與金鑰中設定，並輸出至 `<agentDir>/models.yml`；儲存前會先以 `omp models --json` 執行驗證。環境變數（例如 `DEEPSEEK_API_KEY=...`）會注入核心行程。
- **omp 設定** — 對話框的 omp 設定區段透過 omp 自身的登錄表讀寫 `<agentDir>/config.yml`，涵蓋完整的 `omp config list/get/set/reset` 介面，並支援搜尋、驗證、重設與隱藏值處理。`approvalMode` 會與 `tools.approvalMode` 保持同步。
- **能力** — 技能、代理與 MCP 伺服器位於 `<agentDir>/skills/`、`<agentDir>/agents/` 與 `<agentDir>/mcp.json`；顯示中繼資料位於 `<profile>/capabilities.json`。匯入的連接器預設為停用；連接器的 `env`／`headers` 以純文字儲存於 `mcp.json`。
- **資料安全** — 應用程式從不讀取 `~/.omp`，讓核心行程維持在隔離路徑上，限制導覽與 `openPath` 允許清單，並在封裝時注入正式的 CSP。

## 已知限制

- 套件是以 `@electron/packager` 為目前平台建置的可攜式目錄，並封裝為原生安裝程式（Windows 目前使用者的 NSIS `.exe`、macOS `.dmg`、Linux `.deb`）。macOS 建置採用隨機簽署，未經公證。
- Linux 封裝依賴在 `npm ci` 期間建置的 `node-pty/build/Release/pty.node`；macOS／Linux 螢幕截圖依賴系統螢幕錄製權限與桌面工作階段（Wayland 可能會回退至 Electron `desktopCapturer`）。
- omp 的 `form` 提示尚未呈現；`ask` 已支援。語音輸入（STT）尚未連接。
- WorkBuddy 雲端功能（技能／專家／連接器市集、雲端同步與分享、專家團隊、發布審查、雲端安全掃描、伺服器端連接器授權、雲端排程／任務、WeCom／Feishu 連接器、電腦使用外掛）未重現。能力中心支援本機資料夾／ZIP 匯入與自訂定義，而非遠端市集；不提供本機 OAuth 流程（匯入連接器套件後，請使用 headers／env 權杖或手動完成憑證）；專家匯入僅支援單一代理套件（`members` 團隊會被拒絕），套件 hooks／bin 會保留但不會執行，而「僅詢問」會對新工作階段對應至 `/plan on`。
- 連接器健康檢查在獨立的 Bun 輔助程式中執行，回報最新的測試結果，而非核心即時狀態。連接器變更需要重新啟動核心；執行中的任務會在結束後重新啟動核心。技能／專家透過 `/reload` 重新載入。
- 唯讀的技能／專家來源（專案、擴充功能、內建、其他代理目錄）可啟用或停用，但無法編輯或刪除。技能／專家開關會寫入 omp 設定鍵（`disabledExtensions`/`enabledExtensions`、`task.disabledAgents`、`skills.manualSkills`）。
- 位於舊版 `<profile>/worktrees` 位置的工作樹不會自動遷移；舊工作階段仍可開啟，但不會納入大量清理，且診斷會顯示警告。
- Windows 原生附加元件使用預先建置的 npm 套件 `@oh-my-pi/pi-natives-win32-x64@19.8.16`。重新建置 Rust 部分需要 Bun 1.5.0（`bun --cwd=packages/natives run build`）。

## 授權與聲明

- 專案程式碼採用 MIT 授權（見 [`LICENSE`](LICENSE)）；內嵌 omp 原始碼採用 MIT 授權（見 `vendor/oh-my-pi/LICENSE`），變更記錄於 `vendor/oh-my-pi/OMPBUDDY_VENDOR.md`。
- 品牌名稱、標誌、色彩與文案指南位於 [`brand/README.md`](brand/README.md)；重複使用品牌資產時，建議依 CC BY 4.0 標示出處。
- OmpBuddy 是建立在 omp 上的獨立開源專案；與 Stencil Labs 或騰訊 WorkBuddy 均無關聯，亦未受其背書。WorkBuddy 僅作為介面互動參考，本專案不包含任何 WorkBuddy 程式碼或資產。