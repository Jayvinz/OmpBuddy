# OmpBuddy 구성 참조

[← README로 돌아가기](../README.ko.md)

<p><a href="configuration.md">English</a> · <a href="configuration.zh-CN.md">简体中文</a> · <a href="configuration.zh-TW.md">繁體中文</a> · <a href="configuration.ja.md">日本語</a> · <strong>한국어</strong> · <a href="configuration.ru.md">Русский</a> · <a href="configuration.ar.md">العربية</a></p>

영어가 이 문서의 기본 버전이자 정본입니다. 번역본은 정본보다 늦어질 수 있습니다.

이 문서는 OmpBuddy가 사용하는 모든 구성 영역을 다룹니다: 디렉터리 레이아웃, 환경 변수, 구성 파일 스키마, 내장 omp 커널 구성, 워크스페이스/워크트리 규칙, 빌드/패키징 구성. 경로 해석의 소스 오브 트루스는 `electron/paths.ts`입니다.

## 1. 세 개의 격리된 도메인

| 도메인 | 루트 | 비고 |
| --- | --- | --- |
| 호스트 omp | `%USERPROFILE%\.omp` (`~/.omp`) | 읽거나 쓰지 않음; 커널 프로세스는 `PI_CONFIG_ROOT`를 통해 격리됨 |
| OmpBuddy debug | `%APPDATA%\OmpBuddy-debug` + `%LOCALAPPDATA%\OmpBuddy-debug\worktrees` | `npm run dev`, `out/debug`, `npm start` |
| OmpBuddy prod | `%APPDATA%\OmpBuddy` + `%LOCALAPPDATA%\OmpBuddy\worktrees` | `out/prod` 및 패키지 빌드; 패키지 모드는 항상 prod |

변형(variant) 해석(`resolveVariant`):

1. `app.isPackaged === true` → `prod`;
2. 그렇지 않으면 `<bundleDir>/variant.json`(`out/<variant>/variant.json`)을 읽습니다. 파일이 없거나 유효하지 않으면 오류와 함께 중단됩니다.

패키지된 애플리케이션은 `OB_HOME`, `OB_DEFAULT_CWD`, `OB_BUN`, `OB_OMP_CLI`, `OB_DEV_URL`를 무시하고 항상 실제 prod 프로필을 사용합니다.

## 2. 디렉터리 레이아웃(각 프로필 내부)

