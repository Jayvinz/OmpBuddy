# OmpBuddy 設定リファレンス

[← README に戻る](../README.ja.md)

<p><a href="configuration.md">English</a> · <a href="configuration.zh-CN.md">简体中文</a> · <a href="configuration.zh-TW.md">繁體中文</a> · <strong>日本語</strong> · <a href="configuration.ko.md">한국어</a> · <a href="configuration.ru.md">Русский</a> · <a href="configuration.ar.md">العربية</a></p>

English がこのドキュメントのデフォルトかつ正規版です。翻訳は遅れる場合があります。

このドキュメントは、OmpBuddy が使用するすべての設定面を列挙します：ディレクトリレイアウト、環境変数、設定ファイルのスキーマ、埋め込み omp カーネル設定、ワークスペース／ワークツリーのルール、ビルド／パッケージ構成。`electron/paths.ts` がパス解決の唯一の真実です。

## 1. 3 つの分離された領域

| 領域 | ルート | 備考 |
| --- | --- | --- |
| ホスト omp | `%USERPROFILE%\.omp`（`~/.omp`） | 読み書き一切なし。カーネルプロセスは `PI_CONFIG_ROOT` で分離される |
| OmpBuddy デバッグ | `%APPDATA%\OmpBuddy-debug` + `%LOCALAPPDATA%\OmpBuddy-debug\worktrees` | `npm run dev`、`out/debug`、`npm start` |
| OmpBuddy 本番 | `%APPDATA%\OmpBuddy` + `%LOCALAPPDATA%\OmpBuddy\worktrees` | `out/prod` およびパッケージ化されたビルド。パッケージ化モードは常に本番 |

バリアント解決（`resolveVariant`）：

1. `app.isPackaged === true` → `prod`；
2. それ以外は `<bundleDir>/variant.json`（`out/<variant>/variant.json`）を読む。ファイルが欠落または無効ならエラーで中止する。

パッケージ化されたアプリケーションは `OB_HOME`、`OB_DEFAULT_CWD`、`OB_BUN`、`OB_OMP_CLI`、`OB_DEV_URL` を無視し、常に実際の本番プロファイルを使用します。

## 2. ディレクトリレイアウト（各プロファイル内）

