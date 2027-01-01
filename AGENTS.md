# Repository Guidelines

## Project Overview

OmpBuddy is an open-source desktop coding agent (Electron 37 + React 18 + TypeScript + Vite 6) for Windows, macOS, and Linux, built on the vendored **oh-my-pi (`omp` 19.8.16)** kernel. The omp source is embedded as the execution kernel; OmpBuddy does not invoke a locally installed `omp` or read/write `~/.omp`. Brand assets and usage rules live in `brand/` (`brand/README.md`); internal IPC/env prefixes remain `pibuddy:` / `PB_*` for compatibility.

## Architecture & Data Flow

Two-process Electron app with `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`.

```
Renderer (src/App.tsx) → src/bridge.ts (window.pibuddy) → electron/preload.ts
  → ipcRenderer.invoke("pibuddy:*")
  → electron/main.ts (ipcMain.handle) → per-workspace OmpKernel (electron/omp/kernel.ts)
  → bun.exe vendor/oh-my-pi/packages/coding-agent/src/cli.ts --mode rpc-ui
  → omp JSONL RPC v2 (rpc_chunk reassembly) → "frame" events → webContents.send → renderer
```

- **IPC contract**: handlers return `IpcResult<T>` (`{ ok: true, data } | { ok: false, error }`); `unwrap()` in `src/bridge.ts` throws on failure. Renderer catches errors and shows toasts.
- **Kernel lifecycle**: one `OmpKernel` per resolved workspace path (case-insensitive on win32), cached in `main.ts`. Kernel events are pushed as `pibuddy:frame`; `response` frames are matched by id to pending promises (60s default, 90s IPC, 120s `get_available_models`).
- **Data isolation (critical)**: every kernel child process gets `PI_CONFIG_ROOT=<userData>/omp` and `PI_CODING_AGENT_DIR=<userData>/omp/agent` injected after filtering host `PB_*`/`PI_*`/`OMP_*` env and stripping reserved keys (`PI_CONFIG_ROOT`, `PI_CODING_AGENT_DIR`, `PI_CONFIG_DIR`, `PI_PROFILE`, `OMP_PROFILE`, `PI_NO_PTY`) from user settings env, plus `PI_NO_PTY=1`. Paths come from `electron/paths.ts`: debug (dev / `out/debug`) uses `%APPDATA%/OmpBuddy-debug`, prod uses `%APPDATA%/OmpBuddy`; worktrees live in `%LOCALAPPDATA%/OmpBuddy[-debug]/worktrees`, default workspaces in `~/OmpBuddy[-debug]/workspaces`; unpackaged builds may override all dirs with absolute `PB_HOME`. App-owned env vars use the `PB_*` prefix only.
- **Single vendored patch**: `vendor/oh-my-pi/packages/utils/src/dirs.ts` (`getBaseConfigRoot()` honors absolute `PI_CONFIG_ROOT`). Avoid modifying other vendored files unless unavoidable; document changes in `vendor/oh-my-pi/OMPBUDDY_VENDOR.md`.
- **Settings**: persisted to `<userData>/settings.json`; custom providers are rendered to `<agentDir>/models.yml`; built-in keys are passed as process env vars; `mcp.json` and `agents/*.md` live under `<agentDir>`.

## Key Directories

- `electron/` — main process: window/lifecycle, IPC handlers, path/variant resolution (`paths.ts`), kernel management (`omp/kernel.ts`), settings store, JSONL session scanner.
- `out/debug/`, `out/prod/` — variant build outputs (`renderer/`, `electron/`, `package.json`, `variant.json`, both gitignored).
- `src/` — React renderer: `App.tsx` is the root state machine; `components/` are presentational with callback props; `lib/messages.ts` normalizes messages/tool output; `styles/` holds plain CSS; `types.ts` mirrors electron-side types manually.
- `brand/` — OmpBuddy brand guide (`README.md`), SVG/PNG assets, `icon.ico`, `icon.icns`, favicon, social card. `src/components/Logo.tsx` mirrors `brand/svg/icon.svg`; `public/favicon.*` are copied from `brand/`.
- `scripts/` — `build.mjs` (variant electron/renderer builds + bundle metadata), `dev.mjs` (build debug electron + Vite on port 5273 + Electron), `start-prod.mjs` (guarded prod smoke requiring `PB_HOME`), `package.mjs` (`@electron/packager` from `out/prod`, host-platform portable output with OmpBuddy icons/metadata).
- `vendor/oh-my-pi/` — embedded omp source with its own Bun workspace, tests, and tooling; do not mix its conventions with root OmpBuddy code.
- `vendor/runtime/bun/bun.exe` — Bun 1.5.0 used only to run the embedded kernel (tracked via Git LFS).

