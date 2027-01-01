<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/svg/logo-horizontal-tagline-dark.svg">
    <img src="brand/svg/logo-horizontal-tagline.svg" width="560" alt="OmpBuddy — オープンソースのバディと、コードから日常業務まで。">
  </picture>
</p>

<h1 align="center">OmpBuddy</h1>

<p align="center">omp をベースにしたオープンソースのデスクトップコーディングエージェント — コード、日常業務、そしてオフィス作業のために。</p>

<p align="center"><a href="https://ompbuddy.atoken.tech">ompbuddy.atoken.tech</a> · <a href="https://github.com/Jayvinz/OmpBuddy/releases">リリース</a></p>

<p align="center"><a href="README.md">English</a> · <a href="README.zh-CN.md">简体中文</a> · <a href="README.zh-TW.md">繁體中文</a> · <strong>日本語</strong> · <a href="README.ko.md">한국어</a> · <a href="README.ru.md">Русский</a> · <a href="README.ar.md">العربية</a></p>

English がこのドキュメントのデフォルトかつ正規版です。翻訳は遅れる場合があります。

OmpBuddy は [oh-my-pi](https://github.com/can1357/oh-my-pi)（`omp`）コーディングエージェントのオープンソースなデスクトップ版です。omp のソースを Electron アプリの実行カーネルとして直接埋め込んでいるため、OmpBuddy がローカルにインストールされた `omp` を呼び出すことはなく、`~/.omp` の読み書きも行いません。Windows、macOS、Linux で動作し、ローカルファーストの設計です。アプリのデータ、認証情報、セッションはお使いのマシンに残り、モデルへのリクエストは設定したプロバイダーにのみ送信されます。

インターフェースはデスクトップのワークフロー向けに設計されています。ターミナル並みのエージェント機能を備えつつ、ドキュメント、ファイル、Git、日常業務のためのワークスペースを追加しています。UI は 7 言語をサポートします：English、簡体中文、繁体中文、日本語、韓国語、ロシア語、アラビア語（RTL）。

<p align="center">
  <img src="docs/assets/ompbuddy-main-window.png" alt="OmpBuddy のメインウィンドウ" width="860">
</p>

## 機能

- **セッションとワークスペース** — セッションの作成、再開、名前変更、ピン留め、削除。ワークスペースグループへの整理。ドラッグ＆ドロップによるグループとピン留め項目の並び替え。グループ間のタスク移動。一括操作の実行。全セッションの検索と迅速な切り替え。
- **チャットとツール** — ストリーミング応答と思考プロセス、シンタックスハイライト付き Markdown、画像とファイルの添付、スクリーンショットに関する質問、モデルと思考レベルのピッカー、コンテキスト使用量の内訳、承認プロンプト、ライブツールカード、ゴール／ループの状態、omp TUI を埋め込んだコンパクトな CLI ターミナルモード。
- **右側の作業ベンチ** — ワークスペースのファイルツリーとプレビュー、Git 変更（統合／分割差分、ステージ／アンステージ／破棄／復元／削除、コミット、プッシュ）、複数ターミナル、埋め込みブラウザー、一時的なサイド会話。
- **Git とワークツリー** — ブランチ検索、ローカル／リモートブランチ、プル、未コミット変更のあるワークツリーを保護するブランチ切り替え、およびタスクごとの分離されたワークツリーと安全な一括クリーンアップのプレビュー。
- **ケーパビリティセンター** — サイドバーからスキル、エキスパート（サブエージェント）、MCP コネクターを管理。定義の作成・編集、ローカルフォルダー、ZIP、エキスパートパッケージ、コネクタープラグインパッケージ、`mcp.json` のインポート。保存前の検証、実際の設定でのコネクターテスト、上書き時のバックアップ、外部変更の監視、omp 経由でのスキル／エキスパートの再読み込み。
- **オートメーションとワークフロー** — プロンプト（新規または既存セッション）またはシェルコマンドを実行する単発・間隔・cron オートメーション。実行履歴、通知、タイムアウト、未実行分のリカバリー。さらにゴール／ループ制御、メモリーセンター、モデルロール、アドバイザーモデル。
- **モデルと権限** — `models.yml` にレンダリングされるカスタムモデルプロバイダー、環境変数の注入、デフォルトモデルとモデルロール、omp にマッピングされる 4 つの承認モード、検証と再読み込みを備えた完全な omp 設定エディター。
- **ローカルかつ分離** — ワークスペースごとに 1 つの omp カーネル、分離された設定／プロファイルディレクトリ、バックアップ付きのアトミックな設定書き込み、ホストの `~/.omp` プロファイルへのアクセスなし。
- **外観と言語** — ライト、ダーク、システム、および名前付きテーマ。右から左に書くアラビア語を含む 7 つの UI 言語。

## クイックスタート

必要なもの：

- Node.js `>= 22.12` と npm。
- Linux：初回の `npm install` で `node-pty` をビルドするための `python3`、`make`、`g++`。
- Git LFS は任意です。LFS のランタイム成果物が不足している場合、`npm run vendor:install` が npm から現在のプラットフォーム用の Bun と `pi_natives` ネイティブアドオンをダウンロードします。Windows では、ダウンロードした Bun は `vendor/runtime/bun/downloads/` に置かれるため、LFS で追跡されるファイルは変更されません。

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

`npm run package` はホストプラットフォーム向けのポータブルディレクトリを `release/OmpBuddy-<platform>-<arch>/` に生成し（Windows は `OmpBuddy.exe`、macOS は `OmpBuddy.app`、Linux は `OmpBuddy`）、ネイティブインストーラー（Windows NSIS `.exe`、macOS `.dmg`、Linux `.deb`）も作成します。CI は Windows、Linux、macOS 向けのアーカイブとインストーラーも公開しています（Windows NSIS `.exe` と macOS arm64 + x64 `.dmg` は Linux runner でクロスビルド）。[リリース](https://github.com/Jayvinz/OmpBuddy/releases)を参照してください。

## データと分離

| 領域 | 場所 | 備考 |
| --- | --- | --- |
| ホスト omp | `~/.omp` | 読み書き一切なし |
| OmpBuddy デバッグ | Windows: `%APPDATA%\OmpBuddy-debug` と `%LOCALAPPDATA%\OmpBuddy-debug\worktrees`；macOS: `~/Library/Application Support/OmpBuddy-debug`；Linux: `~/.config/OmpBuddy-debug` | `npm run dev`、`out/debug`、`npm start`。`PB_HOME` はパッケージ化されていないビルドにのみ適用される |
| OmpBuddy 本番 | Windows: `%APPDATA%\OmpBuddy` と `%LOCALAPPDATA%\OmpBuddy\worktrees`；macOS: `~/Library/Application Support/OmpBuddy`；Linux: `~/.config/OmpBuddy` | `out/prod` およびパッケージ化されたビルド（常に本番） |

- 各プロファイルには `settings.json`、`omp/`（`PI_CONFIG_ROOT`）、`omp/agent/`（`PI_CODING_AGENT_DIR`）、`logs/` が含まれます。
- デフォルトのワークスペースは `~/OmpBuddy/workspaces`（本番）と `~/OmpBuddy-debug/workspaces`（デバッグ）の下にあります。
- カーネルは常に `PI_CONFIG_ROOT=<profile>/omp`、`PI_CODING_AGENT_DIR=<profile>/omp/agent`、`PI_NO_PTY=1` を受け取ります。ホストの `PB_*`、`PI_*`、`OMP_*` 変数は除去され、`settings.json` は予約キーを上書きできません。
- `PB_*` 変数（`PB_HOME`、`PB_DEFAULT_CWD`、`PB_BUN`、`PB_OMP_CLI`、`PB_DEV_URL`）はパッケージ化されていないビルドにのみ適用されます。`npm run start:prod` は `PB_HOME` が絶対パスであることを要求し、実際の本番プロファイルに触れないようにします。

## アーキテクチャ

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

カーネルの連携チェーンは：レンダラー → preload IPC → `OmpKernel` → `bun vendor/oh-my-pi/packages/coding-agent/src/cli.ts --mode rpc-ui` → omp JSONL RPC v2（チャンク再結合）→ イベントがレンダラーにプッシュバックされます。

ベンダーリングされた omp ソースへの唯一の変更は、`vendor/oh-my-pi/packages/utils/src/dirs.ts` の `getBaseConfigRoot()` が絶対パスの `PI_CONFIG_ROOT` を尊重するようにした点で、これによりすべてのカーネルが OmpBuddy プロファイル内に保たれます。

## 設定とドキュメント

- [設定リファレンス](docs/configuration.ja.md) — ディレクトリレイアウト、環境変数、`settings.json` スキーマ、埋め込み omp 設定（`models.yml`、`config.yml`、`mcp.json`、スキル／エージェント）、ワークスペースとワークツリー、ビルド／パッケージ構成、ランタイムのセキュリティ定数。
- 翻訳：[English](docs/configuration.md) · [简体中文](docs/configuration.zh-CN.md) · [繁體中文](docs/configuration.zh-TW.md) · [日本語](docs/configuration.ja.md) · [한국어](docs/configuration.ko.md) · [Русский](docs/configuration.ru.md) · [العربية](docs/configuration.ar.md)

クイックリファレンス：

- **設定** — `<profile>/settings.json` はワークスペース、言語、テーマ、プロバイダー、環境変数、承認モード、ピン留め／グループ状態を保存します。設定と生成ファイルは該当する場合にバックアップ付きでアトミックに書き込まれます。
- **カスタムプロバイダー** — 設定 → Models & keys で構成され、`<agentDir>/models.yml` にレンダリングされます。保存前に `omp models --json` による検証パスが実行されます。環境変数（例：`DEEPSEEK_API_KEY=...`）はカーネルプロセスに注入されます。
- **omp 設定** — ダイアログの omp 設定セクションは、omp 自身のレジストリを通じて `<agentDir>/config.yml` を読み書きし、`omp config list/get/set/reset` の全機能をカバーします。検索、検証、リセット、隠し値の扱いを備えています。`approvalMode` は `tools.approvalMode` と同期を保ちます。
- **ケーパビリティ** — スキル、エージェント、MCP サーバーは `<agentDir>/skills/`、`<agentDir>/agents/`、`<agentDir>/mcp.json` の下にあります。表示用メタデータは `<profile>/capabilities.json` にあります。インポートされたコネクターは無効状態で開始し、コネクターの `env`／`headers` は `mcp.json` に平文で保存されます。
- **データ安全性** — アプリは `~/.omp` を読み込まず、カーネルプロセスを分離されたパスに保ち、ナビゲーションと `openPath` の許可リストを制限し、ビルド時に注入される本番用 CSP を同梱します。

## 既知の制限

- パッケージは `@electron/packager` でホストプラットフォーム向けにビルドされたポータブルディレクトリで、ネイティブインストーラー（ユーザーごとにインストールされる NSIS `.exe`、macOS `.dmg`、Linux `.deb`）にも梱包されます。macOS ビルドはアドホック署名で、公証はされていません。
- Linux のパッケージングは `npm ci` 中にビルドされる `node-pty/build/Release/pty.node` に依存します。macOS／Linux のスクリーンショットはシステムの画面収録権限とデスクトップセッションに依存します（Wayland では Electron の `desktopCapturer` にフォールバックする場合があります）。
- omp の `form` プロンプトはまだレンダリングされません。`ask` はサポートされています。音声入力（STT）は接続されていません。
- WorkBuddy のクラウド機能（スキル／エキスパート／コネクターマーケットプレイス、クラウド同期と共有、エキスパートチーム、公開レビュー、クラウドセキュリティスキャン、サーバー側コネクター認証、クラウドスケジュール／タスク、WeCom／Feishu コネクター、computer-use プラグイン）は再現されていません。ケーパビリティセンターはローカルフォルダー／ZIP のインポートとカスタム定義をサポートしますが、リモートマーケットプレイスはありません。ローカル OAuth フローは提供されていません（headers／env トークンを使うか、コネクターパッケージのインポート後に認証情報を手動で入力してください）。エキスパートのインポートは単一エージェントのパッケージのみをサポートします（`members` チームは拒否されます）。パッケージの hooks／bin は保持されますが実行されません。「Ask only」は新規セッションでは `/plan on` にマッピングされます。
- コネクターのヘルスチェックは別の Bun ヘルパーで実行され、最新のテスト結果を報告しますが、ライブのカーネル状態は反映しません。コネクターの変更にはカーネルの再起動が必要です。実行中のタスクがある場合は、タスク完了後にカーネルが再起動されます。スキル／エキスパートは `/reload` で再読み込みされます。
- 読み取り専用のスキル／エキスパートソース（プロジェクト、拡張機能、組み込み、他のエージェントディレクトリ）は有効化／無効化はできますが、編集や削除はできません。スキル／エキスパートのトグルは omp 設定キー（`disabledExtensions`／`enabledExtensions`、`task.disabledAgents`、`skills.manualSkills`）を書き込みます。
- 旧 `<profile>/worktrees` の場所にあるワークツリーは自動移行されません。古いセッションは引き続き開けますが、一括クリーンアップからは除外され、診断ページに警告が表示されます。
- Windows のネイティブアドオンはビルド済み npm パッケージ `@oh-my-pi/pi-natives-win32-x64@19.8.16` を使用します。Rust 部分の再ビルドには Bun 1.5.0 が必要です（`bun --cwd=packages/natives run build`）。

## ライセンスと告知

- プロジェクトのコードは MIT ライセンスです（[`LICENSE`](LICENSE) を参照）。埋め込み omp ソースは MIT ライセンスで（`vendor/oh-my-pi/LICENSE` を参照）、変更は `vendor/oh-my-pi/OMPBUDDY_VENDOR.md` に記録されています。
- ブランド名、ロゴ、色、コピーガイドラインは [`brand/README.md`](brand/README.md) にあります。ブランドアセットは CC BY 4.0 の帰属表示を付けて再利用するのが最適です。
- OmpBuddy は omp をベースにした独立したオープンソースプロジェクトであり、Stencil Labs や Tencent WorkBuddy とは提携しておらず、承認も受けていません。WorkBuddy はインターフェースのインタラクションの参考としてのみ使用され、このプロジェクトには WorkBuddy のコードやアセットは含まれていません。