| パス | オーナー | 内容 |
| --- | --- | --- |
| `<profile>/settings.json` | OmpBuddy | メイン設定。セクション 5 を参照 |
| `<profile>/settings.json.bak` | OmpBuddy | 最後に正常保存された設定（読み込み失敗時のベストエフォートなフォールバック） |
| `<profile>/last-good.json` | OmpBuddy | 変更前の最後に動作したモデル／環境設定のスナップショット。カーネルの正常起動後にクリアされ、検証されていない保存を再起動をまたいでロールバックするためだけに使用 |
| `<profile>/settings.json.corrupt-*` | OmpBuddy | 解析できないメインファイルを保存したもの。デフォルトが知らずに上書きしないようにする |
| `<profile>/session-status.json` | OmpBuddy | セッション実行状態。セクション 5.4 を参照 |
| `<profile>/sessions-meta.json` | OmpBuddy | セッションのグルーピングとワークツリーのメタデータ。セクション 5.5 を参照 |
| `<profile>/automations.json` | OmpBuddy | オートメーション定義と実行履歴（`{version:1, automations, runs}`；オートメーションあたり最大 100 実行、出力は 4000 文字に切り詰め）。破損時は `.corrupt-<ts>` にリネームされ、空の状態で開始 |
| `<profile>/logs/kernel.log` | OmpBuddy | 追記専用のカーネル stderr ログ |
| `<profile>/omp/` | omp | `PI_CONFIG_ROOT` |
| `<profile>/omp/agent/` | omp | `PI_CODING_AGENT_DIR` |
| `<profile>/omp/agent/models.yml` | OmpBuddy が生成 | カスタムモデルプロバイダー。セクション 6.1 を参照 |
| `<profile>/omp/agent/config.yml` | omp | omp 設定。セクション 6.2 を参照 |
| `<profile>/omp/agent/mcp.json` | ユーザー／omp | MCP サーバー（`mcpServers` と `disabledServers`／`enabledServers` のオーバーライド）。セクション 6.3 を参照 |
| `<profile>/omp/agent/agents/*.md` | ユーザー／omp | 具現化されたサブエージェント／エキスパート定義。セクション 6.4 を参照 |
| `<profile>/omp/agent/skills/` | ユーザー／omp | スキルディレクトリ。セクション 6.4 を参照 |
| `<profile>/omp/agent/experts/<id>/` | OmpBuddy | 正規のエキスパートパッケージコピー（`plugin.json`、エージェント、アセット、スキル）。セクション 6.4 を参照 |
| `<profile>/omp/agent/.ompbuddy-tmp/` | OmpBuddy | ケーパビリティインストールのトランザクションディレクトリ：各リネーム前に `journal.json` を書き込み、成功時に `committed` マーカーを書き、その後クリーンアップ。起動時はジャーナルから未完了のトランザクションをロールバックし、残骸を削除 |
| `<profile>/capabilities.json` | OmpBuddy | ケーパビリティ表示メタデータ（エキスパート表示フィールド、`ownedSkills`、コネクターの説明／認証ヒント）。破損時は無視され再生成される |
| `<profile>/capability-assets/` | OmpBuddy | エキスパートのアバター（≤512 KiB、IPC でデータ URL として返される） |
| `<profile>/capability-packages/` | OmpBuddy | インポートされたコネクタープラグインパッケージのコピー（相対コマンドと `${PLUGIN_ROOT}` 解決のため） |
| `<profile>/capability-data/<id>/` | OmpBuddy | コネクターの `${PLUGIN_DATA}` データディレクトリ |
| `<profile>/omp/agent/sessions/**/*.jsonl` | omp | セッションレコード（OmpBuddy は読み取り専用でスキャンし、タイトルのみ書き換える） |
| `<profile>/{Cache,Local Storage,IndexedDB,...}` | Electron | レンダラーストレージ。`userData` と `sessionData` の両方が `<profile>` を指す |
| `%LOCALAPPDATA%\<profile>\worktrees\` | OmpBuddy | Git タスクワークツリー（ローミング設定とは同期されない） |
| `%USERPROFILE%\<profile>\workspaces\` | OmpBuddy | デフォルトワークスペースおよび新規グループのルート |

`<profile>` は本番では `OmpBuddy`、デバッグでは `OmpBuddy-debug` です。

レガシーな場所：`<profile>/worktrees` が存在しても自動移行されません。古いセッションは絶対パスで開けますが、新しいワークツリールートの一括クリーンアップリストには含まれず、診断ページに警告が表示されます。

デフォルトワークスペース：`<workspaceRoot>`（本番では `~/OmpBuddy/workspaces`、デバッグでは `~/OmpBuddy-debug/workspaces`）。`settings.json` の `defaultWorkspace` が管理対象のデフォルトワークスペースと等しい場合、起動時にディレクトリが作成されます。ユーザーが選択したワークスペースは自動作成されません。

## 3. 環境変数

### 3.1 アプリケーション変数（パッケージ化されていないビルドのみ）

| 変数 | デフォルト | 説明 |
| --- | --- | --- |
| `OB_HOME` | — | 絶対パス。すべてのランタイムディレクトリを上書き：`<OB_HOME>` が userData になり、その下に `omp/`、`logs/`、`worktrees/`、`workspaces/` が置かれる。相対パスは警告付きで無視される |
| `OB_DEFAULT_CWD` | `<workspaceRoot>` | 絶対パス。デフォルトワークスペースを上書き。相対パスは警告付きで無視される |
| `OB_BUN` | `<repo>/vendor/runtime/bun/bun.exe`（Windows では存在しない場合 `vendor/runtime/bun/downloads/<platform>-<arch>/bun.exe` にフォールバック） | パッケージ化されていないビルド用の Bun 実行ファイルを上書き |
| `OB_OMP_CLI` | `<repo>/vendor/oh-my-pi/packages/coding-agent/src/cli.ts` | パッケージ化されていないビルド用の omp CLI エントリを上書き |
| `OB_DEV_URL` | — | 開発サーバー URL。`OB_DEV=1` で、かつ URL が `http:` でループバックホスト（`localhost`、`127.0.0.1`、`[::1]`）の場合にのみ有効 |
| `OB_DEV` | — | `scripts/dev.mjs` が `1` として注入。これがないと `OB_DEV_URL` は無視される |

アプリが読むシステム環境：`APPDATA`（`app.getPath("appData")` 経由）、`LOCALAPPDATA`（ワークツリールート；欠落または相対パスの場合は `<profile>/worktrees` にフォールバック）、`USERPROFILE`（`os.homedir()` 経由）。`OB_*` 変数はカーネルの子プロセスに渡されません。

### 3.2 ビルドスクリプト環境

| 変数 | 値 | 説明 |
| --- | --- | --- |
| `OB_BUILD_VARIANT` | `debug` / `prod` | `scripts/build.mjs` が Vite に渡して `out/<variant>/renderer` を選択。Vite の `mode` とは分離（常に本番の意味論） |
| `ELECTRON_GET_USE_PROXY` | 任意 | アプリ設定ではない。ネットワークが制限されている場合に Electron のパッケージングがチェックサムを取得するために使用（`HTTPS_PROXY` と併用） |

### 3.3 カーネル子プロセス環境（`buildKernelEnv`）

構築順序：

1. ホストプロセスの環境をコピーし、すべての `OB_*`、`PI_*`、`OMP_*`、ならびに `ELECTRON_RUN_AS_NODE` と `NODE_OPTIONS` を削除；
2. `NO_COLOR=1` と `FORCE_COLOR=0` を設定；
3. `settings.json` の `env` フィールドをマージ（有効なキー：`^[A-Za-z_][A-Za-z0-9_]*$`；`OB_*` と予約キーは削除され、空の値は保存されず、値はトリムせずそのまま保持）；
4. 分離変数を強制設定。

予約キー（ホスト環境から削除され、`settings.json` 保存時に拒否され、最後にカーネル用に上書き）：

| キー | 値 |
| --- | --- |
| `PI_CONFIG_ROOT` | `<profile>/omp` |
| `PI_CODING_AGENT_DIR` | `<profile>/omp/agent` |
| `PI_NO_PTY` | `1` |
| `PI_CONFIG_DIR` | 未設定（omp のデフォルト設定ディレクトリ名の変更を防ぐ） |
| `PI_PROFILE` / `OMP_PROFILE` | 未設定（omp が `<PI_CONFIG_ROOT>/profiles/<name>` に切り替わり想定されたエージェントディレクトリが壊れるのを防ぐ） |
| `NODE_OPTIONS` / `ELECTRON_RUN_AS_NODE` | 未設定（ランタイムオプションの注入を防ぐ） |

同じ環境ルールがカーネルの子プロセスと omp 設定ヘルパー（`settings-helper`）に適用されます。

## 4. カーネル起動引数（固定構成）

`bun <omp-cli> --mode rpc-ui [--model <defaultModel>] [--approval-mode <approvalMode>]`。ワークスペースの絶対パスを作業ディレクトリとし、`windowsHide: true`。

- プロトコル：omp JSONL RPC v2（`rpc_chunk` 再結合、上限は ready フレームで宣言される `maxReassembledFrameBytes`、デフォルト 64 MiB）。
- タイムアウト：カーネル起動 90 秒；通常の RPC リクエスト 60 秒；IPC リクエスト 90 秒；`get_available_models` 120 秒；omp 設定ヘルパー 60 秒。
- `--approval-mode` の値：`yolo`（フルアクセス）、`write`（デフォルト権限）、`always-ask`（書き込みとコマンドの前に確認）、`always-ask-cached`（記憶された承認）。欠落または無効な値は `write` にデフォルト。`settings.json.approvalMode` を変更すると omp の `tools.approvalMode` も書き込まれ、起動時に欠落または不整合なグローバル値を補完。omp 設定の読み取りには書き込みの副作用がない。
- ワークスペースごとに 1 つのカーネルプロセス。win32 ではカーネルキーは小文字に正規化される。

## 5. OmpBuddy 設定ファイル

すべての書き込みはアトミック：一意な一時ファイルを書き、`fsync` し、リネームする。失敗時は必要に応じてターゲットを直接上書きする。`settings.json` はさらに `.bak` を維持する（ベストエフォート）。`settings.json` または `models.yml` の書き込みに失敗した場合は `settings.json` をロールバックし、エラーを返す。メインファイルと `.bak` の両方が破損している場合は、メインファイルを `settings.json.corrupt-*` として保存し、デフォルトを使用し、設定ページに `appInfo.settingsRecoveryWarning` を表示する。

### 5.1 `<profile>/settings.json`

| フィールド | 型 | デフォルト／ルール |
| --- | --- | --- |
| `version` | `1` | 1 に固定 |
| `language` | `"zh-CN" \| "zh-TW" \| "en" \| "ja" \| "ko" \| "ru" \| "ar"` | UI 言語。無効な値は削除されシステムロケールが使用される。このキーが存在する前に作成された設定ファイルは `zh-CN` を維持 |
| `theme` | `string` | `light`、`dark`、`system`、`bamboo-mist`、`warm-paper`、`sea-salt`、`deep-sea` のいずれか。無効な値は `light` に正規化 |
| `workspaces` | `string[]` | トリム済みの絶対パスのみ；Windows では大文字小文字を区別せず重複排除；空の場合はデフォルトワークスペースにデフォルト |
| `workspaceNames` | `Record<string,string>` | キーは登録済みワークスペースパス（解決済み）、値は空でないトリム済み表示名；無効なエントリは削除 |
| `pinnedItems` | `{kind:"session"\|"group", id:string}[]` | グループ id は絶対パスに解決され、`workspaces` に存在する必要がある；`kind+id` で重複排除（グループ id は大文字小文字を区別しない） |
| `groupSortMode` | `"updatedAt" \| "manual"` | `manual` 以外は `updatedAt` になる |
| `groupOrder` | `string[]` | 登録済みワークスペースのみを保持；記載のないワークスペースは `workspaces` の順で末尾に追加 |
| `defaultWorkspace` | `string?` | 解決済みの絶対パス；Windows では大文字小文字を区別せず照合；欠落または未登録の場合は `workspaces[0]` にデフォルト |
| `defaultModel` | `string?` | レガシー互換のみ：起動時に一度 `<agentDir>/config.yml` の `modelRoles.default` に移行され、その後クリアされる。カーネルはこのフィールドから `--model` を受け取らなくなる |
| `approvalMode` | `"yolo" \| "write" \| "always-ask" \| "always-ask-cached"` | `write` にデフォルト；無効な値は `write` にフォールバック；`--approval-mode` として渡される |
| `thinkingLevel` | `string?` | 受け付ける値：`off`、`minimal`、`low`、`medium`、`high`、`xhigh`、`max`、`persistent`、`inherit`；`auto` は未設定として扱われる |
| `providers` | `CustomProvider[]` | セクション 5.2 を参照 |
| `env` | `Record<string,string>` | カスタム環境変数；保存時に予約キーは拒否される（セクション 3.3）；`OB_*` はカーネルへの注入時に削除される |

### 5.2 `providers[]`（`CustomProvider`）

| フィールド | 型 | デフォルト／ルール |
| --- | --- | --- |
| `id` | `string` | 必須；保存時に `^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$` で検証され、大文字小文字を区別せず一意でなければならない；ビルトインプロバイダーの id に一致して設定を上書きできる |
| `name` | `string?` | OmpBuddy の表示ラベルのみ；`models.yml` には書き込まれない |
| `api` | `string?` | モデルまたは `type` を定義する場合は `openai-completions` にデフォルト；オーバーライド専用のエントリでは省略 |
| `type` | `string?` | ネイティブプロバイダーのエンドポイント種別（推論エンジン、例：`ollama` や `lm-studio`） |
| `baseUrl` | `string?` | `models` を定義する場合は必須；オーバーライド専用のエントリでは任意 |
| `apiKey` | `string?` | ネイティブの `apiKey` 値：リテラル、環境変数名（全体一致、実行時に omp が解決）、または `!command` |
| `auth` | `"apiKey" \| "none" \| "oauth"`? | ネイティブの `auth`；`none` はキー不要 |
| `headers` | `Record<string,string>`? | ネイティブの `headers` |
| `discovery` | `{type, timeoutMs?, injectV1?, advertisedReasoning?}`? | ネイティブの `discovery`（type の列挙は omp スキーマに従う） |
| `modelOverrides` / `compat` / `extra` | `object?` | そのまま渡されるネイティブフィールド（`extra` は他の ProviderConfig フィールドを運ぶ） |
| `models` | `CustomModelConfig[]` | 空でもよい（ディスカバリーまたはオーバーライド設定に依存） |

`CustomModelConfig`：`id`、`name`（`id` にデフォルト）、`reasoning`（デフォルト `true`）、`input`（`text|image|audio|video`、デフォルト `["text","image"]`）、`contextWindow`（デフォルト `128000`）、`maxTokens`（デフォルト `16384`）、`cost`、`compat`、`imageCountBudget`、`kind`、`extra`（そのまま渡される他のネイティブモデルフィールド）。保存時にモデルの `id` は空でなく、空白を含まず、プロバイダー内で一意でなければなりません。

正規化の前に、`settings:save` は `validateSettingsInput` を実行します：無効／重複したプロバイダー id、無効／重複したモデル id、未対応の思考レベル、無効または予約済みの環境変数名を拒否します。候補の `providers` と `env` はその後、ネイティブの `omp models --json` で検証されます（`electron/omp/models.ts` を参照）。

### 5.3 `<agentDir>/models.yml`（生成ファイル）

`settings.json.providers` からレンダリングされ、設定の保存と起動のたびに書き換えられます。プロバイダーがない場合は削除されます。ヘッダーコメントは、このファイルが OmpBuddy によって生成され、手動編集は上書きされることを明記します。YAML 文字列は JSON の二重引用符エスケープを使用します。構造：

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

保存前に、メインプロセスは候補の `providers` を一時的な `PI_CODING_AGENT_DIR` にレンダリングし、候補の `env` でネイティブの `omp models --json` を実行し、`models.yml validation failed` のような警告が現れた場合は保存をブロックします。モデル／環境の変更前に、以前の設定が `<profile>/last-good.json` に書き込まれ、`<profile>/backups/models/` の下にバックアップされます（10 コピーを保持）。カーネルの起動が models.yml／プロバイダー設定を指すエラーで失敗した場合、OmpBuddy はまずメモリ内スナップショットを使用してロールバックし、それ以外は `last-good.json` を使用します（`config.yml` のエラーは設定をロールバックしません）。カーネルが正常に起動すると `last-good.json` がクリアされます。プロバイダーの有効／無効状態と omp 設定は、`config.yml` の `disabledProviders` にコミットされる前に `omp-settings:validate` を通じてまとめて検証されます。デフォルトモデルは、omp の `setModelRole` を呼び出す単一の `model-role` ヘルパーアクションを通じて `modelRoles.default` に書き込まれます。モデル接続テストは、ドラフトの `providers`、`env`、現在のワークスペース、および選択された認証情報モードを使用します。

### 5.4 `<profile>/session-status.json`

```json
{
  "version": 1,
  "sessions": {
    "<sessionId>": { "status": "working|completed|failed|pending|planning", "updatedAt": 0, "reason": "…" }
  }
}
```

読み込み時に、残っている `working` / `pending` / `planning` ステータスは `reason: "interrupted"` を付けて `failed` に書き換えられます。ファイルが欠落または破損している場合は空の状態から開始します。

### 5.5 `<profile>/sessions-meta.json`

`Record<sessionId, SessionMetaEntry>`：

| フィールド | 説明 |
| --- | --- |
| `sessionId` | 主キー（空でないトリム済み文字列） |
| `groupCwd` | タスクが属するワークスペースグループの絶対パス；空文字列はグループから明示的に除外する |
| `worktree` | 任意：`{ path, branch, baseBranch, repoCwd, baseRef? }`；すべてのパスは `path.resolve` を使用 |
| `createdAt` | ミリ秒タイムスタンプ |

互換性のために、`sessions-meta.json` が欠落または破損している場合にのみ、レガシーファイル `<profile>/session-worktrees.json` を読み込みます。書き込みはシリアライズされ（プロセス内キュー）、アトミックに置き換えられます。

### 5.6 ログ

`<profile>/logs/kernel.log`：追記専用のカーネル stderr（stdout は RPC プロトコルを運び、ディスクには書き込まれない）。

## 6. 埋め込み omp カーネル設定

omp の設定は `<profile>/omp/agent` にあります（`~/.omp` ではない）。OmpBuddy はベンダーリングされた omp ファイルを 1 つパッチします：`vendor/oh-my-pi/packages/utils/src/dirs.ts` の `getBaseConfigRoot()` が絶対パスの `PI_CONFIG_ROOT` を尊重します。

### 6.1 `models.yml`

セクション 5.3 を参照。omp 自身のモデル設定ローダーを通じて読み込まれます。

### 6.2 `config.yml`

omp の設定レジストリで管理されるネイティブ omp 設定で、`omp config list/get/set/reset` がサポートするすべてのキーをカバーします（ダイアログの omp 設定セクションは、外観／モデル／インタラクション／コンテキスト／メモリー／ファイル／ターミナル／ツール／タスク／プロバイダー／詳細設定に分類します）。

- 読み書きの入口：設定ダイアログ → omp 設定。OmpBuddy は `settings-helper` を使用して omp のレジストリを呼び出し、検証、正規化、リセット、シークレットのマスキングを行います。
- モデルロールマトリックスとアドバイザートグル：設定ダイアログ → Models & keys が `config.yml` の `modelRoles` と `advisor.enabled` を直接読み書きします（新しい OmpBuddy の永続化フィールドはなし。`default` 行は引き続き `onSaveDefaultModel` を通過します）。
- 双方向同期キー：`tools.approvalMode` ↔ `settings.json.approvalMode`（設定保存／omp 設定適用時に同期、起動時に欠落または不整合なら補修。リストの読み取りはディスクに書き込まない）。
- 保存前に、`settings-helper` の `validate` アクションが保留中のすべてのキーをメモリ内で検証し（書き込みなし、完全なスナップショットは返さない）、その後バッチをアトミックに書き込みます。
- 行は `effective` とグローバル値の差異、およびプロジェクト／環境のオーバーライドヒントを表示します。
- 変更によりカーネルは必要に応じてリロード／再起動します（`tools.approvalMode` や同様の再起動必須キーは OmpBuddy が再起動し、モデルロールとアドバイザーは設定ウォッチャーを通じてリロードします）。

### 6.3 `mcp.json` とコネクター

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

場所は `<agentDir>/mcp.json` です。有効化は omp のルールに従います：`disabledServers` が常に優先され、`enabledServers` はエントリの `enabled:false` を上書きできます。ケーパビリティセンターがこのファイルを書き込む場合：

- 名前の検証は omp と一致します：`^[a-zA-Z0-9_.:-]+(?: [a-zA-Z0-9_.:-]+)*$`、≤100 文字；stdio は `command` が必須、http/sse は `url` が必須、`command` と `url` の両方を設定してはなりません。
- 有効化／無効化はエントリの `enabled` フィールドと `disabledServers`／`enabledServers` の両方を更新し、未知のフィールド、他のサーバー、`$schema` を保持します。
- `env`／`headers` は平文で保存されます。UI はキーのみを表示し、値は表示しません。
- インポートされたコネクター（素の `mcp.json`、フォルダー、または WorkBuddy コネクタープラグインパッケージ）は `enabled:false` で開始し、`enabledServers` に追加されません。ユーザーが有効化を確認する必要があります。プラグインパッケージの相対 `command`／`cwd` は `<profile>/capability-packages/connector-<id>/` に解決され、`${PLUGIN_ROOT}`／`${PLUGIN_DATA}` がそれに応じて展開され、`skills/` は所有権を記録して `<agentDir>/skills/` にインストールされます。
- コネクターの変更はカーネルを再起動します。タスクが実行中の場合はタスク完了後に再起動され、またはユーザーがケーパビリティセンターの「Restart kernel to apply」をクリックできます。
- コネクターの編集はフォームが所有するフィールド（`type/command/args/cwd/env/url/headers/enabled`）のみを上書きします。エントリ上の他の未知フィールド（`timeout` など）とトップレベルの未知フィールドは保持されます。
- ヘルスチェック：`mcp-test` は別の Bun ヘルパープロセスを使用して現在の設定で接続し、ツールを一覧表示します（45 秒タイムアウト）。構造化された成功／失敗／認証要求の結果を返します。ライブのカーネル状態は反映しません。最初の stdio テストの前に、UI は正確なコマンド／引数／作業ディレクトリ／環境変数キーを表示し、確認を要求します。設定が変更された後は再び確認が必要です。

### 6.4 `agents/*.md`、`skills/`、エキスパートパッケージ

- `<agentDir>/agents/*.md`：omp のサブエージェント／エキスパート定義（frontmatter の `name`／`description`、完全な omp スキーマ）。ケーパビリティセンターは omp が実際に発見したエントリのみを表示します。バンドル済み／プロジェクト／外部ディレクトリのエントリは読み取り専用としてマークされ、有効化または無効化のみ可能です。
- `<agentDir>/skills/<slug>/SKILL.md`：omp のネイティブプロバイダーが読み込むスキルディレクトリ。frontmatter には少なくとも `name` と `description` が必要で、Bun ヘルパーが保存またはインポートの前に omp のパーサーで検証します。
- エキスパートのインポートがサポートするもの：単一の `.md` ファイル、`.codebuddy-plugin/plugin.json`（または `plugin.json`）を含むフォルダー／ZIP、または `.md` ファイルをちょうど 1 つ含むフォルダー／ZIP。`members` エキスパートチームとマルチエージェントパッケージは `UNSUPPORTED:` で拒否されます。
- 正規のエキスパートパッケージコピーは `<agentDir>/experts/<id>/` に保存されます。エージェント定義は `<agentDir>/agents/<name>.md` に具現化され、本文中の相対パスのうちパッケージに存在するもの（`assets/guide.md` など）は絶対インストールパスに書き換えられます（`${OMP_PLUGIN_ROOT}`／`${CLAUDE_PLUGIN_ROOT}`／`${PLUGIN_ROOT}`／`${PLUGIN_DATA}` も展開）。パッケージの `skills/` は `<agentDir>/skills/` にインストールされ、`capabilities.json` の `ownedSkills` に記録されます。エキスパートを削除すると、具現化されたファイル、パッケージコピー、および他のエキスパート／コネクターから参照されていない所有スキルが削除されます。
- トグル：スキルを無効化すると `skill:<name>` が `disabledExtensions` に追加され（`enabledExtensions` からは削除され）、「手動呼び出しのみ」は `skills.manualSkills` を書き込み、エキスパートの無効化は `task.disabledAgents` を書き込みます。いずれも omp 設定ヘルパーを通じて `<agentDir>/config.yml` を読み書きします。カーネルの設定ウォッチャーが設定をリロードし、セッションは `/reload` でスキル／エージェントを更新します。
- ケーパビリティセンターは `skills/`、`agents/`、`experts/`、`mcp.json`、`capabilities.json` を `fs.watch`（300 ms デバウンス）で監視し、外部変更後に `ompbuddy:capabilities:changed` をプッシュしてリストを更新します。
- すべてのディレクトリのインストール／削除は `<agentDir>/.ompbuddy-tmp/` のトランザクションを通じて行われます：同一ボリュームのステージングで検証し、ターゲットをバックアップし、リネームでコミットし、失敗時は逆順にロールバックします。各リネームはターゲット／バックアップのマッピングをトランザクションの `journal.json` に追記し、成功時は `committed` マーカーを書き込みます。起動時の `recoverCapabilityTransactions` はマークのないトランザクションをロールバックし（部分出力を削除しバックアップを復元）、コミット済みの残骸を削除します。他のエキスパートが所有するエキスパートパッケージディレクトリ id は決して上書きされません。エージェント名を変更した同じ id の上書きを確認すると、古いエキスパート／所有スキルを移行して削除します。コネクタープラグインの上書きは、新しいパッケージで不要になった所有スキルと古いプラグインパッケージを削除します。ZIP のインポートは 2000 エントリ／ファイルあたり 20 MiB／合計 100 MiB に制限され、`..`、絶対パス、ドライブレター、シンボリックリンク、暗号化されたエントリを拒否します。ZIP 依存関係は `yauzl` として宣言されています。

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

表示と所有権のメタデータのみであり、有効化の唯一の真実ではありません（それは `config.yml`／`mcp.json` にあります）。破損している場合でもリストはディスクから復元でき、変更はトランザクション／アトミック置換で保存されます。

### 6.6 `sessions/**/*.jsonl`

`<agentDir>/sessions` の下の omp セッションファイル、深さ ≤3。スキャン時に OmpBuddy は：

- タイトル／時刻／ワークスペースを判定するために最初の 64 KiB と最後の 64 KiB のみを解析する。空のセッションは非表示；
- タイトル行を書き換えてリネームする：先頭行のタイトルスロットは 256 バイト固定（スペースで埋められる）で、`session`／`title` 行の `title` フィールドも更新され、行の長さを保持する。一時ファイルを介してアトミックに置換；
- `<agentDir>/sessions` の下のファイルのみを操作する。

## 7. ワークスペースとワークツリーの設定

| 項目 | ルール |
| --- | --- |
| デフォルトワークスペース | `OB_DEFAULT_CWD`（パッケージ化されておらず絶対パスの場合）、そうでなければ `<workspaceRoot>` |
| 新規グループ | `<workspaceRoot>/<name>` を作成し `workspaces` に追加；名前に `\ / : * ? " < > |` を含められず、255 文字を超えられず、`.`／`..` ではなく、Windows の予約デバイス名（`con`/`prn`/`aux`/`nul`/`com1-9`/`lpt1-9`）も使えない；結果は `<workspaceRoot>` 内に留まる必要がある；Windows では重複を大文字小文字を区別せず検出し、既存の登録済みパスを再利用する |
| ワークスペースパス | 保存と読み込み時にトリムされ絶対パスのみ；Windows では `defaultWorkspace`/`workspaceNames`/`groupOrder`/`pinnedItems` と `workspaces` は大文字小文字を区別せず照合 |
| ワークツリールート | Windows：`%LOCALAPPDATA%\<profile>\worktrees`（`LOCALAPPDATA` が欠落／絶対パスでない場合は `<profile>/worktrees` にフォールバック）；macOS/Linux：`<userData>/worktrees` |
| ワークツリーパス | `<worktreeRoot>/<repo dir name>/<base branch slug>-<8 random hex>` |
| タスクブランチのプレフィックス | `workbuddy/`；タスクブランチ名 `workbuddy/<slug>-<uid>`；タスクブランチをベースブランチには使用できない；タスクブランチをクリーンアップするのは OmpBuddy のみ |
| ベースブランチ | `HEAD`、`refs/heads/*`、`refs/remotes/*` のいずれかで、コミットに解決できる必要がある |
| 一括クリーンアップ | ルート内の、`workbuddy/` ブランチの、使用中でなく、未コミットの変更がなく、プッシュされていないコミットがなく、ロックされておらず、ディレクトリが存在し、経過時間要件を満たすワークツリーのみをクリーンアップする。経過時間はワークツリーディレクトリの変更時刻から計算される |