| 경로 | 소유자 | 내용 |
| --- | --- | --- |
| `<profile>/settings.json` | OmpBuddy | 기본 구성, 5절 참조 |
| `<profile>/settings.json.bak` | OmpBuddy | 마지막으로 성공한 구성(읽기 실패 시 최선 노력(fallback) 대체본) |
| `<profile>/last-good.json` | OmpBuddy | 변경 전 마지막으로 정상 동작한 모델/환경 구성 스냅샷. 커널 시작에 성공하면 지워지며, 재시작을 넘어 검증되지 않은 저장을 되돌리는 데만 사용됨 |
| `<profile>/settings.json.corrupt-*` | OmpBuddy | 파싱할 수 없는 기본 파일을 보존해 기본값이 조용히 덮어쓰지 못하게 함 |
| `<profile>/session-status.json` | OmpBuddy | 세션 실행 상태, 5.4절 참조 |
| `<profile>/sessions-meta.json` | OmpBuddy | 세션 그룹 및 워크트리 메타데이터, 5.5절 참조 |
| `<profile>/automations.json` | OmpBuddy | 자동화 정의 및 실행 기록(`{version:1, automations, runs}`; 자동화당 최대 100회 실행, 출력은 4000자로 잘림). 손상되면 `.corrupt-<ts>`로 이름이 바뀌고 빈 상태로 시작됨 |
| `<profile>/logs/kernel.log` | OmpBuddy | 커널 stderr 추가 전용 로그 |
| `<profile>/omp/` | omp | `PI_CONFIG_ROOT` |
| `<profile>/omp/agent/` | omp | `PI_CODING_AGENT_DIR` |
| `<profile>/omp/agent/models.yml` | OmpBuddy가 생성 | 사용자 정의 모델 제공자, 6.1절 참조 |
| `<profile>/omp/agent/config.yml` | omp | omp 설정, 6.2절 참조 |
| `<profile>/omp/agent/mcp.json` | 사용자/omp | MCP 서버(`mcpServers`와 `disabledServers`/`enabledServers` 재정의), 6.3절 참조 |
| `<profile>/omp/agent/agents/*.md` | 사용자/omp | 구체화된 서브에이전트/전문가 정의, 6.4절 참조 |
| `<profile>/omp/agent/skills/` | 사용자/omp | 스킬 디렉터리, 6.4절 참조 |
| `<profile>/omp/agent/experts/<id>/` | OmpBuddy | 정본 전문가 패키지 사본(`plugin.json`, 에이전트, 자산, 스킬), 6.4절 참조 |
| `<profile>/omp/agent/.ompbuddy-tmp/` | OmpBuddy | 기능 설치 트랜잭션 디렉터리: 각 이름 변경 전에 `journal.json`을 쓰고, 성공 시 `committed` 마커를 쓴 뒤 정리. 시작 시 저널에서 미완료 트랜잭션을 롤백하고 남은 파일을 제거 |
| `<profile>/capabilities.json` | OmpBuddy | 기능 표시 메타데이터(전문가 표시 필드, `ownedSkills`, 커넥터 설명/인증 힌트); 손상되면 무시하고 다시 생성 |
| `<profile>/capability-assets/` | OmpBuddy | 전문가 아바타(≤512 KiB, IPC를 통해 데이터 URL로 반환) |
| `<profile>/capability-packages/` | OmpBuddy | 가져온 커넥터 플러그인 패키지 사본(상대 명령 및 `${PLUGIN_ROOT}` 해석용) |
| `<profile>/capability-data/<id>/` | OmpBuddy | 커넥터 `${PLUGIN_DATA}` 데이터 디렉터리 |
| `<profile>/omp/agent/sessions/**/*.jsonl` | omp | 세션 기록(OmpBuddy는 읽기 전용으로만 스캔하며 제목을 다시 씀) |
| `<profile>/{Cache,Local Storage,IndexedDB,...}` | Electron | 렌더러 저장소; `userData`와 `sessionData`가 모두 `<profile>`을 가리킴 |
| `%LOCALAPPDATA%\<profile>\worktrees\` | OmpBuddy | Git 작업 워크트리(로밍 설정과 동기화되지 않음) |
| `%USERPROFILE%\<profile>\workspaces\` | OmpBuddy | 기본 워크스페이스이자 새 그룹의 루트 |

`<profile>`은 prod에서는 `OmpBuddy`, debug에서는 `OmpBuddy-debug`입니다.

레거시 위치: `<profile>/worktrees`가 존재해도 자동으로 마이그레이션되지 않습니다. 기존 세션은 절대 경로로 계속 열 수 있지만 새 워크트리 루트 아래의 일괄 정리 목록에는 포함되지 않으며, 진단 페이지에 경고가 보고됩니다.

기본 워크스페이스: `<workspaceRoot>`(prod는 `~/OmpBuddy/workspaces`, debug는 `~/OmpBuddy-debug/workspaces`). `settings.json`의 `defaultWorkspace`가 관리되는 기본 워크스페이스와 같으면 시작 시 디렉터리가 생성됩니다. 사용자가 선택한 워크스페이스는 자동으로 생성되지 않습니다.

## 3. 환경 변수

### 3.1 애플리케이션 변수(비패키지 빌드 전용)

| 변수 | 기본값 | 설명 |
| --- | --- | --- |
| `OB_HOME` | — | 절대 경로. 모든 런타임 디렉터리를 재정의: `<OB_HOME>`이 userData가 되고 그 아래에 `omp/`, `logs/`, `worktrees/`, `workspaces/`가 위치함. 상대 경로는 경고와 함께 무시됨 |
| `OB_DEFAULT_CWD` | `<workspaceRoot>` | 절대 경로; 기본 워크스페이스를 재정의. 상대 경로는 경고와 함께 무시됨 |
| `OB_BUN` | `<repo>/vendor/runtime/bun/bun.exe`(없으면 Windows는 `vendor/runtime/bun/downloads/<platform>-<arch>/bun.exe`로 대체) | 비패키지 빌드의 Bun 실행 파일 재정의 |
| `OB_OMP_CLI` | `<repo>/vendor/oh-my-pi/packages/coding-agent/src/cli.ts` | 비패키지 빌드의 omp CLI 진입점 재정의 |
| `OB_DEV_URL` | — | 개발 서버 URL; `OB_DEV=1`이고 URL이 루프백 호스트(`localhost`, `127.0.0.1`, `[::1]`)와 `http:`를 사용할 때만 적용됨 |
| `OB_DEV` | — | `scripts/dev.mjs`가 `1`로 주입; 없으면 `OB_DEV_URL`은 무시됨 |

앱이 읽는 시스템 환경: `APPDATA`(`app.getPath("appData")` 경유), `LOCALAPPDATA`(워크트리 루트; 없거나 상대 경로면 `<profile>/worktrees`로 대체), `USERPROFILE`(`os.homedir()` 경유). `OB_*` 변수는 커널 자식 프로세스에 전달되지 않습니다.

### 3.2 빌드 스크립트 환경

| 변수 | 값 | 설명 |
| --- | --- | --- |
| `OB_BUILD_VARIANT` | `debug` / `prod` | `scripts/build.mjs`가 Vite에 전달해 `out/<variant>/renderer`를 선택; Vite `mode`와 분리됨(항상 프로덕션 의미론) |
| `ELECTRON_GET_USE_PROXY` | 임의 | 앱 설정이 아님; 네트워크가 제한된 환경에서 Electron 패키징이 체크섬을 가져올 때 사용(`HTTPS_PROXY`와 함께) |

### 3.3 커널 자식 프로세스 환경(`buildKernelEnv`)

구성 순서:

1. 호스트 프로세스 환경을 복사한 뒤 모든 `OB_*`, `PI_*`, `OMP_*`와 `ELECTRON_RUN_AS_NODE`, `NODE_OPTIONS`를 제거;
2. `NO_COLOR=1`, `FORCE_COLOR=0` 설정;
3. `settings.json`의 `env` 필드 병합(유효한 키: `^[A-Za-z_][A-Za-z0-9_]*$`; `OB_*`와 예약된 키는 제거; 빈 값은 저장되지 않음; 값은 트리밍 없이 그대로 보존);
4. 격리 변수를 강제.

예약된 키(호스트 환경에서 제거되고, `settings.json` 저장 시 거부되며, 커널에 대해 마지막에 덮어씀):

| 키 | 값 |
| --- | --- |
| `PI_CONFIG_ROOT` | `<profile>/omp` |
| `PI_CODING_AGENT_DIR` | `<profile>/omp/agent` |
| `PI_NO_PTY` | `1` |
| `PI_CONFIG_DIR` | 해제(omp의 기본 구성 디렉터리 이름 변경 방지) |
| `PI_PROFILE` / `OMP_PROFILE` | 해제(omp가 `<PI_CONFIG_ROOT>/profiles/<name>`으로 전환해 가정된 에이전트 디렉터리를 깨뜨리는 것 방지) |
| `NODE_OPTIONS` / `ELECTRON_RUN_AS_NODE` | 해제(런타임 옵션 주입 방지) |

동일한 환경 규칙이 커널 자식 프로세스와 omp 설정 헬퍼(`settings-helper`)에 적용됩니다.

## 4. 커널 실행 인수(고정 구성)

`bun <omp-cli> --mode rpc-ui [--model <defaultModel>] [--approval-mode <approvalMode>]`, 작업 디렉터리는 워크스페이스 절대 경로이며 `windowsHide: true`.

- 프로토콜: omp JSONL RPC v2(`rpc_chunk` 재조립, ready 프레임에 선언된 `maxReassembledFrameBytes`로 상한 적용, 기본 64 MiB).
- 시간 초과: 커널 시작 90초; 일반 RPC 요청 60초; IPC 요청 90초; `get_available_models` 120초; omp 설정 헬퍼 60초.
- `--approval-mode` 값: `yolo`(전체 접근), `write`(기본 권한), `always-ask`(쓰기 및 명령 전에 물음), `always-ask-cached`(기억된 승인). 값이 없거나 잘못되면 기본값은 `write`입니다. `settings.json.approvalMode`를 변경하면 omp의 `tools.approvalMode`도 기록되며, 시작 시 전역 값이 없거나 일관되지 않으면 채워집니다. omp 설정 읽기는 쓰기 부작용이 없습니다.
- 워크스페이스당 커널 프로세스 하나; 커널 키는 win32에서 소문자 경로로 정규화됩니다.

## 5. OmpBuddy 구성 파일

모든 쓰기는 원자적입니다: 고유한 임시 파일을 쓰고, `fsync`한 뒤 이름을 바꿉니다. 실패하면 필요에 따라 대상 파일을 직접 덮어씁니다. `settings.json`은 추가로 `.bak`을 유지합니다(최선 노력). `settings.json`이나 `models.yml` 쓰기가 실패하면 `settings.json`이 롤백되고 오류가 반환됩니다. 기본 파일과 `.bak`이 모두 손상되면 기본 파일을 `settings.json.corrupt-*`로 보존하고 기본값을 사용하며, 설정 페이지에 `appInfo.settingsRecoveryWarning`이 표시됩니다.

### 5.1 `<profile>/settings.json`

| 필드 | 유형 | 기본값/규칙 |
| --- | --- | --- |
| `version` | `1` | 1로 고정 |
| `language` | `"zh-CN" \| "zh-TW" \| "en" \| "ja" \| "ko" \| "ru" \| "ar"` | UI 언어. 잘못된 값은 제거되고 시스템 로캘을 사용; 이 키가 없던 시절에 생성된 설정 파일은 `zh-CN` 유지 |
| `theme` | `string` | `light`, `dark`, `system`, `bamboo-mist`, `warm-paper`, `sea-salt`, `deep-sea` 중 하나; 잘못된 값은 `light`로 정규화 |
| `workspaces` | `string[]` | 트리밍된 절대 경로만; Windows에서는 대소문자 무시로 중복 제거; 비어 있으면 기본 워크스페이스로 기본 설정 |
| `workspaceNames` | `Record<string,string>` | 키는 등록된 워크스페이스 경로(해석된 경로), 값은 공백을 트리밍한 비어 있지 않은 표시 이름; 잘못된 항목은 제거 |
| `pinnedItems` | `{kind:"session"\|"group", id:string}[]` | 그룹 id는 절대 경로로 해석되며 `workspaces`에 존재해야 함; `kind+id`로 중복 제거(그룹 id는 대소문자 무시) |
| `groupSortMode` | `"updatedAt" \| "manual"` | `manual`이 아닌 값은 `updatedAt`이 됨 |
| `groupOrder` | `string[]` | 등록된 워크스페이스만 유지; 목록에 없는 워크스페이스는 `workspaces` 순서로 뒤에 추가 |
| `defaultWorkspace` | `string?` | 해석된 절대 경로; Windows에서는 대소문자 무시로 일치; 없거나 등록되지 않았으면 `workspaces[0]`로 기본 설정 |
| `defaultModel` | `string?` | 레거시 호환 전용: 시작 시 한 번 `<agentDir>/config.yml`의 `modelRoles.default`로 마이그레이션된 뒤 지워짐; 커널은 더 이상 이 필드에서 `--model`을 받지 않음 |
| `approvalMode` | `"yolo" \| "write" \| "always-ask" \| "always-ask-cached"` | 기본값 `write`; 잘못된 값은 `write`로 대체; `--approval-mode`로 전달됨 |
| `thinkingLevel` | `string?` | 허용 값: `off`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max`, `persistent`, `inherit`; `auto`는 미설정으로 처리 |
| `providers` | `CustomProvider[]` | 5.2절 참조 |
| `env` | `Record<string,string>` | 사용자 정의 환경 변수; 예약된 키는 저장 시 거부(3.3절); 커널에 주입할 때 `OB_*`는 제거 |

