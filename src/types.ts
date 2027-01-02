import type { AppLanguage } from "./lib/locale";

export type { AppLanguage };
export type {
  ShortcutActionId,
  ShortcutBinding,
  ShortcutScope,
  ShortcutRegistrationStatus,
  ShortcutStatus,
} from "./lib/shortcuts";

export interface AppInfo {
  name: string;
  version: string;
  ompVersion: string;
  variant: "debug" | "prod";
  profileName: string;
  configFile: string;
  ompRoot: string;
  agentDir: string;
  backupDir?: string;
  userDataDir: string;
  worktreesDir: string;
  workspaceRoot: string;
  packaged: boolean;
  platform: string;
  username?: string;
  electronVersion?: string;
  logsDir: string;
  settingsRecoveryWarning?: string | null;
}

export interface UpdateCheckResult {
  currentVersion: string;
  latestVersion: string | null;
  hasUpdate: boolean;
  releaseUrl: string | null;
  downloadUrl: string | null;
  assetName: string | null;
}

export interface UpdateDownloadResult {
  canceled: boolean;
  path?: string;
  folder?: string;
}

export interface UpdateDownloadProgress {
  received: number;
  total: number;
}

export type SessionMode = "chat" | "cli";
export type SessionStatus = "working" | "completed" | "failed" | "pending" | "planning";
export type SessionFilterDate = "Today" | "Last 7 days" | "Last 30 days";

export interface SessionFilterState {
  status: SessionStatus | null;
  date: SessionFilterDate | null;
}

export type SearchCategory = "task" | "group" | "file" | "capability";
export type SearchMatchLevel = 1 | 2 | 3 | 4 | 5 | 6;
export type SearchHighlightRange = [number, number];

export interface SearchAnchor {
  sessionId?: string;
  sessionFile?: string;
  cwd?: string;
  groupCwd?: string;
  messageId?: string;
  matchKeyword?: string;
  workspace?: string;
  path?: string;
  capabilityKind?: "skill" | "expert" | "connector";
  name?: string;
}

export interface SearchMeta {
  updatedAt?: number;
  status?: string;
  workspace?: string;
  groupCwd?: string;
  taskCount?: number;
}

export interface SearchResult {
  category: SearchCategory;
  id: string;
  title: string;
  summary?: string;
  matchLevel: SearchMatchLevel;
  score: number;
  titleHighlights?: SearchHighlightRange[];
  summaryHighlights?: SearchHighlightRange[];
  anchor: SearchAnchor;
  meta?: SearchMeta;
}

export interface SearchGroup {
  category: SearchCategory;
  total: number;
  items: SearchResult[];
  hasMore: boolean;
  displayTotalFloor?: number;
}

export interface SearchResponse {
  groups: SearchGroup[];
  bestMatch?: SearchResult;
}

export interface SearchRequest {
  keyword: string;
  category?: SearchCategory;
  limit?: number;
  currentSessionId?: string;
  currentWorkspace?: string;
}

export interface SearchVisitInput {
  category: SearchCategory;
  id: string;
  title: string;
  summary?: string;
  anchor?: SearchAnchor;
  meta?: SearchMeta;
}

export interface SearchVisit extends SearchVisitInput {
  visitedAt: number;
  visitCount?: number;
}

export interface SessionWorktreeInfo {
  path: string;
  branch: string;
  baseBranch: string;
  repoCwd: string;
  baseRef?: string;
}

export interface PinnedItem {
  kind: "session" | "group";
  id: string;
}

export type WorkspaceTrust = "trusted" | "restricted";

export interface CloneWorkspaceResult {
  settings: Settings;
  folder: string;
}

export interface SessionInfo {
  id: string;
  file: string;
  dir: string;
  cwd: string;
  groupCwd: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  status: SessionStatus;
  mode: SessionMode;
  worktree?: SessionWorktreeInfo;
  archivedAt?: number;
}

export type SubagentStatus = "pending" | "running" | "completed" | "failed" | "aborted";
export type SubagentTranscriptStatus = Extract<SubagentStatus, "running" | "completed" | "failed" | "aborted">;

export interface SessionSubagentTranscript {
  id: string;
  sessionFile: string;
  agent: string;
  task?: string;
  parentToolCallId?: string;
  status: SubagentTranscriptStatus;
  timestamp?: number;
  updatedAt: number;
  durationMs?: number;
  vibeTier?: "fast" | "good";
  vibeState?: "running" | "idle" | "stopped";
}

export interface SessionDeleteResult {
  orphanArtifacts?: string;
}

export interface SubagentInfo {
  id: string;
  index: number;
  agent: string;
  agentSource?: string;
  description?: string;
  task?: string;
  assignment?: string;
  status: SubagentStatus;
  sessionFile?: string;
  parentToolCallId?: string;
  lastUpdate: number;
  durationMs?: number;
  toolCount?: number;
  currentTool?: string;
  lastIntent?: string;
  detached?: boolean;
  vibeTier?: "fast" | "good";
  vibeState?: "running" | "idle" | "stopped";
}

export type EditCommand = "undo" | "redo" | "cut" | "copy" | "paste" | "selectAll";

export type DiagnosticStatus = "pass" | "warn" | "fail";

export interface DiagnosticItem {
  id: string;
  category: string;
  label: string;
  status: DiagnosticStatus;
  summary: string;
  detail?: string;
}