## 8. ビルド構成

### 8.1 バリアント成果物のレイアウト

```text
out/debug/{package.json, variant.json, electron/*.js(+.map), renderer/…}   # source maps, unminified renderer
out/prod/{package.json, variant.json, electron/*.js, renderer/…}          # minified renderer
release/OmpBuddy-<platform>-<arch>/                                         # host-platform prod package (win32/darwin/linux)
```

バリアントの `package.json`：`{ name: "ompbuddy", productName: "OmpBuddy", version, description, main: "electron/main.js" }`；`variant.json`：`{"variant":"<variant>"}`。

### 8.2 npm スクリプト

| コマンド | 動作 |
| --- | --- |
| `npm run dev` | `out/debug/electron` をコンパイル → Vite 開発サーバー（ポート 5273）→ `electron out/debug`、`OB_DEV_URL` + `OB_DEV=1` を注入 |
| `npm run build:debug` / `build:prod` | `scripts/build.mjs <variant>`：tsc（debug は `--sourceMap` 付き）+ Vite ビルド（`OB_BUILD_VARIANT`） |
| `npm run build` | `build:prod` と同じ |
| `npm run typecheck` | `tsc -p tsconfig.json --noEmit` + `tsc -p tsconfig.electron.json --noEmit` |
| `npm run start` | `electron out/debug`（バリアントは `out/debug/variant.json` から読み込み） |
| `npm run start:prod` | `out/prod` を実行；**`OB_HOME` が絶対パスであることが必須**、そうでなければ起動を拒否 |
| `npm test` | debug electron をコンパイル → `node --test tests/*.test.cjs` |
| `npm run package` | `build:prod` → `@electron/packager` が `out/prod` をホストプラットフォーム／アーキテクチャ向けにパッケージ → ホストの Bun、ネイティブアドオン、ベンダーリングされた omp をコピー → `release/`（macOS はアドホック署名を追加） |
| `npm run vendor:install` | ホストの Bun ランタイムと `pi_natives` ネイティブアドオンが不足している場合に npm からダウンロードし、その後埋め込み Bun で `install --frozen-lockfile` を実行して `vendor/oh-my-pi/node_modules` をインストール |

