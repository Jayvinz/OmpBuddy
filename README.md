<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/svg/logo-horizontal-tagline-dark.svg">
    <img src="brand/svg/logo-horizontal-tagline.svg" width="560" alt="OmpBuddy — Code & everyday work, with an open-source buddy.">
  </picture>
</p>

<h1 align="center">OmpBuddy</h1>

<p align="center">An open-source desktop coding agent built on omp — for code, everyday work, and office tasks.</p>

<p align="center"><a href="https://ompbuddy.atoken.tech">ompbuddy.atoken.tech</a> · <a href="https://github.com/Jayvinz/OmpBuddy/releases">Releases</a></p>

<p align="center"><strong>English</strong> · <a href="README.zh-CN.md">简体中文</a> · <a href="README.zh-TW.md">繁體中文</a> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a> · <a href="README.ru.md">Русский</a> · <a href="README.ar.md">العربية</a></p>

English is the default and canonical version of this document. Translations may lag behind it.

OmpBuddy is an open-source desktop version of the [oh-my-pi](https://github.com/can1357/oh-my-pi) (`omp`) coding agent. It embeds the omp source directly in an Electron app as its execution kernel, so OmpBuddy never invokes a locally installed `omp` and never reads or writes `~/.omp`. It runs on Windows, macOS, and Linux and is local-first: app data, credentials, and sessions stay on your machine, while model requests go only to the providers you configure.

The interface is built for desktop workflows. It keeps terminal-grade agent capabilities and adds a workspace for documents, files, Git, and everyday tasks. The UI is available in seven languages: English, Simplified Chinese, Traditional Chinese, Japanese, Korean, Russian, and Arabic (RTL).

<p align="center">
  <img src="docs/assets/ompbuddy-main-window.png" alt="OmpBuddy main window" width="860">
</p>

## Features

- **Sessions and workspaces** — create, resume, rename, pin, and delete sessions; organize them into workspace groups; reorder groups and pinned items by drag and drop; move tasks across groups; run batch actions; search all sessions and jump between them quickly.
- **Chat and tools** — streaming responses and thinking process, Markdown with syntax highlighting, image and file attachments, screenshot questions, model and thinking-level pickers, context-usage breakdown, approval prompts, live tool cards, goal/loop status, and a compact CLI terminal mode that embeds the omp TUI.
- **Right-side workbench** — workspace file tree and previews, Git changes (unified/split diffs, stage/unstage/discard/restore/delete, commit, push), multiple terminals, an embedded browser, and temporary side conversations.
- **Git and worktrees** — branch search, local/remote branches, pull, branch switching with dirty-worktree guards, and isolated worktrees for tasks with a safe bulk-cleanup preview.
- **Capability center** — manage skills, experts (subagents), and MCP connectors from the sidebar. Create or edit definitions, import local folders, ZIPs, expert packages, connector plugin packages, or plain `mcp.json`; validate before saving, test connectors against the real configuration, keep backups on overwrite, watch for external changes, and reload skills/experts through omp.
- **Automations and workflows** — one-off, interval, and cron automations that run a prompt (new or reused session) or a shell command, with run history, notifications, timeouts, and missed-run recovery; plus goal/loop controls, memory center, model roles, and an advisor model.
- **Models and permissions** — custom model providers rendered to `models.yml`, environment-variable injection, default model and model roles, four approval modes mapped to omp, and a full omp settings editor with validation and reload.
- **Local and isolated** — one omp kernel per workspace, isolated config/profile directories, atomic settings writes with backups, and no access to the host `~/.omp` profile.
- **Appearance and language** — light, dark, system, and named themes; seven UI languages including right-to-left Arabic.

## Remote control

OmpBuddy supports remote control from an Android phone through an end-to-end encrypted relay. The desktop-side implementation and protocol specification live in this repository (`electron/remote/`, `docs/prd-remote-control.md`); the relay server and Android client are maintained in separate repositories:

- [OmpBuddy-Relay](https://github.com/Jayvinz/OmpBuddy-Relay) — Go WebSocket relay server
- [OmpBuddy-Android](https://github.com/Jayvinz/OmpBuddy-Android) — Kotlin Multiplatform + Jetpack Compose Android client

## Quick start

Requirements:

- Node.js `>= 22.12` and npm.
- Linux: `python3`, `make`, and `g++` for building `node-pty` during the first `npm install`.
- Git LFS is optional: when the LFS runtime artifacts are missing, `npm run vendor:install` downloads Bun and the `pi_natives` native addon for the current platform from npm. On Windows, the downloaded Bun goes to `vendor/runtime/bun/downloads/` so LFS-tracked files are left untouched.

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

`npm run package` produces a portable directory for the host platform in `release/OmpBuddy-<platform>-<arch>/` (Windows `OmpBuddy.exe`, macOS `OmpBuddy.app`, Linux `OmpBuddy`) along with a native installer (Windows NSIS `.exe`, macOS `.dmg`, Linux `.deb`). CI also publishes archives and installers for Windows, Linux, and macOS (the Windows NSIS `.exe` and macOS arm64 + x64 `.dmg` are cross-built on Linux runners); see [Releases](https://github.com/Jayvinz/OmpBuddy/releases).

## Data and isolation

| Domain | Location | Notes |
| --- | --- | --- |
| Host omp | `~/.omp` | Never read or written |
| OmpBuddy debug | Windows: `%APPDATA%\OmpBuddy-debug` and `%LOCALAPPDATA%\OmpBuddy-debug\worktrees`; macOS: `~/Library/Application Support/OmpBuddy-debug`; Linux: `~/.config/OmpBuddy-debug` | `npm run dev`, `out/debug`, `npm start`; `OB_HOME` applies only to unpackaged builds |
| OmpBuddy prod | Windows: `%APPDATA%\OmpBuddy` and `%LOCALAPPDATA%\OmpBuddy\worktrees`; macOS: `~/Library/Application Support/OmpBuddy`; Linux: `~/.config/OmpBuddy` | `out/prod` and packaged builds (always prod) |

- Each profile contains `settings.json`, `omp/` (`PI_CONFIG_ROOT`), `omp/agent/` (`PI_CODING_AGENT_DIR`), and `logs/`.
- Default workspaces live under `~/OmpBuddy/workspaces` (prod) and `~/OmpBuddy-debug/workspaces` (debug).
- The kernel always receives `PI_CONFIG_ROOT=<profile>/omp`, `PI_CODING_AGENT_DIR=<profile>/omp/agent`, and `PI_NO_PTY=1`. Host `OB_*`, `PI_*`, and `OMP_*` variables are stripped, and `settings.json` cannot override reserved keys.
- `OB_*` variables (`OB_HOME`, `OB_DEFAULT_CWD`, `OB_BUN`, `OB_OMP_CLI`, `OB_DEV_URL`) apply only to unpackaged builds. `npm run start:prod` requires `OB_HOME` to be an absolute path so it cannot touch the real prod profile.

## Architecture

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

The kernel chain is: renderer → preload IPC → `OmpKernel` → `bun vendor/oh-my-pi/packages/coding-agent/src/cli.ts --mode rpc-ui` → omp JSONL RPC v2 (chunk reassembly) → events pushed back to the renderer.

The only vendored omp source change makes `getBaseConfigRoot()` in `vendor/oh-my-pi/packages/utils/src/dirs.ts` honor an absolute `PI_CONFIG_ROOT`, which keeps every kernel inside the OmpBuddy profile.

## Configuration and documentation

- [Configuration reference](docs/configuration.md) — directory layout, environment variables, `settings.json` schema, embedded omp config (`models.yml`, `config.yml`, `mcp.json`, skills/agents), workspaces and worktrees, build/package setup, and runtime security constants.
- Translations: [简体中文](docs/configuration.zh-CN.md) · [繁體中文](docs/configuration.zh-TW.md) · [日本語](docs/configuration.ja.md) · [한국어](docs/configuration.ko.md) · [Русский](docs/configuration.ru.md) · [العربية](docs/configuration.ar.md)

Quick reference:

- **Settings** — `<profile>/settings.json` stores workspaces, language, theme, providers, environment variables, approval mode, and pinned/group state. Settings and generated files are written atomically with backups where applicable.
- **Custom providers** — configured in Settings → Models & keys and rendered to `<agentDir>/models.yml`; a validation pass through `omp models --json` runs before saving. Environment variables (for example `DEEPSEEK_API_KEY=...`) are injected into the kernel process.
- **omp settings** — the omp settings section of the dialog reads and writes `<agentDir>/config.yml` through omp's own registry, covering the full `omp config list/get/set/reset` surface, with search, validation, reset, and hidden-value handling. `approvalMode` stays in sync with `tools.approvalMode`.
- **Capabilities** — skills, agents, and MCP servers live under `<agentDir>/skills/`, `<agentDir>/agents/`, and `<agentDir>/mcp.json`; display metadata is in `<profile>/capabilities.json`. Imported connectors start disabled; connector `env`/`headers` are stored in plain text in `mcp.json`.
- **Data safety** — the app never reads `~/.omp`, keeps kernel processes on isolated paths, restricts navigation and `openPath` allowlists, and ships a production CSP injected at build time.

## Known limitations

- Packages are portable directories built for the host platform with `@electron/packager`, also wrapped as native installers (per-user NSIS `.exe`, `.dmg`, `.deb`). macOS builds are ad-hoc signed, not notarized.
- Linux packaging depends on `node-pty/build/Release/pty.node` built during `npm ci`; macOS/Linux screenshots depend on system screen-recording permission and a desktop session (Wayland may fall back to Electron `desktopCapturer`).
- omp `form` prompts are not rendered yet; `ask` is supported. Voice input (STT) is not connected.
- WorkBuddy cloud features (skill/expert/connector marketplace, cloud sync and sharing, expert teams, publishing review, cloud security scanning, server-side connector authorization, cloud schedules/tasks, WeCom/Feishu connectors, computer-use plugins) are not reproduced. The capability center supports local folder/ZIP imports and custom definitions, not a remote marketplace; local OAuth flow is not provided (use headers/env tokens or complete credentials manually after importing a connector package); expert imports support single-agent packages only (`members` teams are rejected), package hooks/bin are preserved but not executed, and "Ask only" maps to `/plan on` for a new session.
- Connector health checks run in a separate Bun helper and report the latest test result, not live kernel state. Connector changes require a kernel restart; a running task restarts the kernel after it finishes. Skills/experts reload through `/reload`.
- Read-only skill/expert sources (project, extension, built-in, other agent directories) can be enabled or disabled but not edited or deleted. Skill/expert toggles write omp config keys (`disabledExtensions`/`enabledExtensions`, `task.disabledAgents`, `skills.manualSkills`).
- Worktrees at the old `<profile>/worktrees` location are not migrated automatically; old sessions remain openable but are excluded from bulk cleanup, and diagnostics show a warning.
- The Windows native addon uses the prebuilt npm package `@oh-my-pi/pi-natives-win32-x64@19.8.16`. Rebuilding Rust parts requires Bun 1.5.0 (`bun --cwd=packages/natives run build`).

## License and notices

- Project code is MIT licensed (see [`LICENSE`](LICENSE)); embedded omp source is MIT licensed (see `vendor/oh-my-pi/LICENSE`) with changes recorded in `vendor/oh-my-pi/OMPBUDDY_VENDOR.md`.
- Brand names, logos, colors, and copy guidelines live in [`brand/README.md`](brand/README.md); brand assets are best reused with CC BY 4.0 attribution.
- OmpBuddy is an independent open-source project built on omp; it is not affiliated with or endorsed by Stencil Labs or Tencent WorkBuddy. WorkBuddy was used only as an interface interaction reference, and this project contains no WorkBuddy code or assets.