export interface DiagnosticsReport {
  generatedAt: number;
  durationMs: number;
  items: DiagnosticItem[];
}

export interface FsEntry {
  name: string;
  path: string;
  kind: "dir" | "file";
  ext?: string;
}

export interface FsListResult {
  entries: FsEntry[];
  truncated: boolean;
}

export interface FsMentionEntry {
  type: "file" | "folder";
  relativePath: string;
  fileName?: string;
  folderName?: string;
}

export interface FsMentionSearchResult {
  results: FsMentionEntry[];
  truncated: boolean;
}

export type FsReadResult =
  | { kind: "text"; content: string; language: string; size: number; encoding: "utf8" | "gb18030"; mtimeMs: number }
  | { kind: "image"; dataUrl: string; mime: string; size: number; mtimeMs: number }
  | { kind: "media"; media: "audio" | "video" | "pdf"; mime: string; size: number }
  | { kind: "binary"; size: number; mtimeMs: number }
  | { kind: "too-large"; size: number; limit: number; mtimeMs: number };

export interface FsMediaResult {
  url: string;
  media: "audio" | "video" | "pdf";
  mime: string;
}

export interface FsWriteResult {
  mtimeMs: number;
  size: number;
}

export interface FsRenameResult {
  path: string;
}

export interface BackupEntry {
  id: string;
  ts: number;
  turn: number;
  round?: number;
  toolCallId?: string;
  toolName: string;
  relPath: string;
  existed: boolean;
  size: number;
  sha256?: string;
  file?: string;
  pruned: boolean;
}

export interface BackupReadResult {
  entry: BackupEntry;
  backupText?: string;
  currentText?: string;
  binary?: boolean;
  tooLarge?: boolean;
}

export interface BackupRestoreResult {
  relPath: string;
  deleted: boolean;
}

export interface BackupSessionStats {
  sessionId: string;
  entries: number;
  files: number;
  bytes: number;
}

export interface BackupStats {
  sessions: BackupSessionStats[];
  totalBytes: number;
}

export interface BackupPathsResult {
  paths: string[];
}

export type ChangeScope = "all" | "session" | "lastTurn";

export interface BackupSettings {
  maxFileBytes?: number;
  maxSessionBytes?: number;
  excludes?: string[];
}

export type StorageItemId = "logs" | "file-backups" | "model-backups" | "crash-dumps";

export interface StorageItem {
  id: StorageItemId;
  label: string;
  description: string;
  path: string;
  bytes: number;
  files: number;
  sessions?: number;
  oldestMs?: number;
  confirm: boolean;
}

export interface StorageUsage {
  items: StorageItem[];
  totalBytes: number;
}

export interface StorageClearResult {
  id: StorageItemId;
  removedFiles: number;
  freedBytes: number;
  errors?: string[];
}

export type GitChangeStatus =
  | "added"
  | "modified"
  | "deleted"
  | "renamed"
  | "copied"
  | "untracked"
  | "conflicted"
  | "other";

export interface GitChangeFile {
  path: string;
  origPath?: string;
  status: GitChangeStatus;
  statusText: string;
  staged: boolean;
  unstaged: boolean;
  untracked: boolean;
  additions: number;
  deletions: number;
  binary?: boolean;
}

export interface GitChangesInfo {
  isGit: boolean;
  branch?: string;
  files: GitChangeFile[];
}

export type GitFileDiff =
  | { kind: "diff"; unified: string }
  | { kind: "none" }
  | { kind: "binary" }
  | { kind: "too-large" };

export interface TerminalCreateResult {
  id: string;
  shell: string;
  cwd: string;
  title: string;
}

export interface TerminalDataEvent {
  id: string;
  data: string;
}

export interface TerminalExitEvent {
  id: string;
  exitCode: number;
  signal?: number;
}

export interface CliStartRequest {
  workspace: string;
  sessionId: string;
  sessionFile?: string;
  prompt?: string;
  cols?: number;
  rows?: number;
  /** Current OmpBuddy terminal theme; Windows ConPTY swallows OSC 11, so the child starts from COLORFGBG. */
  theme?: "light" | "dark";
}

export interface CliStartResult {
  id: string;
  sessionId: string;
  sessionFile?: string;
}

export interface CliStopResult {
  sessionFile?: string;
}

export interface CliBufferResult {
  data: string;
  seq: number;
}

export interface CliDataEvent {
  id: string;
  data: string;
  seq: number;
}

export interface CliExitEvent {
  id: string;
  workspace: string;
  sessionId: string;
  exitCode: number | null;
  signal?: number;
}

export interface CliSessionFileEvent {
  id: string;
  workspace: string;
  sessionId: string;
  file: string;
}

export interface BrowserOpenTabEvent {
  url: string;
}

export interface BrowserFindResultEvent {
  webContentsId: number;
  requestId: number;
  activeMatchOrdinal: number;
  matches: number;
  finalUpdate: boolean;
}

export interface BrowserNoticeEvent {
  kind: "download-blocked" | "info";
  message: string;
}

export type BtwStatus = "running" | "complete" | "cancelled" | "error";

export interface BtwTurn {
  question: string;
  answer: string;
  status: BtwStatus;
  createdAt: number;
  updatedAt: number;
  error?: string;
}

export interface BtwRecord extends BtwTurn {
  id: string;
  leafId?: string | null;
  followUps?: BtwTurn[];
}

export type ResourceProcessCategory = "main" | "window" | "gpu" | "utility" | "other";