## Development Commands

```bash
npm install
npm run vendor:install  # install vendor/oh-my-pi deps with embedded Bun (fresh clone)
npm run dev        # Vite + Electron dev (debug variant, PB_DEV_URL/PB_DEV injected)
npm run typecheck  # tsc renderer + electron, --noEmit
npm run build:debug # out/debug (sourcemaps)
npm run build:prod  # out/prod
npm test           # build debug electron + node --test tests/*.test.cjs
npm start          # electron out/debug (requires prior build:debug)
npm run package    # build:prod + package to release/OmpBuddy-win32-x64/OmpBuddy.exe
```

Useful env overrides (unpackaged builds only): `PB_HOME` (absolute; overrides all runtime dirs), `PB_DEFAULT_CWD`, `PB_BUN`, `PB_OMP_CLI`. `PB_DEV_URL` is honored only with `PB_DEV=1` and a loopback URL.

## Code Conventions & Common Patterns

- **TypeScript**: strict mode everywhere; extensionless relative imports; no path aliases. Renderer is ESM (`moduleResolution: bundler`, `jsx: react-jsx`); Electron main is CommonJS output to `out/<variant>/electron/`.
- **Naming**: PascalCase components/types, camelCase functions/variables, kebab-ish IPC channels prefixed `pibuddy:` (e.g. `pibuddy:frame`), Chinese UI strings.
- **State**: plain React hooks in `App.tsx` (`useState`/`useRef`/`useCallback`); refs mirror state for kernel event callbacks. No state library, context, CSS framework, or DI container. Prefer adding to existing patterns rather than introducing new ones.
- **Error handling**: never throw raw across IPC; wrap in `IpcResult<T>` and convert errors via message string. Hand-rolled validation in `electron/store.ts` (`normalizeSettings`, env key/approval-mode checks) — no validation library.
- **Async**: `async/await`; `Promise.all` for independent kernel queries; kernel request map + timeouts; session list refresh debounced ~350ms.
- **Types**: renderer and electron types are duplicated manually (`src/types.ts` vs electron types); keep both sides in sync when changing payloads.
- **Message handling**: untyped kernel payloads are parsed with local `parse*` helpers in `App.tsx`; tool/history normalization lives in `src/lib/messages.ts`.

## Important Files

- `electron/main.ts` — app lifecycle, single-instance lock, profile `userData`/`sessionData` setup, IPC surface, kernel registry.
- `electron/paths.ts` — pure variant/path resolution (tested): profile dirs, worktrees, workspaces, `PB_*` overrides.
- `electron/omp/kernel.ts` — child process spawn, env isolation, JSONL framing, `rpc_chunk` reassembly, protocol v2 handshake, request timeouts.
- `electron/preload.ts` — `window.pibuddy` typed bridge.
- `electron/store.ts` — `SettingsStore`, settings normalization, `models.yml` rendering.
- `electron/sessions.ts` — scans `<agentDir>/sessions/**/*.jsonl` (depth 3), head 64 KiB parse, hides empty sessions.
- `src/App.tsx` — all renderer state and kernel event dispatching; most feature work starts here.
- `src/bridge.ts` — IPC wrappers and `unwrap`.
- `src/types.ts` — shared renderer/IPC data shapes.
- `vite.config.mts`, `tsconfig.json`, `tsconfig.electron.json` — renderer build vs Electron build split.
- `scripts/dev.mjs`, `scripts/package.mjs` — dev launcher and win32-x64 packager.

