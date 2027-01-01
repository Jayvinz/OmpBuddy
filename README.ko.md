<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/svg/logo-horizontal-tagline-dark.svg">
    <img src="brand/svg/logo-horizontal-tagline.svg" width="560" alt="OmpBuddy — 오픈 소스 버디와 함께하는 코드와 일상 업무.">
  </picture>
</p>

<h1 align="center">OmpBuddy</h1>

<p align="center">omp를 기반으로 구축된 오픈 소스 데스크톱 코딩 에이전트 — 코드, 일상 업무, 오피스 작업을 위해.</p>

<p align="center"><a href="https://ompbuddy.atoken.tech">ompbuddy.atoken.tech</a> · <a href="https://github.com/Jayvinz/OmpBuddy/releases">Releases</a></p>

<p align="center"><a href="README.md">English</a> · <a href="README.zh-CN.md">简体中文</a> · <a href="README.zh-TW.md">繁體中文</a> · <a href="README.ja.md">日本語</a> · <strong>한국어</strong> · <a href="README.ru.md">Русский</a> · <a href="README.ar.md">العربية</a></p>

영어가 이 문서의 기본 버전이자 정본입니다. 번역본은 정본보다 늦어질 수 있습니다.

OmpBuddy는 [oh-my-pi](https://github.com/can1357/oh-my-pi)(`omp`) 코딩 에이전트의 오픈 소스 데스크톱 버전입니다. Electron 앱에 omp 소스를 실행 커널로 직접 내장하므로, OmpBuddy는 로컬에 설치된 `omp`를 호출하지 않으며 `~/.omp`를 읽거나 쓰지 않습니다. Windows, macOS, Linux에서 실행되며 로컬 우선(local-first) 방식입니다. 앱 데이터, 자격 증명, 세션은 사용자의 컴퓨터에 남고, 모델 요청은 사용자가 구성한 제공자에게만 전송됩니다.

인터페이스는 데스크톱 워크플로에 맞게 설계되었습니다. 터미널 수준의 에이전트 기능을 유지하면서 문서, 파일, Git, 일상 작업을 위한 워크스페이스를 추가합니다. UI는 7개 언어로 제공됩니다: 영어, 중국어 간체, 중국어 번체, 일본어, 한국어, 러시아어, 아랍어(RTL).

<p align="center">
  <img src="docs/assets/ompbuddy-main-window.png" alt="OmpBuddy 메인 창" width="860">
</p>

## 기능

- **세션 및 워크스페이스** — 세션을 생성, 재개, 이름 변경, 고정, 삭제하고 워크스페이스 그룹으로 정리합니다. 그룹과 고정 항목을 드래그 앤 드롭으로 재정렬하고, 그룹 간에 작업을 이동하고, 일괄 작업을 실행하고, 모든 세션을 검색하고 빠르게 전환할 수 있습니다.
- **채팅 및 도구** — 스트리밍 응답과 사고 과정, 구문 강조가 포함된 Markdown, 이미지 및 파일 첨부, 스크린샷 질문, 모델 및 사고 수준 선택기, 컨텍스트 사용량 분석, 승인 요청, 실시간 도구 카드, 목표/루프 상태, omp TUI를 내장한 압축형 CLI 터미널 모드.
- **오른쪽 워크벤치** — 워크스페이스 파일 트리 및 미리보기, Git 변경 사항(통합/분할 diff, 스테이지/스테이지 해제/버리기/복원/삭제, 커밋, 푸시), 여러 터미널, 내장 브라우저, 임시 사이드 대화.
- **Git 및 워크트리** — 브랜치 검색, 로컬/원격 브랜치, pull, 더티 워크트리 보호 기능이 있는 브랜치 전환, 안전한 일괄 정리 미리보기를 갖춘 작업별 격리 워크트리.
- **기능 센터** — 사이드바에서 스킬, 전문가(서브에이전트), MCP 커넥터를 관리합니다. 정의를 생성하거나 편집하고, 로컬 폴더, ZIP, 전문가 패키지, 커넥터 플러그인 패키지 또는 일반 `mcp.json`을 가져오고, 저장 전에 검증하고, 실제 구성으로 커넥터를 테스트하고, 덮어쓸 때 백업을 유지하고, 외부 변경을 감시하고, omp를 통해 스킬/전문가를 재로드합니다.
- **자동화 및 워크플로** — 프롬프트(새 세션 또는 재사용 세션)나 셸 명령을 실행하는 일회성, 간격, cron 자동화와 실행 기록, 알림, 시간 초과, 누락 실행 복구. 여기에 목표/루프 제어, 메모리 센터, 모델 역할, 어드바이저 모델이 더해집니다.
- **모델 및 권한** — `models.yml`로 렌더링되는 사용자 정의 모델 제공자, 환경 변수 주입, 기본 모델 및 모델 역할, omp에 매핑되는 네 가지 승인 모드, 검증 및 재로드 기능이 있는 전체 omp 설정 편집기.
- **로컬 및 격리** — 워크스페이스당 하나의 omp 커널, 격리된 구성/프로필 디렉터리, 백업이 포함된 원자적 설정 쓰기, 호스트 `~/.omp` 프로필에 대한 접근 없음.
- **모양 및 언어** — 라이트, 다크, 시스템 및 명명된 테마; 아랍어(RTL)를 포함한 7개 UI 언어.

## 빠른 시작

요구 사항:

- Node.js `>= 22.12` 및 npm.
- Linux: 첫 `npm install` 중 `node-pty`를 빌드하기 위한 `python3`, `make`, `g++`.
- Git LFS는 선택 사항: LFS 런타임 아티팩트가 없으면 `npm run vendor:install`이 npm에서 현재 플랫폼용 Bun과 `pi_natives` 네이티브 애드온을 다운로드합니다. Windows에서는 다운로드한 Bun이 `vendor/runtime/bun/downloads/`에 저장되어 LFS 추적 파일을 건드리지 않습니다.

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

`npm run package`는 `release/OmpBuddy-<platform>-<arch>/`에 호스트 플랫폼용 포터블 디렉터리(Windows `OmpBuddy.exe`, macOS `OmpBuddy.app`, Linux `OmpBuddy`)와 네이티브 설치 프로그램(Windows NSIS `.exe`, macOS `.dmg`, Linux `.deb`)을 생성합니다. CI는 Windows, Linux, macOS용 아카이브와 설치 프로그램도 게시합니다(Windows NSIS `.exe`와 macOS arm64 + x64 `.dmg`는 Linux runner에서 교차 빌드). [Releases](https://github.com/Jayvinz/OmpBuddy/releases)를 참고하세요.

## 데이터 및 격리

| 도메인 | 위치 | 비고 |
| --- | --- | --- |
| 호스트 omp | `~/.omp` | 읽거나 쓰지 않음 |
| OmpBuddy debug | Windows: `%APPDATA%\OmpBuddy-debug` 및 `%LOCALAPPDATA%\OmpBuddy-debug\worktrees`; macOS: `~/Library/Application Support/OmpBuddy-debug`; Linux: `~/.config/OmpBuddy-debug` | `npm run dev`, `out/debug`, `npm start`; `PB_HOME`은 비패키지 빌드에만 적용 |
| OmpBuddy prod | Windows: `%APPDATA%\OmpBuddy` 및 `%LOCALAPPDATA%\OmpBuddy\worktrees`; macOS: `~/Library/Application Support/OmpBuddy`; Linux: `~/.config/OmpBuddy` | `out/prod` 및 패키지 빌드(항상 prod) |

- 각 프로필에는 `settings.json`, `omp/`(`PI_CONFIG_ROOT`), `omp/agent/`(`PI_CODING_AGENT_DIR`), `logs/`가 포함됩니다.
- 기본 워크스페이스는 `~/OmpBuddy/workspaces`(prod) 및 `~/OmpBuddy-debug/workspaces`(debug) 아래에 있습니다.
- 커널은 항상 `PI_CONFIG_ROOT=<profile>/omp`, `PI_CODING_AGENT_DIR=<profile>/omp/agent`, `PI_NO_PTY=1`을 전달받습니다. 호스트의 `PB_*`, `PI_*`, `OMP_*` 변수는 제거되며, `settings.json`은 예약된 키를 재정의할 수 없습니다.
- `PB_*` 변수(`PB_HOME`, `PB_DEFAULT_CWD`, `PB_BUN`, `PB_OMP_CLI`, `PB_DEV_URL`)는 비패키지 빌드에만 적용됩니다. `npm run start:prod`는 실제 prod 프로필을 건드리지 않도록 `PB_HOME`이 절대 경로여야 합니다.

## 아키텍처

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

커널 체인은 다음과 같습니다: 렌더러 → preload IPC → `OmpKernel` → `bun vendor/oh-my-pi/packages/coding-agent/src/cli.ts --mode rpc-ui` → omp JSONL RPC v2(청크 재조립) → 렌더러로 다시 푸시되는 이벤트.

벤더링된 omp 소스에 대한 유일한 변경은 `vendor/oh-my-pi/packages/utils/src/dirs.ts`의 `getBaseConfigRoot()`가 절대 경로 `PI_CONFIG_ROOT`를 따르도록 하는 것이며, 이를 통해 모든 커널이 OmpBuddy 프로필 안에 유지됩니다.

## 구성 및 문서

- [구성 참조](docs/configuration.ko.md) — 디렉터리 레이아웃, 환경 변수, `settings.json` 스키마, 내장 omp 구성(`models.yml`, `config.yml`, `mcp.json`, 스킬/에이전트), 워크스페이스 및 워크트리, 빌드/패키징 설정, 런타임 보안 상수.
- 번역: [English](docs/configuration.md) · [简体中文](docs/configuration.zh-CN.md) · [繁體中文](docs/configuration.zh-TW.md) · [日本語](docs/configuration.ja.md) · [한국어](docs/configuration.ko.md) · [Русский](docs/configuration.ru.md) · [العربية](docs/configuration.ar.md)

빠른 참조:

- **설정** — `<profile>/settings.json`에 워크스페이스, 언어, 테마, 제공자, 환경 변수, 승인 모드, 고정/그룹 상태가 저장됩니다. 설정과 생성된 파일은 해당하는 경우 백업과 함께 원자적으로 기록됩니다.
- **사용자 정의 제공자** — 설정 → 모델 및 키에서 구성되고 `<agentDir>/models.yml`로 렌더링됩니다. 저장 전 `omp models --json`을 통한 검증이 실행됩니다. 환경 변수(예: `DEEPSEEK_API_KEY=...`)는 커널 프로세스에 주입됩니다.
- **omp 설정** — 대화상자의 omp 설정 섹션은 omp 자체 레지스트리를 통해 `<agentDir>/config.yml`을 읽고 씁니다. 검색, 유효성 검사, 초기화, 숨겨진 값 처리를 포함해 전체 `omp config list/get/set/reset` 범위를 다룹니다. `approvalMode`는 `tools.approvalMode`와 동기화된 상태로 유지됩니다.
- **기능** — 스킬, 에이전트, MCP 서버는 `<agentDir>/skills/`, `<agentDir>/agents/`, `<agentDir>/mcp.json` 아래에 있으며, 표시 메타데이터는 `<profile>/capabilities.json`에 있습니다. 가져온 커넥터는 비활성 상태로 시작하며, 커넥터의 `env`/`headers`는 `mcp.json`에 평문으로 저장됩니다.
- **데이터 안전성** — 앱은 `~/.omp`를 절대 읽지 않고, 커널 프로세스를 격리된 경로에 유지하고, 탐색 및 `openPath` 허용 목록을 제한하며, 빌드 시 주입되는 프로덕션 CSP를 포함합니다.

## 알려진 제한 사항

- 패키지는 `@electron/packager`로 호스트 플랫폼용으로 빌드된 포터블 디렉터리이며, 네이티브 설치 프로그램(사용자별 설치 NSIS `.exe`, macOS `.dmg`, Linux `.deb`)으로도 패키징됩니다. macOS 빌드는 애드혹 서명되며 공증(notarization)되지 않습니다.
- Linux 패키징은 `npm ci` 중에 빌드된 `node-pty/build/Release/pty.node`에 의존합니다. macOS/Linux 스크린샷은 시스템 화면 기록 권한과 데스크톱 세션에 의존합니다(Wayland는 Electron `desktopCapturer`로 대체될 수 있습니다).
- omp `form` 프롬프트는 아직 렌더링되지 않습니다. `ask`는 지원됩니다. 음성 입력(STT)은 연결되어 있지 않습니다.
- WorkBuddy 클라우드 기능(스킬/전문가/커넥터 마켓플레이스, 클라우드 동기화 및 공유, 전문가 팀, 게시 검토, 클라우드 보안 스캔, 서버 측 커넥터 승인, 클라우드 스케줄/작업, WeCom/Feishu 커넥터, computer-use 플러그인)은 재현되지 않았습니다. 기능 센터는 로컬 폴더/ZIP 가져오기와 사용자 정의 정의를 지원하며 원격 마켓플레이스는 지원하지 않습니다. 로컬 OAuth 흐름은 제공되지 않습니다(헤더/env 토큰을 사용하거나 커넥터 패키지를 가져온 뒤 자격 증명을 수동으로 완료하세요). 전문가 가져오기는 단일 에이전트 패키지만 지원합니다(`members` 팀은 거부됨). 패키지 훅/바이너리는 보존되지만 실행되지 않으며, "Ask only"는 새 세션에 대해 `/plan on`으로 매핑됩니다.
- 커넥터 상태 검사는 별도의 Bun 헬퍼에서 실행되며 실시간 커널 상태가 아니라 최신 테스트 결과를 보고합니다. 커넥터 변경은 커널 재시작이 필요하며, 작업이 실행 중이면 완료 후 커널이 재시작됩니다. 스킬/전문가는 `/reload`를 통해 재로드됩니다.
- 읽기 전용 스킬/전문가 소스(프로젝트, 확장, 기본 제공, 다른 에이전트 디렉터리)는 활성화/비활성화할 수 있지만 편집하거나 삭제할 수 없습니다. 스킬/전문가 토글은 omp 구성 키(`disabledExtensions`/`enabledExtensions`, `task.disabledAgents`, `skills.manualSkills`)에 기록됩니다.
- 이전 `<profile>/worktrees` 위치의 워크트리는 자동으로 마이그레이션되지 않습니다. 기존 세션은 계속 열 수 있지만 일괄 정리에서 제외되며, 진단 페이지에 경고가 표시됩니다.
- Windows 네이티브 애드온은 미리 빌드된 npm 패키지 `@oh-my-pi/pi-natives-win32-x64@19.8.16`을 사용합니다. Rust 부분을 재빌드하려면 Bun 1.5.0이 필요합니다(`bun --cwd=packages/natives run build`).

## 라이선스 및 고지

- 프로젝트 코드는 MIT 라이선스입니다([`LICENSE`](LICENSE) 참조). 내장된 omp 소스는 MIT 라이선스이며([`vendor/oh-my-pi/LICENSE`](vendor/oh-my-pi/LICENSE) 참조), 변경 사항은 `vendor/oh-my-pi/OMPBUDDY_VENDOR.md`에 기록되어 있습니다.
- 브랜드 이름, 로고, 색상 및 카피 가이드라인은 [`brand/README.md`](brand/README.md)에 있습니다. 브랜드 자산은 CC BY 4.0 저작자 표시와 함께 재사용하는 것이 좋습니다.
- OmpBuddy는 omp를 기반으로 만든 독립 오픈 소스 프로젝트이며, Stencil Labs 또는 Tencent WorkBuddy와 제휴하거나 이들의 보증을 받지 않습니다. WorkBuddy는 인터페이스 상호 작용 참고로만 사용되었으며, 이 프로젝트에는 어떤 WorkBuddy 코드나 자산도 포함되어 있지 않습니다.