### 8.3 Vite（`vite.config.mts`）

- `base: "./"`、`root: "."`；開発サーバー：`port: 5273`、`strictPort: true`；
- `build.target: "chrome138"`；出力 `out/<variant>/renderer`、`emptyOutDir: true`；
- debug：`sourcemap: true`、`minify: false`；prod：`sourcemap: false`、`minify: "esbuild"`；
- ビルド時の CSP `<meta>` 注入（`apply: "build"`）：
  `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; font-src 'self' data:`

### 8.4 TypeScript

- `tsconfig.json`：レンダラー（React JSX、ESM、bundler resolution、strict）。
- `tsconfig.electron.json`：Electron メインプロセス（CommonJS、`moduleResolution: Node`、`rootDir: electron`、`outDir` 固定なし — ビルドスクリプトが `out/<variant>/electron` として渡す、strict、`node` タイプ）。

### 8.5 パッケージング（`scripts/package.mjs`）

| 項目 | 値 |
| --- | --- |
| ソースディレクトリ | `out/prod`（`electron/main.js` または `renderer/index.html` が欠落している場合は拒否） |
| 出力 | `release/OmpBuddy-<platform>-<arch>/`；Windows `OmpBuddy.exe`、macOS `OmpBuddy.app`、Linux `OmpBuddy` |
| メタデータ | `name: OmpBuddy`、`executableName: OmpBuddy`、`appBundleId: com.ompbuddy.app`；Windows はさらに `ProductName`/`FileDescription`/`CompanyName`/`InternalName` を設定 |
| アイコン | Windows は `brand/icon.ico`、macOS は `brand/icon.icns` をアプリに埋め込み；Linux と Windows は実行時に `extraResource` を介して `icon-512.png` / `icon.ico` を公開；`BrowserWindow.icon` は開発中は `brand/` を直接読み込む |
| プラットフォーム／アーキ | ホストのプラットフォーム／アーキ（`win32`/`darwin`/`linux` × `x64`/`arm64`）、`asar: false`、`prune: false`、`overwrite: true` |
| Electron バージョン | ルートの `package.json` の `devDependencies.electron` から読み込み（現在 `37.10.3`） |
| フューズ | `RunAsNode=false`、`EnableNodeOptionsEnvironmentVariable=false`、`EnableNodeCliInspectArguments=false` |
| バンドルするリソース | `resources/bun(.exe)` + `resources/pi_natives.<platform>-<arch>.node` + ランタイム依存関係（node-pty、koffi、node-screenshots とプラットフォームパッケージ、yauzl）+ プラットフォームアイコン（Windows `icon.ico`、Linux `icon-512.png`）；`vendor/oh-my-pi` → `resources/oh-my-pi`（`tests`/`test`/`__tests__`/`site`/`bench`/`.github`/`docs`/`.git` と `pi_natives.*.node` をスキップするデリファレンス済みコピー）；macOS のリソースは `OmpBuddy.app/Contents/Resources` の下に配置 |