export interface ResourceProcess {
  pid: number;
  category: ResourceProcessCategory;
  name: string;
  rssBytes: number;
  cpuPercent: number;
}

export interface ResourceModule {
  category: ResourceProcessCategory;
  processCount: number;
  rssBytes: number;
  cpuPercent: number;
}

export interface ResourceSnapshot {
  sampledAt: number;
  uptimeSeconds: number;
  appVersion: string;
  packaged: boolean;
  platform: string;
  electronVersion: string;
  cpuCount: number;
  totalMemoryBytes: number;
  freeMemoryBytes: number;
  totalRssBytes: number;
  totalCpuPercent: number;
  processCount: number;
  processes: ResourceProcess[];
  modules: ResourceModule[];
}

export interface GitBranchInfo {
  name: string;
  ref: string;
  type: "local" | "remote";
  isCurrent?: boolean;
  inWorktree?: boolean;
}

export interface GitInfo {
  isGit: boolean;
  repoRoot?: string;
  currentBranch?: string;
  branches: GitBranchInfo[];
  worktreeCount?: number;
}

export interface GitDirtyFile {
  path: string;
  status: string;
  staged: boolean;
  untracked: boolean;
}

export interface GitDirtyInfo {
  isGit: boolean;
  currentBranch?: string;
  files: GitDirtyFile[];
}

export type GitDirtyAction =
  | { policy: "abort" }
  | { policy: "stash" }
  | { policy: "discard" }
  | { policy: "commit"; files: string[]; message: string };

export interface WorktreeCreateResult {
  repoCwd: string;
  worktreePath: string;
  taskBranch: string;
  baseBranch: string;
  baseRef?: string;
}

export interface WorktreeCleanupCriteria {
  mode: "days" | "all";
  olderThanDays?: number;
}

export interface WorktreeCleanupEntry {
  path: string;
  branch?: string;
  modifiedAt?: number;
  exists: boolean;
  removable: boolean;
  skipReason?: "in-use" | "locked" | "missing" | "uncommitted" | "unpushed" | "unknown" | "recent";
}

export interface WorktreeCleanupPreview {
  repoCwd: string;
  entries: WorktreeCleanupEntry[];
  removableCount: number;
}

export interface WorktreeCleanupResultEntry {
  path: string;
  branch?: string;
  outcome: "success" | "failed" | "skipped";
  worktreeRemoved: boolean;
  branchRemoved: boolean;
  error?: string;
  skipReason?: WorktreeCleanupEntry["skipReason"];
}

export interface WorktreeCleanupResult {
  entries: WorktreeCleanupResultEntry[];
  cleanedPaths: string[];
  deletedSessionIds: string[];
}

export interface SessionWorktreeMeta extends SessionWorktreeInfo {
  sessionId: string;
  groupCwd: string;
  createdAt: number;
}

export interface NewTaskGitOptions {
  useWorktree?: boolean;
  baseBranch?: string;
}

export interface ModelThinkingConfig {
  mode: string;
  efforts?: string[];
  defaultLevel?: string;
  effortMap?: Record<string, unknown>;
  supportsDisplay?: boolean;
  requiresEffort?: boolean;
  minLevel?: string;
  maxLevel?: string;
  levels?: string[];
  extra?: Record<string, unknown>;
}

export interface CustomModelConfig {
  id: string;
  name?: string;
  api?: string;
  kind?: string;
  baseUrl?: string;
  reasoning?: boolean;
  thinking?: ModelThinkingConfig;
  input?: string[];
  supportsTools?: boolean;
  contextWindow?: number;
  maxContextWindow?: number;
  maxTokens?: number;
  omitMaxOutputTokens?: boolean;
  imageCountBudget?: number;
  imageInputDecoder?: "stb";
  cost?: Record<string, number>;
  promptCache?: Record<string, unknown>;
  premiumMultiplier?: number;
  voice?: string;
  speechFormats?: string[];
  headers?: Record<string, string>;
  compat?: Record<string, unknown>;
  sideTurnCache?: string;
  preferWebsockets?: boolean;
  tokenizer?: string;
  snapcompactShape?: Record<string, unknown>;
  contextPromotionTarget?: string;
  compactionModel?: string;
  remoteCompaction?: Record<string, unknown>;
  extra?: Record<string, unknown>;
}

export interface EnvEntry {
  key: string;
  value: string;
}

export interface ProviderDiscovery {
  type: string;
  timeoutMs?: number;
  injectV1?: boolean;
  advertisedReasoning?: boolean;
}

export interface CustomProvider {
  id: string;
  name?: string;
  api?: string;
  type?: string;
  baseUrl?: string;
  apiKey?: string;
  auth?: "apiKey" | "none" | "oauth";
  /** OmpBuddy-only record of the credential mode the user picked; never written to models.yml. */
  credentialMode?: "key" | "env" | "command" | "none" | "oauth";
  authHeader?: boolean;
  headers?: Record<string, string>;
  discovery?: ProviderDiscovery;
  modelOverrides?: Record<string, unknown>;
  compat?: Record<string, unknown>;
  remoteCompaction?: Record<string, unknown>;
  disableStrictTools?: boolean;
  guardrailIdentifier?: string;
  guardrailVersion?: string;
  guardrailTrace?: string;
  requestMetadata?: Record<string, string>;
  transport?: "pi-native";
  extra?: Record<string, unknown>;
  models: CustomModelConfig[];
}