### 5.2 `providers[]`(`CustomProvider`)

| 필드 | 유형 | 기본값/규칙 |
| --- | --- | --- |
| `id` | `string` | 필수; 저장 시 `^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$`로 검증되며 대소문자 무시로 고유해야 함; 내장 제공자 id와 일치시켜 해당 구성을 재정의할 수 있음 |
| `name` | `string?` | OmpBuddy 표시 레이블 전용; `models.yml`에는 기록되지 않음 |
| `api` | `string?` | 모델이나 `type`을 정의할 때 기본값은 `openai-completions`; 재정의 전용 항목에서는 생략 |
| `type` | `string?` | 네이티브 제공자 엔드포인트 유형(서빙 엔진, 예: `ollama` 또는 `lm-studio`) |
| `baseUrl` | `string?` | `models`를 정의할 때 필수; 재정의 전용 항목에서는 선택 |
| `apiKey` | `string?` | 네이티브 `apiKey` 값: 리터럴, 환경 변수 이름(전체 문자열 일치, 런타임에 omp가 해석), 또는 `!command` |
| `auth` | `"apiKey" \| "none" \| "oauth"`? | 네이티브 `auth`; `none`은 키가 필요 없음 |
| `headers` | `Record<string,string>`? | 네이티브 `headers` |
| `discovery` | `{type, timeoutMs?, injectV1?, advertisedReasoning?}`? | 네이티브 `discovery`(type 열거형은 omp 스키마를 따름) |
| `modelOverrides` / `compat` / `extra` | `object?` | 네이티브 필드 그대로 전달(`extra`는 다른 ProviderConfig 필드를 담음) |
| `models` | `CustomModelConfig[]` | 비어 있을 수 있음(디스커버리나 재정의 구성에 의존) |