パッケージ化後のアセットの場所：カーネルは `resources/bun(.exe)` + `resources/oh-my-pi/packages/coding-agent/src/cli.ts` を使用します（ネイティブアドオンは Bun の隣にあり、omp のローダーが execDir 候補で見つけられます）。レンダラーは `resources/app/renderer/index.html` です（ナビゲーションの許可リストはそのファイルとそのハッシュ／クエリバリアントのみを許可します）。

### 8.6 リポジトリレベルの前提条件（`scripts/vendor.mjs` と `.gitattributes`）

- Node.js `>= 22.12.0`（`package.json.engines`）。
- Git LFS は `vendor/runtime/bun/bun.exe`（Bun 1.5.0）と `vendor/oh-my-pi/packages/natives/native/pi_natives.win32-x64.node` を追跡；Windows 以外、またはファイルが欠落している／まだ LFS ポインターの場合は、`npm run vendor:install` が `npm pack @oven/bun-*` / `@oh-my-pi/pi-natives-<platform>-<arch>` を介して npm からダウンロードします：Windows は Bun を `vendor/runtime/bun/downloads/<platform>-<arch>/` に書き込み（LFS 追跡ファイルを上書きしない）、他のプラットフォームは `vendor/runtime/bun/` に書き込みます。ダウンロードは一時ファイルに書き込まれアトミックにリネームされます。
- `vendor/oh-my-pi/node_modules` が存在する必要があります（`npm run vendor:install`）。
- `.gitignore`：`node_modules/`、`out/`、`.tmp/`、`release/`、`*.log`、`vendor/runtime/bun/bun`、`vendor/runtime/bun/pi_natives.*.node`、`vendor/runtime/bun/downloads/`。
- CI（`.github/workflows/ci.yml`）：PR／プッシュで Linux + Windows（typecheck/test/package）を実行；macOS は `v*` タグまたは手動の `workflow_dispatch` のみ。アーティファクトは Unix の権限とシンボリックリンクを保持するためアップロード前に `tar.gz` としてアーカイブされます。
- 既知のバージョン：Electron `37.10.3`、TypeScript `5.7.x`、Vite `6.x`、埋め込み omp `19.8.16`。