export type OmpModelsMode = "list" | "refresh" | "validate" | "test";

export interface OmpModelsRunRequest {
  mode: OmpModelsMode;
  kind?: "chat" | "all";
  providers?: CustomProvider[];
  targetProvider?: string;
  targetModel?: string;
  targetCredentialMode?: "key" | "env" | "command" | "none" | "oauth";
  probeMode?: "auto" | "config" | "endpoint" | "chat";
  probeUrl?: string;
  timeoutMs?: number;
  workspace?: string;
  env?: Record<string, string>;
}

export interface OmpModelRow {
  provider: string;
  id: string;
  selector?: string;
  name?: string;
  contextWindow?: number;
  maxTokens?: number;
  reasoning?: boolean;
  thinking?: string[];
  pricingStatus?: string;
  compat?: Record<string, unknown>;
  input?: string[];
  cost?: Record<string, number>;
  kind?: string;
}

export interface ModelDiagnostic {
  severity: "error" | "warning" | "info";
  provider?: string;
  model?: string;
  field?: string;
  entryType?: "provider" | "model" | "modelOverride" | "discovery" | "config";
  code: string;
  message: string;
  raw?: string;
  suggestion?: string;
}

export interface OmpDiscoveryFailure {
  provider: string;
  status: string;
  error: string;
}

export type OmpModelsErrorKind =
  | "config"
  | "timeout"
  | "spawn"
  | "unknown"
  | "auth"
  | "network"
  | "dns"
  | "tls"
  | "bad-url"
  | "rate-limit"
  | "server"
  | "not-found";

export interface EndpointProbeResult {
  status: "ok" | "unsupported" | "failed" | "skipped";
  latencyMs: number;
  httpStatus?: number;
  errorKind?: OmpModelsErrorKind;
  message?: string;
}

export interface OmpModelsRunResult {
  ok: boolean;
  durationMs: number;
  models: OmpModelRow[];
  warnings: string[];
  discoveryFailures: OmpDiscoveryFailure[];
  diagnostics: ModelDiagnostic[];
  configInvalid: boolean;
  stderr: string;
  probe?: EndpointProbeResult;
  errorKind?: OmpModelsErrorKind;
  message?: string;
}

export interface ProviderCatalogProvider {
  id: string;
  name: string;
  connectedName?: string;
  group: "recommended" | "api-key" | "oauth" | "local" | "gateway" | "cloud" | "other";
  envVars: string[];
  loginKinds: string[];
  apiKeyFormat?: string;
  available: boolean;
  showInLoginList: boolean;
  disabled?: string;
  allowsMissingApiKey?: boolean;
  allowUnauthenticated?: boolean;
  local: boolean;
  defaultModel?: string;
  baseUrl?: string;
  baseUrlEnv?: string;
  logo?: string;
  loginGroup?: { title: string; label: string; order: number };
  authUrl?: string;
  instructions?: string;
  validateUrl?: string;
}

export interface ProviderCatalog {
  generatedAt: string;
  providers: ProviderCatalogProvider[];
  endpointTypes: Array<{ id: string; kind: string; aliases: string[] }>;
  providerApis: string[];
  modelApis: string[];
  discoveryTypes: Array<{ type: string; options: string[] }>;
  modelKinds: string[];
  thinkingModes: string[];
  thinkingEfforts: string[];
  modelTokenizers: string[];
  compatKeys: string[];
  degraded?: boolean;
}

export interface ProviderCatalogResult {
  catalog: ProviderCatalog;
  systemEnvVars: string[];
}

export interface ProviderHealthRecord {
  status: "ok" | "failed" | "skipped";
  code?: string;
  message?: string;
  latencyMs?: number;
  testedAt: string;
  configHash: string;
}

export type ProviderHealthMap = Record<string, ProviderHealthRecord>;

export interface LoginProviderInfo {
  id: string;
  name: string;
  available: boolean;
  authenticated: boolean;
}

export interface LogoutAccountInfo {
  credentialId: number;
  provider: string;
  label: string;
  detail: string;
  type: "api_key" | "oauth";
  active: boolean;
}

export type ApprovalMode = "yolo" | "write" | "always-ask" | "always-ask-cached";

export type CloseBehavior = "quit" | "tray";

export interface DesktopStatus {
  trayAvailable: boolean;
  trayVisible: boolean;
  autoLaunch: boolean;
  autoLaunchEffective: boolean;
  preventSleepActive: boolean;
  closeBehavior: CloseBehavior;
}

export type ThemeId = "light" | "dark" | "system" | "bamboo-mist" | "warm-paper" | "sea-salt" | "deep-sea";

export interface SetupState {
  version: 1;
  completedVersion: number;
  skippedVersion?: number;
  forced: boolean;
  suppressed: boolean;
  autoShowDate?: string;
  autoShowStreak?: number;
  updatedAt?: string;
}