`CustomModelConfig`: `id`, `name`(기본값 `id`), `reasoning`(기본값 `true`), `input`(`text|image|audio|video`, 기본값 `["text","image"]`), `contextWindow`(기본값 `128000`), `maxTokens`(기본값 `16384`), `cost`, `compat`, `imageCountBudget`, `kind`, `extra`(전달되는 다른 네이티브 모델 필드). 저장 시 모델 `id`는 비어 있지 않고 공백을 포함하지 않으며 제공자 내에서 고유해야 합니다.

정규화 전에 `settings:save`는 `validateSettingsInput`을 실행해 잘못되거나 중복된 제공자 id, 잘못되거나 중복된 모델 id, 지원되지 않는 사고 수준, 잘못되거나 예약된 환경 변수 이름을 거부합니다. 그런 다음 후보 `providers`와 `env`가 네이티브 `omp models --json`으로 검증됩니다(`electron/omp/models.ts` 참조).

### 5.3 `<agentDir>/models.yml`(생성 파일)

`settings.json.providers`에서 렌더링되며 설정을 저장하거나 시작할 때마다 다시 작성되고, 제공자가 없으면 삭제됩니다. 헤더 주석에는 이 파일이 OmpBuddy가 생성하며 수동 편집은 덮어써진다고 명시되어 있습니다. YAML 문자열은 JSON 큰따옴표 이스케이프를 사용합니다. 구조:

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

저장하기 전에 메인 프로세스는 후보 `providers`를 임시 `PI_CODING_AGENT_DIR`에 렌더링하고 후보 `env`와 함께 네이티브 `omp models --json`을 실행하며, `models.yml validation failed` 같은 경고가 나타나면 저장을 막습니다. 모델/환경을 변경하기 전에 이전 구성이 `<profile>/last-good.json`에 기록되고 `<profile>/backups/models/` 아래에 백업됩니다(10개 사본 유지). 커널 시작이 models.yml/제공자 구성 관련 오류로 실패하면 OmpBuddy는 먼저 메모리 내 스냅샷으로, 그렇지 않으면 `last-good.json`으로 롤백합니다(`config.yml` 오류는 설정을 롤백하지 않음). 커널 시작에 성공하면 `last-good.json`이 지워집니다. 제공자 활성화/비활성화 상태와 omp 설정은 `config.yml`의 `disabledProviders`에 커밋되기 전에 `omp-settings:validate`를 통해 함께 검증됩니다. 기본 모델은 omp `setModelRole`을 호출하는 단일 `model-role` 헬퍼 작업을 통해 `modelRoles.default`에 기록됩니다. 모델 연결 테스트는 초안 `providers`, `env`, 현재 워크스페이스, 선택된 자격 증명 모드를 사용합니다.

### 5.4 `<profile>/session-status.json`

```json
{
  "version": 1,
  "sessions": {
    "<sessionId>": { "status": "working|completed|failed|pending|planning", "updatedAt": 0, "reason": "…" }
  }
}
```

로드 시 남아 있는 `working` / `pending` / `planning` 상태는 `reason: "interrupted"`와 함께 `failed`로 다시 작성됩니다. 파일이 없거나 손상되면 빈 상태로 시작합니다.

### 5.5 `<profile>/sessions-meta.json`

`Record<sessionId, SessionMetaEntry>`:

| 필드 | 설명 |
| --- | --- |
| `sessionId` | 기본 키(트리밍된 비어 있지 않은 문자열) |
| `groupCwd` | 작업이 속한 워크스페이스 그룹의 절대 경로; 빈 문자열이면 그룹에서 명시적으로 제거 |
| `worktree` | 선택: `{ path, branch, baseBranch, repoCwd, baseRef? }`; 모든 경로는 `path.resolve` 사용 |
| `createdAt` | 밀리초 타임스탬프 |

`sessions-meta.json`이 없거나 손상된 경우에만 레거시 파일 `<profile>/session-worktrees.json`을 호환 목적으로 읽습니다. 쓰기는 직렬화되고(인프로세스 큐) 원자적으로 교체됩니다.

### 5.6 로그

`<profile>/logs/kernel.log`: 커널 stderr 추가 전용 로그(stdout은 RPC 프로토콜을 전달하므로 디스크에 기록되지 않음).

## 6. 내장 omp 커널 구성

omp 구성은 `<profile>/omp/agent`에 위치합니다(`~/.omp`가 아님). OmpBuddy는 벤더링된 omp 파일 하나를 패치합니다: `vendor/oh-my-pi/packages/utils/src/dirs.ts`의 `getBaseConfigRoot()`가 절대 경로 `PI_CONFIG_ROOT`를 따르도록 합니다.

### 6.1 `models.yml`