## 9. セキュリティとランタイム定数

| 項目 | 構成 |
| --- | --- |
| ウィンドウ | `contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`、`preload: electron/preload.js`、カスタムタイトルバー（`titleBarStyle: "hidden"`；Windows/Linux は 30 px の `titleBarOverlay`、macOS はシステムのトラフィックライトと Cmd+C/V/Q/W 用のロールメニューを使用） |
| ナビゲーション | 許可リストにない URL への `will-navigate`/`will-redirect` をブロック；`setWindowOpenHandler` は常に拒否；開発時は開発サーバーのオリジンのみ許可 |
| パスを開く | `openPath` はディレクトリと安全な拡張子のみを許可：`.html .htm .txt .md .json .log .png .jpg .jpeg .gif .webp .pdf` |
| 外部リンク | `openExternal` は `http(s)://` のみを許可 |
| 単一インスタンス | `app.requestSingleInstanceLock()` は `setPath("userData")`/`setPath("sessionData")` の後に呼ばれる；デバッグと本番のプロファイルは独立しており同時実行可能 |
| 診断しきい値 | メモリ：使用率 ≥90% 警告、≥98% 失敗；空きディスク：<5 GiB 警告、<1 GiB 失敗；データディレクトリ >5 GiB 警告 |

## 10. エントリポイントと優先順位