export interface Settings {
  version: 1;
  language?: AppLanguage;
  theme: ThemeId;
  workspaces: string[];
  workspaceNames?: Record<string, string>;
  workspaceTrust?: Record<string, WorkspaceTrust>;
  pinnedItems?: PinnedItem[];
  groupSortMode?: "updatedAt" | "manual";
  groupOrder?: string[];
  defaultWorkspace?: string;
  defaultModel?: string;
  approvalMode: ApprovalMode;
  thinkingLevel?: string;
  /** Streaming status "欢迎语" tips; false hides them (user dismissed in chat or via settings). */
  loadingTips?: boolean;
  /** Message behavior while a task is running: queue after current turn or steer immediately. */
  runningSendMode?: "follow_up" | "steer";
  /** Interface font size level 1..6; 2 is the default. */
  fontSize?: 1 | 2 | 3 | 4 | 5 | 6;
  /** Compact spacing and fewer decorations. */
  compactMode?: boolean;
  /** Window close behavior: quit the app or keep running in the tray. */
  closeBehavior?: CloseBehavior;
  /** Launch OmpBuddy when signing in to the OS. */
  autoLaunch?: boolean;
  /** Keep the system awake while tasks are running. */
  preventSleepWhileRunning?: boolean;
  /** Desktop notification preferences. */
  notifications?: { enabled?: boolean };
  /** Keyboard shortcut overrides (actionId -> binding text); only non-default entries are stored. */
  shortcuts?: Record<string, string>;
  providers: CustomProvider[];
  env: Record<string, string>;
  providerIcons?: Record<string, string>;
  fallbackImageCountBudget?: number | "off";
  backup?: BackupSettings;
  remoteEnabled?: boolean;
  remoteRelayUrl?: string;
}

export interface RemoteDeviceInfo {
  id: string;
  name: string;
  pairedAt: number;
  lastSeenAt?: number;
}

export interface RemotePairingInfo {
  url: string;
  expiresAt: number;
  qrDataUrl: string;
}

export interface RemoteStatus {
  enabled: boolean;
  relayUrl: string;
  connected: boolean;
  connecting: boolean;
  lastError: string | null;
  hasRegistrationKey: boolean;
  devices: RemoteDeviceInfo[];
  pairing: RemotePairingInfo | null;
  desktopName: string;
}

export interface RemoteSessionOpenedPayload {
  workspace: string;
  session: SessionInfo;
}

export interface RemoteUiResolvedPayload {
  workspace: string;
  requestId: string;
}

export interface ImportedModelsYml {
  ok: boolean;
  error?: string;
  providers?: Array<Record<string, unknown>>;
  providerIcons?: Record<string, string>;
  fallbackImageCountBudget?: number | "off";
  unknownKeys: string[];
}

export interface ChatProbeResult {
  ok: boolean;
  status: "ok" | "failed" | "skipped" | "unsupported";
  httpStatus?: number;
  latencyMs: number;
  errorKind?: OmpModelsErrorKind;
  code?: string;
  message: string;
  fallback?: boolean;
}

export interface ModelBackupItem {
  name: string;
  savedAt: string;
  providerCount: number;
  defaultModel: string;
  isLastGood: boolean;
}

export interface OmpSettingOption {
  value: string;
  label: string;
  description?: string;
  /** Runtime value (theme name, audio device); excluded from the translated source manifest. */
  dynamic?: boolean;
}

export interface OmpSettingEntry {
  id: string;
  tab: string;
  group?: string;
  label: string;
  description: string;
  warning?: string;
  valueType: string;
  control: "boolean" | "select" | "text" | "number" | "json" | "multiselect";
  options?: OmpSettingOption[];
  ordered?: boolean;
  secret: boolean;
  defaultValue: unknown;
  value: unknown;
  effective: unknown;
  isSet: boolean;
  hasGlobal: boolean;
  globalValue: unknown;
  provenance: string;
  envName?: string;
  /** Not shown in the settings panel: internal key without ui.tab, or its ui.condition is false. */
  hidden?: boolean;
}

export interface OmpSettingsSnapshot {
  configPath: string;
  tabs: string[];
  entries: OmpSettingEntry[];
}

export interface OmpSettingChange {
  key: string;
  reset?: boolean;
  text?: string;
  value?: unknown;
}

export type ToolPolicy = "allow" | "prompt" | "deny";
export type ToolPolicyChoice = ToolPolicy | "default";
export type ToolApprovalRecord = Record<string, ToolPolicy>;

export interface GrantRow {
  key: string;
  tool: string;
  approvedAt: string;
}

export interface ApprovalGrant {
  key: string;
  tool: string;
  subject: string;
  approvedAt: string;
}

export interface PickDirectoryResult {
  canceled: boolean;
  folder?: string;
}

export type PersonalizationKind = "personality" | "append";

export interface PersonalizationFileState {
  exists: boolean;
  content: string;
  path: string;
  tooLarge?: boolean;
  error?: string;
}

export interface PersonalizationProjectState {
  exists: boolean;
  path: string;
}

export interface PersonalizationState {
  personalityFile: PersonalizationFileState;
  appendSystem: PersonalizationFileState;
  appendSystemProject: PersonalizationProjectState;
}

export interface PickedFileItem {
  kind: "image" | "text";
  name: string;
  mimeType?: string;
  data?: string;
  content?: string;
}

export type CapabilityKind = "skill" | "expert" | "connector";

export type CapabilityTemplateKind = "skill" | "expert";

export interface CapabilityTemplateContext {
  agentDir: string;
  skillsDir?: string;
  agentsDir?: string;
  expertsDir?: string;
  workspace?: string;
}

export interface CapabilityTemplate {
  id: string;
  kind: CapabilityTemplateKind;
  title: string;
  description: string;
  buildPrompt(ctx: CapabilityTemplateContext): string;
}
export type CapabilityReload = "none" | "reload" | "restart";