5.3절 참조; omp 자체 모델 구성 로더를 통해 로드됩니다.

### 6.2 `config.yml`

omp 설정 레지스트리가 관리하는 네이티브 omp 구성으로, `omp config list/get/set/reset`이 지원하는 모든 키를 다룹니다(대화상자의 omp 설정 섹션은 이를 모양/모델/상호작용/컨텍스트/메모리/파일/터미널/도구/작업/제공자/고급으로 그룹화합니다).

- 읽기/쓰기 진입점: 설정 대화상자 → omp 설정; OmpBuddy는 `settings-helper`를 사용해 검증, 정규화, 초기화, 비밀 마스킹을 위해 omp 레지스트리를 호출합니다.
- 모델 역할 매트릭스 및 어드바이저 토글: 설정 대화상자 → 모델 및 키가 `config.yml`의 `modelRoles`와 `advisor.enabled`를 직접 읽고 씁니다(새 OmpBuddy 저장 필드 없음; `default` 행은 여전히 `onSaveDefaultModel`을 거침).
- 양방향 동기화 키: `tools.approvalMode` ↔ `settings.json.approvalMode`(설정 저장/omp 설정 적용 시 동기화, 시작 시 없거나 일관되지 않으면 복구; 목록 읽기는 디스크에 쓰지 않음).
- 저장하기 전에 `settings-helper`의 `validate` 작업이 모든 대기 중인 키를 메모리에서 검증하고(쓰기 없음, 전체 스냅샷 반환 없음), 그런 다음 배치를 원자적으로 기록합니다.
- 행은 `effective` 값과 전역 값의 차이, 그리고 프로젝트/env 재정의 힌트를 표시합니다.
- 변경 사항은 필요에 따라 커널을 재로드/재시작합니다(`tools.approvalMode` 등 재시작이 필요한 키는 OmpBuddy가 재시작; 모델 역할과 어드바이저는 구성 감시자를 통해 재로드).

### 6.3 `mcp.json` 및 커넥터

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

위치: `<agentDir>/mcp.json`. 유효 활성화 여부는 omp 규칙을 따릅니다: `disabledServers`가 항상 우선하며, `enabledServers`는 항목의 `enabled:false`를 재정의할 수 있습니다. 기능 센터가 이 파일을 쓸 때:

- 이름 검증은 omp와 일치합니다: `^[a-zA-Z0-9_.:-]+(?: [a-zA-Z0-9_.:-]+)*$`, 100자 이하; stdio는 `command`가 필요하고 http/sse는 `url`이 필요하며, `command`와 `url`을 둘 다 설정하면 안 됩니다.
- 활성화/비활성화는 항목의 `enabled` 필드와 `disabledServers`/`enabledServers`를 모두 업데이트하면서 알 수 없는 필드, 다른 서버, `$schema`를 보존합니다.
- `env`/`headers`는 평문으로 저장됩니다. UI는 키만 나열하고 값은 절대 표시하지 않습니다.
- 가져온 커넥터(일반 `mcp.json`, 폴더 또는 WorkBuddy 커넥터 플러그인 패키지)는 `enabled:false`로 시작하며 `enabledServers`에 추가되지 않습니다. 사용자가 활성화를 확인해야 합니다. 플러그인 패키지의 상대 `command`/`cwd`는 `<profile>/capability-packages/connector-<id>/` 안으로 해석되고, `${PLUGIN_ROOT}`/`${PLUGIN_DATA}`도 그에 맞게 확장되며, `skills/`는 소유권이 기록된 상태로 `<agentDir>/skills/`에 설치됩니다.
- 커넥터 변경은 커널을 재시작합니다. 작업이 실행 중이면 작업 종료 후 재시작하며, 사용자는 기능 센터에서 "Restart kernel to apply"를 클릭할 수도 있습니다.
- 커넥터를 편집하면 폼이 소유한 필드(`type/command/args/cwd/env/url/headers/enabled`)만 덮어씁니다. 항목의 다른 알 수 없는 필드(예: `timeout`)와 최상위의 알 수 없는 필드는 보존됩니다.
- 상태 검사: `mcp-test`는 별도의 Bun 헬퍼 프로세스로 현재 구성을 사용해 연결하고 도구를 나열하며(45초 시간 초과), 구조화된 성공/실패/인증 필요 결과를 반환합니다. 실시간 커널 상태를 반영하지는 않습니다. 첫 stdio 테스트 전에 UI는 정확한 command/args/작업 디렉터리/환경 변수 키를 표시하고 확인을 요구하며, 구성이 변경된 후에는 다시 확인이 필요합니다.

### 6.4 `agents/*.md`, `skills/`, 전문가 패키지