1. **ディレクトリ解決の優先順位**：パッケージ化されていなく絶対パスの `OB_HOME` がある → `OB_HOME` ルート；それ以外は `appData/<profile>` + `localAppData/<profile>/worktrees` + `homeDir/<profile>/workspaces`。`LOCALAPPDATA` が利用できない場合、ワークツリーは `<profile>/worktrees` にフォールバック。
2. **デフォルトワークスペースの優先順位**：パッケージ化されていなく絶対パスの `OB_DEFAULT_CWD` がある → そのパス；それ以外は `<workspaceRoot>`；起動時の検証後は `settings.defaultWorkspace` が権威。
3. **カーネル環境の優先順位**：ホストプロセス環境（`OB_*`/`PI_*`/`OMP_*` を除去）→ `settings.json.env`（`OB_*` と予約キーを除去）→ 強制された分離変数。
4. **UI エントリポイント**：サイドバー → ケーパビリティセンター（スキル／エキスパート／コネクターの管理、インポート、作成／編集、ヘルスチェック、ディレクトリとカーネルの同期）；設定 → データとディレクトリ（ランタイムのバリアント／プロファイル、設定ファイル、`PI_CONFIG_ROOT`、`PI_CODING_AGENT_DIR`、userData、ワークツリーディレクトリ、デフォルトワークスペースルート）；設定 → Models & keys（プロバイダー、env）；設定 → 権限（`approvalMode`）；設定 → omp 設定（すべての `config.yml` キー）。
5. **リセット**：アプリを終了し、対応する `<profile>` ディレクトリを削除してそのバリアントをリセットします（もう一方のバリアントとホスト omp は影響を受けません）。成果物を再ビルドするには `out/` を削除します。