export interface SkillAsset {
  name: string;
  description: string;
  filePath: string;
  dir: string;
  source: string;
  sourceLabel: string;
  level: string;
  pluginName?: string;
  managed: boolean;
  enabled: boolean;
  manualOnly: boolean;
  installedAt?: number;
}

export interface ExpertAsset {
  name: string;
  displayName?: string;
  description: string;
  profession?: string;
  filePath: string;
  packageDir?: string;
  skills: string[];
  source: string;
  managed: boolean;
  enabled: boolean;
  quickPrompts: string[];
  defaultInitPrompt?: string;
  avatarDataUrl?: string;
  version?: string;
  installedAt?: number;
}

export interface ConnectorAsset {
  name: string;
  transport: "stdio" | "http" | "sse";
  command?: string;
  args?: string[];
  cwd?: string;
  url?: string;
  envKeys: string[];
  headerKeys: string[];
  enabled: boolean;
  managed: boolean;
  source: string;
  sourceLabel: string;
  description?: string;
  authNote?: string;
  installedAt?: number;
  toolCount?: number;
  disabledToolCount?: number;
  toolsUpdatedAt?: number;
  warnings: string[];
}

export interface CapabilityDirs {
  agentDir: string;
  skillsDir: string;
  agentsDir: string;
  expertsDir: string;
  mcpConfigPath: string;
  assetsDir: string;
}

export interface CapabilitySnapshot {
  skills: SkillAsset[];
  experts: ExpertAsset[];
  connectors: ConnectorAsset[];
  dirs: CapabilityDirs;
  warnings: string[];
  generatedAt: number;
}

export interface CapabilityDetail {
  kind: CapabilityKind;
  name: string;
  content?: string;
  config?: Record<string, unknown>;
  description?: string;
}

export interface CapabilityMutationResult {
  snapshot: CapabilitySnapshot;
  reload: CapabilityReload;
  warnings: string[];
}

export type CapabilityUsageMap = Record<string, number>;

export interface IdleCapability {
  kind: CapabilityKind;
  name: string;
  lastUsedAt: number;
  idleDays: number;
  neverUsed: boolean;
}

export interface ConnectorToolInfo {
  name: string;
  description: string;
}

export interface ConnectorToolsResult {
  tools: ConnectorToolInfo[];
  updatedAt?: number;
  disabledRaw: string[];
  toolNames?: Record<string, string>;
}

export interface McpToolPolicy {
  version: 1;
  disabled: string[];
}

export interface ConnectorTestResult {
  ok: boolean;
  tools: ConnectorToolInfo[];
  error?: string;
  authRequired: boolean;
  durationMs: number;
  testedAt: number;
}

export interface InstallCapabilityInput {
  kind: CapabilityKind;
  sourcePath: string;
  overwrite?: boolean;
}

export type PluginScope = "user" | "project";

export interface PluginInfo {
  id: string;
  name: string;
  version: string;
  source: "npm" | "marketplace";
  enabled: boolean;
  scope?: PluginScope;
  description?: string;
  shadowedBy?: "project";
}

export interface MarketplaceInfo {
  name: string;
  source: string;
}

export interface AvailablePluginInfo {
  id: string;
  name: string;
  version?: string;
  description?: string;
  marketplace?: string;
}

export interface PluginCenterSnapshot {
  installed: PluginInfo[];
  marketplaces: MarketplaceInfo[];
  available: AvailablePluginInfo[];
  discoverError?: string;
}

export type PluginCenterActionRequest =
  | { kind: "addMarketplace"; source: string }
  | { kind: "removeMarketplace"; name: string }
  | { kind: "updateMarketplaces"; name?: string }
  | { kind: "install"; pluginId: string; scope?: PluginScope; force?: boolean }
  | { kind: "uninstall"; pluginId: string; scope?: PluginScope }
  | { kind: "enable"; pluginId: string; scope?: PluginScope }
  | { kind: "disable"; pluginId: string; scope?: PluginScope }
  | { kind: "upgrade"; pluginId?: string; scope?: PluginScope };

export interface PluginActionResult {
  message: string;
  snapshot: PluginCenterSnapshot;
}

export interface AutoresearchSession {
  id: number;
  name: string;
  goal: string | null;
  primaryMetric: string;
  metricUnit: string;
  direction: "lower" | "higher";
  preferredCommand: string | null;
  branch: string | null;
  baselineCommit: string | null;
  currentSegment: number;
  maxIterations: number | null;
  scopePaths: string[];
  offLimits: string[];
  constraints: string[];
  secondaryMetrics: string[];
  notes: string;
  createdAt: number;
  closedAt: number | null;
}

export interface AutoresearchRun {
  id: number;
  sessionId: number;
  segment: number;
  command: string;
  startedAt: number;
  completedAt: number | null;
  durationMs: number | null;
  exitCode: number | null;
  timedOut: boolean;
  parsedPrimary: number | null;
  logPath: string;
  status: string | null;
  description: string | null;
  metric: number | null;
  commitHash: string | null;
  confidence: number | null;
  flagged: boolean;
  flaggedReason: string | null;
  loggedAt: number | null;
  abandonedAt: number | null;
}

export interface AutoresearchSnapshot {
  dbPath: string | null;
  controlMode: "on" | "off" | "clear" | null;
  session: AutoresearchSession | null;
  runs: AutoresearchRun[];
}