- `<agentDir>/agents/*.md`: omp 서브에이전트/전문가 정의(프런트매터 `name`/`description`, 전체 omp 스키마). 기능 센터는 omp가 실제로 발견한 항목만 표시하며, 번들/프로젝트/외부 디렉터리의 항목은 읽기 전용으로 표시되어 활성화/비활성화만 할 수 있습니다.
- `<agentDir>/skills/<slug>/SKILL.md`: omp의 네이티브 제공자가 로드하는 스킬 디렉터리; 프런트매터에 최소한 `name`과 `description`이 있어야 하며, 저장 또는 가져오기 전에 Bun 헬퍼가 omp 파서로 검증합니다.
- 전문가 가져오기 지원: 단일 `.md` 파일, `.codebuddy-plugin/plugin.json`(또는 `plugin.json`)을 포함한 폴더/ZIP, 또는 `.md` 파일을 정확히 하나 포함한 폴더/ZIP. `members` 전문가 팀과 다중 에이전트 패키지는 `UNSUPPORTED:`로 거부됩니다.
- 정본 전문가 패키지 사본은 `<agentDir>/experts/<id>/`에 저장되고, 에이전트 정의는 `<agentDir>/agents/<name>.md`로 구체화되며, 본문에서 패키지에 존재하는 상대 경로(예: `assets/guide.md`)는 절대 설치 경로로 다시 작성됩니다(`${OMP_PLUGIN_ROOT}`/`${CLAUDE_PLUGIN_ROOT}`/`${PLUGIN_ROOT}`/`${PLUGIN_DATA}`도 확장됨). 패키지 `skills/`는 `<agentDir>/skills/`에 설치되고 `capabilities.json`의 `ownedSkills`에 기록됩니다. 전문가를 삭제하면 구체화된 파일, 패키지 사본, 다른 전문가/커넥터에서 참조하지 않는 소유 스킬이 제거됩니다.
- 토글: 스킬을 비활성화하면 `disabledExtensions`에 `skill:<name>`을 추가하고(`enabledExtensions`에서 제거), "수동 호출만"은 `skills.manualSkills`에 기록되며, 전문가를 비활성화하면 `task.disabledAgents`에 기록됩니다. 모두 omp 설정 헬퍼를 통해 `<agentDir>/config.yml`을 읽고 씁니다. 커널 설정 감시자가 구성을 재로드하고, 세션은 `/reload`로 스킬/에이전트를 새로 고칩니다.
- 기능 센터는 `skills/`, `agents/`, `experts/`, `mcp.json`, `capabilities.json`에 `fs.watch`를 사용해(300 ms 디바운스) 외부 변경 후 `ompbuddy:capabilities:changed`를 푸시하고 목록을 새로 고칩니다.
- 모든 디렉터리 설치/제거는 `<agentDir>/.ompbuddy-tmp/`의 트랜잭션을 거칩니다: 같은 볼륨의 스테이징에서 검증하고, 대상을 백업하고, 이름을 바꿔 커밋하고, 실패하면 역순으로 롤백합니다. 각 이름 변경은 대상/백업 매핑을 트랜잭션의 `journal.json`에 덧붙이고, 성공 시 `committed` 마커를 씁니다. 시작 시 `recoverCapabilityTransactions`는 마커가 없는 트랜잭션을 롤백(부분 출력 삭제 및 백업 복원)하고 커밋된 잔여물을 제거합니다. 다른 전문가가 소유한 전문가 패키지 디렉터리 id는 절대 덮어쓰지 않습니다. 이름이 변경된 에이전트로 같은 id를 덮어쓰기 확인하면 이전 전문가/소유 스킬을 마이그레이션하고 삭제합니다. 커넥터 플러그인 덮어쓰기는 새 패키지에서 빠진 소유 스킬과 이전 플러그인 패키지를 제거합니다. ZIP 가져오기는 2000개 항목/파일당 20 MiB/전체 100 MiB로 제한되며 `..`, 절대 경로, 드라이브 문자, 심볼릭 링크, 암호화된 항목을 거부합니다. ZIP 의존성은 `yauzl`로 선언되어 있습니다.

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

표시 및 소유권 메타데이터일 뿐, 활성화 여부의 소스 오브 트루스가 아닙니다(그것은 `config.yml` / `mcp.json`에 있습니다). 손상되더라도 목록은 디스크에서 복구할 수 있으며, 변경 사항은 트랜잭션/원자적 교체로 저장됩니다.

### 6.6 `sessions/**/*.jsonl`

`<agentDir>/sessions` 아래의 omp 세션 파일, 깊이 ≤3. 스캔 시 OmpBuddy는:

- 제목/시간/워크스페이스를 판별하기 위해 처음 64 KiB와 마지막 64 KiB만 파싱하며, 빈 세션은 숨깁니다.
- 제목을 다시 작성해 이름을 변경합니다: 첫 줄의 제목 슬롯은 256바이트로 고정(공백 패딩)되어 있고, `session`/`title` 줄의 `title` 필드도 업데이트되어 줄 길이가 보존됩니다. 임시 파일을 통해 원자적으로 교체됩니다.
- `<agentDir>/sessions` 아래의 파일만 조작합니다.

## 7. 워크스페이스 및 워크트리 구성

| 항목 | 규칙 |
| --- | --- |
| 기본 워크스페이스 | `OB_DEFAULT_CWD`(비패키지 및 절대 경로)가 있으면 그것, 없으면 `<workspaceRoot>` |
| 새 그룹 | `<workspaceRoot>/<name>`을 만들고 `workspaces`에 추가; 이름에는 `\ / : * ? " < > |`를 포함할 수 없고, 255자를 초과할 수 없으며, `.`/`..`이거나 Windows 예약 장치 이름(`con`/`prn`/`aux`/`nul`/`com1-9`/`lpt1-9`)일 수 없음; 결과는 `<workspaceRoot>` 안에 있어야 함; Windows에서는 중복을 대소문자 무시로 감지하고 기존 등록 경로를 재사용 |
| 워크스페이스 경로 | 저장 및 로드 시 트리밍된 절대 경로만; Windows에서는 `defaultWorkspace`/`workspaceNames`/`groupOrder`/`pinnedItems`와 `workspaces`가 대소문자 무시로 일치 |
| 워크트리 루트 | Windows: `%LOCALAPPDATA%\<profile>\worktrees`(`LOCALAPPDATA`가 없거나 절대 경로가 아니면 `<profile>/worktrees`로 대체); macOS/Linux: `<userData>/worktrees` |
| 워크트리 경로 | `<worktreeRoot>/<repo dir name>/<base branch slug>-<8 random hex>` |
| 작업 브랜치 접두사 | `workbuddy/`; 작업 브랜치 이름 `workbuddy/<slug>-<uid>`; 작업 브랜치는 기본 브랜치로 사용할 수 없음; OmpBuddy만 작업 브랜치를 정리 |
| 기본 브랜치 | `HEAD`, `refs/heads/*`, `refs/remotes/*` 중 하나여야 하며 커밋으로 해석되어야 함 |
| 일괄 정리 | 루트 안에 있고, `workbuddy/` 브랜치이며, 사용 중이 아니고, 커밋되지 않은 변경이 없고, 푸시되지 않은 커밋이 없고, 잠겨 있지 않고, 디렉터리가 존재하며, 기간 요건을 충족하는 워크트리만 정리; 기간은 워크트리 디렉터리 수정 시간에서 계산 |

