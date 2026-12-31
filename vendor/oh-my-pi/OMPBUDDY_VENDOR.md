# Vendored omp (oh-my-pi)

- Upstream: https://github.com/can1357/oh-my-pi
- Version: 19.8.16
- Commit: a29b43a06307c6ecbffb0a64b6abe53f7d8b2142 (2026-12-29, branch main)
- License: MIT (see `LICENSE`)
- `.git` removed: this directory is a vendored source snapshot, not a submodule.

## Runtime artifacts (not upstream source)

- `node_modules/`: installed with Bun 1.5.0 via `npm run vendor:install` (`bun install --frozen-lockfile`). Not tracked; a fresh clone must run it before `npm run dev` or `npm run package`.
- `packages/natives/native/pi_natives.win32-x64.node`: prebuilt N-API addon taken from npm package
  `@oh-my-pi/pi-natives-win32-x64@19.8.16` (the local Cargo/Bazel build was aborted).
- Runtime `bun.exe` lives at `vendor/runtime/bun/bun.exe` (Bun 1.5.0, downloaded from GitHub releases).

## OmpBuddy patches

1. `packages/utils/src/dirs.ts` — `getBaseConfigRoot()` honors an absolute `PI_CONFIG_ROOT`
   environment variable so the embedded kernel's config root can live under OmpBuddy's userData
   instead of `~/.omp`. Forced by `electron/omp/kernel.ts` after all user env vars.
2. `packages/coding-agent/src/modes/rpc/` — added the `get_jobs` and `cancel_job` RPC commands
   (`rpc-mode.ts`, `rpc-types.ts`, `rpc-client.ts`, `wire/commands.ts`, `wire/state.ts`, plus
   regenerated `rpc-wire.*` and SDK wire files) so OmpBuddy can list and stop the session's
   running background jobs via `session.getAsyncJobSnapshot()` / `session.cancelAsyncJob()`.
   Covered by `test/rpc-jobs.test.ts` and `test/fixtures/jobs-rpc-agent.ts`.
3. `packages/coding-agent/src/modes/rpc/` + `src/tools/resolve.ts` — added the `resolve_pending`
   RPC command (`rpc-mode.ts`, `rpc-types.ts`, `wire/commands.ts`, plus regenerated
   `rpc-wire.*` and SDK wire files) and exported `resolvePendingAction` so OmpBuddy's
   `ast_edit` review card can accept/discard a staged preview without a model turn.

No other upstream files were modified.