export interface CommitSuggestionResult {
  raw: string;
  stderr: string;
  exitCode: number | null;
}

export interface SaveCapabilityInput {
  kind: CapabilityKind;
  name?: string;
  content?: string;
  config?: Record<string, unknown>;
  description?: string;
  enabled?: boolean;
}

export interface ToggleCapabilityInput {
  kind: CapabilityKind;
  name: string;
  enabled?: boolean;
  manualOnly?: boolean;
}

export interface RemoveCapabilityInput {
  kind: CapabilityKind;
  name: string;
}

export interface ImageContentInput {
  type: "image";
  data: string;
  mimeType: string;
}

export interface KernelModel {
  id: string;
  name?: string;
  provider: string;
  api?: string;
  reasoning?: boolean;
  contextWindow?: number;
  maxTokens?: number;
  input?: string[];
  kind?: string;
  webSearch?: unknown;
}

export interface ContextUsage {
  tokens?: number;
  contextWindow?: number;
  percent?: number;
  [key: string]: unknown;
}

export interface ContextUsageByCategory {
  systemPrompt: number;
  tools: number;
  conversation: number;
  mcp: number;
  skills: number;
  version: 1;
}

export interface ContextUsageDetails {
  tokens: number;
  contextWindow: number;
  byCategory: ContextUsageByCategory;
}

export interface KernelToolDump {
  name?: string;
  description?: string;
  parameters?: unknown;
  examples?: unknown;
  [key: string]: unknown;
}

export interface BackgroundJob {
  id: string;
  label: string;
  intent?: string;
  startTime: number;
}

export interface TodoTask {
  content?: string;
  status?: string;
  activeForm?: string;
  [key: string]: unknown;
}

export interface TodoPhase {
  name: string;
  tasks: TodoTask[];
}

export interface AdvisorStatusEntry {
  name: string;
  status: string;
  model?: { provider: string; id: string };
}

export interface RoleAssignment {
  provider: string;
  id: string;
  name: string;
  auto: boolean;
}

export interface RoleMatrixData {
  models: KernelModel[];
  assignments: Record<string, RoleAssignment>;
  source: "kernel" | "catalog" | "none";
}

export type GoalStatus = "active" | "paused" | "budget-limited" | "complete" | "dropped";

export interface Goal {
  id: string;
  objective: string;
  status: GoalStatus;
  tokensUsed: number;
  timeUsedSeconds: number;
  createdAt: number;
  updatedAt: number;
  tokenBudget?: number;
}

export interface GoalModeState {
  enabled: boolean;
  mode: "active" | "exiting";
  goal: Goal;
  reason?: "completed";
}

export interface LoopIterationsLimit {
  kind: "iterations";
  initial: number;
  remaining: number;
}

export interface LoopDurationLimit {
  kind: "duration";
  durationMs: number;
  deadlineMs: number;
}

export type LoopLimit = LoopIterationsLimit | LoopDurationLimit;

export interface LoopCondition {
  command: string;
  until: boolean;
}

export interface LoopState {
  state: "waiting" | "running" | "paused";
  limit?: LoopLimit;
  condition?: LoopCondition;
}

export interface TtsrRule {
  name: string;
  path?: string;
  description?: string;
  content?: string;
}

export interface TtsrEvent {
  id: string;
  sessionId?: string;
  timestamp: number;
  rules: TtsrRule[];
}

export interface KernelState {
  model?: KernelModel;
  thinkingLevel?: string;
  configuredThinkingLevel?: string;
  thinkingLevels?: string[];
  isStreaming?: boolean;
  sessionFile?: string;
  sessionId?: string;
  sessionName?: string;
  contextUsage?: ContextUsage;
  systemPrompt?: string[];
  dumpTools?: KernelToolDump[];
  todoPhases?: TodoPhase[];
  queuedMessages?: { steering: string[]; followUp: string[] };
  queuedMessageCount?: number;
  planModeEnabled?: boolean;
  tokensPerSecond?: number | null;
  messageCount?: number;
  isSettled?: boolean;
  goal?: GoalModeState | null;
  loop?: LoopState | null;
  advisorEnabled?: boolean;
  advisors?: AdvisorStatusEntry[];
}

export interface SlashCommand {
  name: string;
  aliases?: string[];
  description?: string;
  input?: { hint?: string };
  source?: string;
  subcommands?: Array<{ name: string; description?: string; usage?: string }>;
}

export interface PickerRow {
  provider: string;
  id: string;
  name: string;
  role?: string;
  roles?: Array<{ role: string; label: string; auto?: boolean }>;
  thinking?: string[];
  thinkingLevel?: string;
  overContext?: boolean;
  current?: boolean;
}

export interface NewTaskTextFile {
  name: string;
  content: string;
}

export interface ModelPickerResult {
  rows: PickerRow[];
  recent: number;
  total: number;
}

export interface TextBlock {
  type: "text";
  text: string;
}

export interface ThinkingBlock {
  type: "thinking";
  thinking: string;
}

export interface ToolCallBlock {
  type: "toolCall";
  id: string;
  name: string;
  arguments?: Record<string, unknown>;
}

export interface ImageBlock {
  type: "image";
  data?: string;
  mimeType?: string;
}

export interface UnknownBlock {
  type: string;
  [key: string]: unknown;
}

export type ContentBlock = TextBlock | ThinkingBlock | ToolCallBlock | ImageBlock | UnknownBlock;