## 8. 빌드 구성

### 8.1 변형 아티팩트 레이아웃

```text
out/debug/{package.json, variant.json, electron/*.js(+.map), renderer/…}   # source maps, unminified renderer
out/prod/{package.json, variant.json, electron/*.js, renderer/…}          # minified renderer
release/OmpBuddy-<platform>-<arch>/                                         # host-platform prod package (win32/darwin/linux)
```

변형 `package.json`: `{ name: "ompbuddy", productName: "OmpBuddy", version, description, main: "electron/main.js" }`; `variant.json`: `{"variant":"<variant>"}`.

### 8.2 npm 스크립트

| 명령 | 동작 |
| --- | --- |
| `npm run dev` | `out/debug/electron` 컴파일 → Vite 개발 서버(포트 5273) → `electron out/debug`, `OB_DEV_URL` + `OB_DEV=1` 주입 |
| `npm run build:debug` / `build:prod` | `scripts/build.mjs <variant>`: tsc(debug는 `--sourceMap`) + Vite 빌드(`OB_BUILD_VARIANT`) |
| `npm run build` | `build:prod`와 동일 |
| `npm run typecheck` | `tsc -p tsconfig.json --noEmit` + `tsc -p tsconfig.electron.json --noEmit` |
| `npm run start` | `electron out/debug`(`out/debug/variant.json`에서 변형 읽음) |
| `npm run start:prod` | `out/prod` 실행; **`OB_HOME`이 절대 경로여야 하며**, 그렇지 않으면 시작을 거부 |
| `npm test` | debug electron 컴파일 → `node --test tests/*.test.cjs` |
| `npm run package` | `build:prod` → `@electron/packager`가 `out/prod`를 호스트 플랫폼/아키텍처용으로 패키징 → 호스트 Bun, 네이티브 애드온, 벤더링된 omp 복사 → `release/`(macOS는 애드혹 서명 추가) |
| `npm run vendor:install` | 호스트 Bun 런타임과 `pi_natives` 네이티브 애드온이 없으면 npm에서 다운로드한 뒤, 내장 Bun으로 `install --frozen-lockfile`을 실행해 `vendor/oh-my-pi/node_modules`를 설치 |

### 8.3 Vite (`vite.config.mts`)

- `base: "./"`, `root: "."`; 개발 서버: `port: 5273`, `strictPort: true`;
- `build.target: "chrome138"`; 출력 `out/<variant>/renderer`, `emptyOutDir: true`;
- debug: `sourcemap: true`, `minify: false`; prod: `sourcemap: false`, `minify: "esbuild"`;
- 빌드 시 CSP `<meta>` 주입(`apply: "build"`):
  `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; font-src 'self' data:`

### 8.4 TypeScript

- `tsconfig.json`: 렌더러(React JSX, ESM, bundler 해석, strict).
- `tsconfig.electron.json`: Electron 메인 프로세스(CommonJS, `moduleResolution: Node`, `rootDir: electron`, 고정 `outDir` 없음 — 빌드 스크립트가 `out/<variant>/electron`으로 전달, strict, `node` 타입).

### 8.5 패키징(`scripts/package.mjs`)

| 항목 | 값 |
| --- | --- |
| 소스 디렉터리 | `out/prod`(`electron/main.js` 또는 `renderer/index.html`이 없으면 거부) |
| 출력 | `release/OmpBuddy-<platform>-<arch>/`; Windows `OmpBuddy.exe`, macOS `OmpBuddy.app`, Linux `OmpBuddy` |
| 메타데이터 | `name: OmpBuddy`, `executableName: OmpBuddy`, `appBundleId: com.ompbuddy.app`; Windows는 `ProductName`/`FileDescription`/`CompanyName`/`InternalName`도 설정 |
| 아이콘 | Windows `brand/icon.ico` 및 macOS `brand/icon.icns`가 앱에 포함됨; Linux와 Windows는 런타임에 `extraResource`를 통해 `icon-512.png` / `icon.ico` 노출; `BrowserWindow.icon`은 개발 중 `brand/`에서 직접 읽음 |
| 플랫폼/아키텍처 | 호스트 플랫폼/아키텍처(`win32`/`darwin`/`linux` × `x64`/`arm64`), `asar: false`, `prune: false`, `overwrite: true` |
| Electron 버전 | 루트 `package.json`의 `devDependencies.electron`에서 읽음(현재 `37.10.3`) |
| Fuses | `RunAsNode=false`, `EnableNodeOptionsEnvironmentVariable=false`, `EnableNodeCliInspectArguments=false` |
| 번들 리소스 | `resources/bun(.exe)` + `resources/pi_natives.<platform>-<arch>.node` + 런타임 의존성(node-pty, koffi, node-screenshots 및 플랫폼 패키지, yauzl) + 플랫폼 아이콘(Windows `icon.ico`, Linux `icon-512.png`); `vendor/oh-my-pi` → `resources/oh-my-pi`(`tests`/`test`/`__tests__`/`site`/`bench`/`.github`/`docs`/`.git` 및 `pi_natives.*.node`를 건너뛰는 역참조 사본); macOS 리소스는 `OmpBuddy.app/Contents/Resources` 아래에 위치 |