## Runtime/Tooling Preferences

- **Package manager/runtime**: npm + Node >= 22.12 (`engines` in `package.json`, required by `@electron/packager`; no `packageManager` pinned). Electron pinned `37.10.3`; Vite 6, TypeScript 5.7.
- **Fresh clone**: run `git lfs install && git lfs pull`, `npm install`, then `npm run vendor:install`. `scripts/dev.mjs` and `scripts/package.mjs` call `assertVendorReady()` from `scripts/vendor.mjs` and fail fast if `bun.exe`, the native addon, or `vendor/oh-my-pi/node_modules` is missing/LFS-pointer.
- **Target platform**: Windows, macOS, and Linux (x64 / arm64); Windows/macOS packaging embeds `brand/icon.ico` / `brand/icon.icns`, Linux sets the window icon from `brand/png/icon-512.png`. Dev/package require `vendor/oh-my-pi` dependencies and `vendor/runtime/bun/bun.exe` (or `vendor:install` platform download). Packaging flips Electron fuses (`RunAsNode`, `NODE_OPTIONS`, CLI inspect off) and keeps the installer small by: excluding upstream vendor tests/site/bench/docs plus build toolchain dirs (`crates/`, `assets/`, `sdk/`, `scripts/`, Bazel/Nix glue), stripping the `pi_natives` addon when `llvm-strip`/`strip` is available (set `OMPBUDDY_STRIP` to override), pruning the duplicated `node_modules/@oh-my-pi/*` workspace copies (links are recreated at kernel spawn by `electron/omp/vendorLinks.ts`), copying only the host platform's `node-pty` prebuilds without PDBs, and trimming unused Electron locales/software-Vulkan fallback files. Re-verify `PRUNE_VENDORED_PACKAGES` in `scripts/vendor-prune.mjs` whenever the vendored omp tree is upgraded — a package that becomes a runtime dependency but stays on that list crashes the packaged kernel on startup.
- **Lint/format**: none at root (no ESLint/Prettier/Biome config or script). Match surrounding style; keep diffs small.
- **Vendored omp**: has its own Bun/oxlint/oxfmt/Rust tooling under `vendor/oh-my-pi`; only use Bun 1.5.0 if rebuilding natives (`bun --cwd=packages/natives run build`).

## Testing & QA

- Root tests use Node's built-in `node:test` against compiled `out/debug/electron/*.js`: `tests/core.test.cjs` covers settings normalization/atomic recovery, `models.yml` quoting, session rename safety, and kernel env isolation; `tests/paths.test.cjs` covers variant/profile path isolation and `PB_*` overrides. Run `npm test` (runs debug electron build first). Required verification after changes: `npm run typecheck`, `npm test`, and `npm run build:debug` / `npm run build:prod`; manual smoke via `npm run dev` for UI/kernel changes.
- No lint/format or coverage config at root. Add tests only for risky pure logic; follow existing minimal-diff style.
- Vendored `vendor/oh-my-pi` tests are upstream Bun tests (`bun test`, `bun run test`, `bun run check:ts`), not OmpBuddy's regression suite. If touching vendored code, run the narrowest relevant upstream test with `vendor/runtime/bun/bun.exe`.
- Security invariants: context isolation + sandbox on, navigation/window-open denied except the app entry/dev origin, production CSP injected by `vite.config.mts`, `openPath` limited to directories/safe extensions, kernels receive isolated `PI_CONFIG_ROOT`/`PI_CODING_AGENT_DIR` with reserved keys stripped from settings env, packaged builds ignore `PB_BUN`/`PB_OMP_CLI`/`PB_DEV_URL`, and settings/session writes are atomic with backup fallback.
- Known documented limitations (do not "fix" as bugs): no `form` UI rendering, STT placeholder only, cloud marketplace/connectors omitted, portable directory only (no installer).