export interface RawMessage {
  role: string;
  content: ContentBlock[];
  timestamp?: number;
  provider?: string;
  model?: string;
  stopReason?: string;
  errorMessage?: string;
  toolCallId?: string;
  toolName?: string;
  isError?: boolean;
  details?: unknown;
  usage?: unknown;
  attribution?: string;
}

export interface UiMessage {
  key: string;
  role: string;
  content: ContentBlock[];
  timestamp?: number;
  provider?: string;
  model?: string;
  stopReason?: string;
  errorMessage?: string;
  toolCallId?: string;
  toolName?: string;
  isError?: boolean;
  details?: unknown;
  streaming?: boolean;
}

export interface ToolRunState {
  toolCallId: string;
  toolName: string;
  args: unknown;
  status: "running" | "done" | "error";
  partialResult?: unknown;
  result?: unknown;
  isError?: boolean;
  intent?: string;
}

export interface ToolResultSummary {
  text: string;
  isError: boolean;
  images: ImageBlock[];
  details?: unknown;
}

export interface ImagePreviewInput {
  src: string;
  name: string;
  path?: string;
}

export interface ExtensionUiRequest {
  id: string;
  method: string;
  raw: Record<string, unknown>;
  title?: string;
  message?: string;
  options?: string[];
  optionDetails?: Array<{ description?: string; label?: string }>;
  initialIndex?: number;
  selectionMarker?: string;
  checkedIndices?: number[];
  markableCount?: number;
  approval?: boolean;
  toolCallId?: string;
  parentToolCallId?: string;
  planFilePath?: string;
  timeout?: number;
  placeholder?: string;
  secret?: boolean;
  prefill?: string;
  notifyType?: string;
  html?: string;
}

export type ScreenshotCaptureResult =
  | {
      status: "captured";
      name: string;
      mimeType: "image/png";
      data: string;
      width: number;
      height: number;
    }
  | { status: "cancelled" }
  | { status: "failed"; reason: string; message: string };

export interface InputAttachment {
  kind: "image" | "text";
  name: string;
  mimeType?: string;
  data?: string;
  content?: string;
}

export interface DraftAttachment extends InputAttachment {
  key: string;
}

export interface Toast {
  id: number;
  kind: "info" | "success" | "warning" | "error";
  title?: string;
  message: string;
  action?: { label: string; onClick: () => void };
}

export type SessionActionBusy = "fork" | "export" | "share" | "rewind" | "resend" | "forkMessage";

export interface BranchMessage {
  entryId: string;
  text: string;
}

export interface NavigateTreeResult {
  cancelled: boolean;
  aborted: boolean;
  editorText?: string;
}

export interface SessionShareResult {
  url: string;
  text: string;
}

export interface SessionMeta {
  workspace: string;
  groupWorkspace?: string;
  file?: string;
  id?: string;
  title: string;
  worktree?: SessionWorktreeInfo;
}

export type AutomationSchedule =
  | { kind: "once"; at: number }
  | { kind: "interval"; everyMinutes: number; anchorAt: number }
  | { kind: "cron"; expression: string };

export type AutomationAction =
  | { kind: "prompt"; prompt: string; sessionMode: "new" | "reuse"; model?: string }
  | { kind: "shell"; command: string };

export interface AutomationPrecheck {
  command: string;
  timeoutSeconds: number;
}

export type AutomationStatus = "active" | "paused" | "done";
export type AutomationOutcome = "completed" | "failed" | "skipped" | "aborted";

export interface Automation {
  id: string;
  name: string;
  action: AutomationAction;
  workspace: string;
  schedule: AutomationSchedule;
  timezone: string;
  precheck?: AutomationPrecheck;
  missedGraceMinutes: number;
  expiresAt?: number;
  status: AutomationStatus;
  nextRunAt: number | null;
  lastRunAt?: number;
  lastOutcome?: AutomationOutcome;
  sessionId?: string;
  createdAt: number;
  updatedAt: number;
}

export type AutomationRunStatus =
  | "pending"
  | "running"
  | "waiting"
  | "completed"
  | "failed"
  | "skipped"
  | "aborted";

export interface AutomationRunUsage {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
}

export interface AutomationPrecheckResult {
  command: string;
  exitCode: number | null;
  durationMs: number;
  timedOut: boolean;
  output?: string;
  error?: string;
}

export interface AutomationRun {
  id: string;
  automationId: string;
  trigger: "scheduled" | "manual";
  scheduledFor: number;
  status: AutomationRunStatus;
  createdAt: number;
  startedAt?: number;
  finishedAt?: number;
  sessionId?: string;
  sessionFile?: string;
  error?: string;
  output?: string;
  usage?: AutomationRunUsage;
  precheck?: AutomationPrecheckResult;
}

export interface AutomationPendingUi {
  runId: string;
  automationId: string;
  workspace: string;
  requestId: string;
  frame: Record<string, unknown>;
}

export interface AutomationSnapshot {
  automations: Automation[];
  runs: AutomationRun[];
  pendingUi: AutomationPendingUi[];
  recoveryWarning?: string;
}

export interface AutomationDraft {
  id?: string;
  name: string;
  action: AutomationAction;
  workspace: string;
  schedule: AutomationSchedule;
  timezone?: string;
  precheck?: { command: string; timeoutSeconds?: number } | null;
  missedGraceMinutes?: number;
  expiresAt?: number | null;
  status?: "active" | "paused";
}