패키지된 자산 위치: 커널은 `resources/bun(.exe)` + `resources/oh-my-pi/packages/coding-agent/src/cli.ts`를 사용하며(네이티브 애드온은 Bun 옆에 있어 omp 로더가 execDir 후보를 통해 찾을 수 있음), 렌더러는 `resources/app/renderer/index.html`입니다(탐색 허용 목록은 이 파일과 그 해시/쿼리 변형만 허용).

### 8.6 저장소 수준 사전 요구 사항(`scripts/vendor.mjs` 및 `.gitattributes`)

- Node.js `>= 22.12.0`(`package.json.engines`).
- Git LFS는 `vendor/runtime/bun/bun.exe`(Bun 1.5.0)와 `vendor/oh-my-pi/packages/natives/native/pi_natives.win32-x64.node`를 추적합니다. 비 Windows이거나 파일이 없거나 여전히 LFS 포인터이면 `npm run vendor:install`이 `npm pack @oven/bun-*` / `@oh-my-pi/pi-natives-<platform>-<arch>`를 통해 npm에서 다운로드합니다. Windows는 Bun을 `vendor/runtime/bun/downloads/<platform>-<arch>/`에 쓰고(LFS 추적 파일을 덮어쓰지 않음), 다른 플랫폼은 `vendor/runtime/bun/`에 씁니다. 다운로드는 임시 파일에 쓰고 원자적으로 이름을 바꿉니다.
- `vendor/oh-my-pi/node_modules`가 존재해야 합니다(`npm run vendor:install`).
- `.gitignore`: `node_modules/`, `out/`, `.tmp/`, `release/`, `*.log`, `vendor/runtime/bun/bun`, `vendor/runtime/bun/pi_natives.*.node`, `vendor/runtime/bun/downloads/`.
- CI(`.github/workflows/ci.yml`): PR/push는 Linux + Windows(typecheck/test/package)를 실행하고, macOS는 `v*` 태그 또는 수동 `workflow_dispatch`에서만 실행합니다. 아티팩트는 업로드 전에 `tar.gz`로 아카이브해 Unix 권한과 심볼릭 링크를 보존합니다.
- 알려진 버전: Electron `37.10.3`, TypeScript `5.7.x`, Vite `6.x`, 내장 omp `19.8.16`.

## 9. 보안 및 런타임 상수

| 항목 | 구성 |
| --- | --- |
| 창 | `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `preload: electron/preload.js`, 사용자 정의 제목 표시줄(`titleBarStyle: "hidden"`; Windows/Linux는 30 px `titleBarOverlay`, macOS는 Cmd+C/V/Q/W용 역할 메뉴와 함께 시스템 트래픽 라이트 사용) |
| 탐색 | 허용 목록에 없는 URL로의 `will-navigate`/`will-redirect` 차단; `setWindowOpenHandler`는 항상 거부; 개발 환경은 개발 서버 출처만 허용 |
| 경로 열기 | `openPath`는 디렉터리 및 안전한 확장자만 허용: `.html .htm .txt .md .json .log .png .jpg .jpeg .gif .webp .pdf` |
| 외부 링크 | `openExternal`은 `http(s)://`만 허용 |
| 단일 인스턴스 | `app.requestSingleInstanceLock()`은 `setPath("userData")`/`setPath("sessionData")` 이후에 호출; debug와 prod 프로필은 독립적이며 동시에 실행 가능 |
| 진단 임계값 | 메모리: 사용량 ≥90% 경고, ≥98% 실패; 여유 디스크: <5 GiB 경고, <1 GiB 실패; 데이터 디렉터리 >5 GiB 경고 |

## 10. 진입점 및 우선순위

1. **디렉터리 해석 우선순위**: 비패키지에 절대 경로 `OB_HOME`이 있으면 → `OB_HOME` 루트; 그렇지 않으면 `appData/<profile>` + `localAppData/<profile>/worktrees` + `homeDir/<profile>/workspaces`. `LOCALAPPDATA`를 사용할 수 없으면 워크트리는 `<profile>/worktrees`로 대체됩니다.
2. **기본 워크스페이스 우선순위**: 비패키지에 절대 경로 `OB_DEFAULT_CWD`가 있으면 → 그 경로; 그렇지 않으면 `<workspaceRoot>`; 시작 검증 후에는 `settings.defaultWorkspace`가 권위를 가집니다.
3. **커널 환경 우선순위**: 호스트 프로세스 환경(`OB_*`/`PI_*`/`OMP_*` 제거) → `settings.json.env`(`OB_*` 및 예약 키 제거) → 강제 격리 변수.
4. **UI 진입점**: 사이드바 → 기능 센터(스킬 / 전문가 / 커넥터 관리, 가져오기, 생성/편집, 상태 검사, 디렉터리 및 커널 동기화); 설정 → 데이터 및 디렉터리(런타임 변형/프로필, 구성 파일, `PI_CONFIG_ROOT`, `PI_CODING_AGENT_DIR`, userData, 워크트리 디렉터리, 기본 워크스페이스 루트); 설정 → 모델 및 키(제공자, env); 설정 → 권한(`approvalMode`); 설정 → omp 설정(모든 `config.yml` 키).
5. **초기화**: 앱을 종료하고 해당 `<profile>` 디렉터리를 삭제하면 그 변형이 초기화됩니다(다른 변형과 호스트 omp는 영향 없음). 아티팩트를 다시 빌드하려면 `out/`을 삭제하세요.