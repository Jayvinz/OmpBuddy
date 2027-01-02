import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Brain,
  Cpu,
  ExternalLink,
  FileText,
  FolderOpen,
  Info,
  Keyboard,
  Layers,
  ListChecks,
  MessageSquare,
  Monitor,
  Palette,
  Server,
  Settings2,
  ShieldCheck,
  Sparkles,
  Smartphone,
  Terminal,
  Trash2,
  Wrench,
  X,
} from "lucide-react";
import { api, unwrap } from "../bridge";
import type {
  AppInfo,
  ApprovalMode,
  CustomProvider,
  EnvEntry,
  KernelState,
  OmpSettingChange,
  OmpSettingsSnapshot,
  RoleMatrixData,
  Settings,
  BackupSettings,
  BackupStats,
  ThemeId,
  Toast,
} from "../types";
import { Logo } from "./Logo";
import { AppearancePanel } from "./AppearancePanel";
import { DesktopSettingsPanel } from "./DesktopSettingsPanel";
import { ShortcutsPanel } from "./ShortcutsPanel";
import { PLATFORM } from "../lib/platform";
import { toStoredShortcuts } from "../lib/shortcuts";
import type { ThemeMode } from "../lib/themes";
import type { FontSizeLevel } from "../lib/appearanceScale";
import { OMP_TABS, OmpSettingsPanel, type OmpTab } from "./OmpSettingsPanel";
import { MemoryCenter } from "./MemoryCenter";
import { StorageCleanupCard } from "./StorageCleanupCard";
import { PersonalizationPanel } from "./PersonalizationPanel";
import { SecurityCenterPanel } from "./SecurityCenterPanel";
import { ModelsSettingsPanelV2 } from "./models-v2/ModelsSettingsPanelV2";
import { RemoteControlPanel } from "./RemoteControlPanel";
import { clearDanglingDefaultModel, envEntriesToRecord, envRecordToEntries } from "../lib/modelConfig";
import { samePath } from "../lib/workspaces";
import { isRestricted } from "../lib/workspaceTrust";
import { APP_LANGUAGES, LANGUAGE_NAMES, resolveLanguage, type AppLanguage } from "../lib/locale";
import { getLanguage, setLanguage, t } from "../lib/i18n";
import { isImeComposing } from "../lib/cliTerminal";
import { confirmDialog } from "../lib/confirm";
import {
  DEFAULT_BACKUP_EXCLUDES,
  DEFAULT_BACKUP_MAX_FILE_BYTES,
  DEFAULT_BACKUP_MAX_SESSION_BYTES,
  formatBackupBytes,
} from "../lib/fileVersions";

function settingsDifferOnlyByWorkspaceTrust(previous: Settings, next: Settings): boolean {
  const { workspaceTrust: _prevTrust, ...prevRest } = previous;
  const { workspaceTrust: _nextTrust, ...nextRest } = next;
  return JSON.stringify(prevRest) === JSON.stringify(nextRest);
}

function settingsDifferOnlyByAppearance(previous: Settings, next: Settings): boolean {
  const {
    theme: _prevTheme,
    fontSize: _prevFontSize,
    compactMode: _prevCompact,
    closeBehavior: _prevCloseBehavior,
    autoLaunch: _prevAutoLaunch,
    preventSleepWhileRunning: _prevPreventSleep,
    notifications: _prevNotifications,
    loadingTips: _prevLoadingTips,
    ...prevRest
  } = previous;
  const {
    theme: _nextTheme,
    fontSize: _nextFontSize,
    compactMode: _nextCompact,
    closeBehavior: _nextCloseBehavior,
    autoLaunch: _nextAutoLaunch,
    preventSleepWhileRunning: _nextPreventSleep,
    notifications: _nextNotifications,
    loadingTips: _nextLoadingTips,
    ...nextRest
  } = next;
  return JSON.stringify(prevRest) === JSON.stringify(nextRest);
}

const BASE_SECTIONS = [
  "appearance",
  "general",
  "desktop",
  "shortcuts",
  "remote",
  "models",
  "personalization",
  "permissions",
  "data",
  "about",
] as const;

export type SettingsSection = (typeof BASE_SECTIONS)[number] | `omp:${OmpTab}`;

export function isSettingsSection(value: string): value is SettingsSection {
  if ((BASE_SECTIONS as readonly string[]).includes(value)) return true;
  return value.startsWith("omp:") && (OMP_TABS as readonly string[]).includes(value.slice(4));
}

interface SettingsModalProps {
  open: boolean;
  section: SettingsSection;
  workspace: string;
  settings: Settings | null;
  theme: ThemeId;
  effectiveMode: ThemeMode;
  fontSize: FontSizeLevel;
  compactMode: boolean;
  appInfo: AppInfo | null;
  defaultModel: string | null;
  onSelectSection: (section: SettingsSection) => void;
  onClose: () => void;
  onSave: (next: Settings) => Promise<void>;
  onSelectTheme: (theme: ThemeId) => Promise<void>;
  onSelectFontSize: (level: FontSizeLevel) => Promise<void>;
  onToggleCompact: (enabled: boolean) => Promise<void>;
  onSaveDefaultModel: (selector: string | null) => Promise<void>;
  onSaveOmp: (changes: OmpSettingChange[]) => Promise<OmpSettingsSnapshot>;
  onRunMemoryCommand: (command: string) => Promise<string>;
  kernelReady: boolean;
  kernelState: KernelState | null;
  loadRoleData: (workspace: string) => Promise<RoleMatrixData>;
  onToast: (kind: Toast["kind"], message: string, title?: string, action?: Toast["action"]) => void;
  onOpenPath: (target: string) => void;
  onOpenSetupWizard?: () => void;
  onClearWorkspaceRestriction?: (workspace: string) => Promise<void>;
}

const APPROVAL_COPY: Record<ApprovalMode, { label: string; description: string }> = {
  yolo: {
    label: t("允许完全访问"),
    description: t("所有工具自动运行，无需逐次确认。适合可信任务与无人值守场景。"),
  },
  write: {
    label: t("默认权限"),
    description: t("读取与文件写入自动允许；命令执行、浏览器与子代理等操作会先询问。"),
  },
  "always-ask": {
    label: t("写入与执行前询问"),
    description: t("文件写入与命令执行前都会询问；读取保持自动允许。"),
  },
  "always-ask-cached": {
    label: t("记住授权的确认"),
    description: t("文件写入与命令执行会先询问，并记住已批准的目录、文件与会话授权；读取自动允许。"),
  },
};

const SECTION_LIST: Array<{ id: SettingsSection; label: string; icon: ReactNode }> = [
  { id: "appearance", label: t("外观"), icon: <Palette size={15} /> },
  { id: "general", label: t("通用"), icon: <Settings2 size={15} /> },
  { id: "desktop", label: t("桌面与通知"), icon: <Monitor size={15} /> },
  { id: "shortcuts", label: t("快捷键"), icon: <Keyboard size={15} /> },
  { id: "remote", label: t("远程控制"), icon: <Smartphone size={15} /> },
  { id: "models", label: t("模型与密钥"), icon: <Cpu size={15} /> },
  { id: "personalization", label: t("个性化"), icon: <Sparkles size={15} /> },
  { id: "permissions", label: t("工具与权限"), icon: <ShieldCheck size={15} /> },
  { id: "data", label: t("数据与目录"), icon: <FolderOpen size={15} /> },
  { id: "about", label: t("关于"), icon: <Info size={15} /> },
];

const OMP_SECTION_LIST: Array<{ id: SettingsSection; label: string; icon: ReactNode }> = [
  { id: "omp:appearance", label: t("omp 外观"), icon: <Palette size={15} /> },
  { id: "omp:model", label: t("模型"), icon: <Cpu size={15} /> },
  { id: "omp:interaction", label: t("交互"), icon: <MessageSquare size={15} /> },
  { id: "omp:context", label: t("上下文"), icon: <Layers size={15} /> },
  { id: "omp:memory", label: t("记忆"), icon: <Brain size={15} /> },
  { id: "omp:files", label: t("文件"), icon: <FileText size={15} /> },
  { id: "omp:shell", label: t("终端"), icon: <Terminal size={15} /> },
  { id: "omp:tools", label: t("工具"), icon: <Wrench size={15} /> },
  { id: "omp:tasks", label: t("任务"), icon: <ListChecks size={15} /> },
  { id: "omp:providers", label: t("服务商"), icon: <Server size={15} /> },
];


export function SettingsModal({
  open,
  section,
  workspace,
  settings,
  theme,
  effectiveMode,
  fontSize,
  compactMode,
  appInfo,
  defaultModel,
  onSelectSection,
  onClose,
  onSave,
  onSelectTheme,
  onSelectFontSize,
  onToggleCompact,
  onSaveDefaultModel,
  onSaveOmp,
  onRunMemoryCommand,
  kernelReady,
  kernelState,
  loadRoleData,
  onToast,
  onOpenPath,
  onOpenSetupWizard,
  onClearWorkspaceRestriction,
}: SettingsModalProps) {
  const [draft, setDraft] = useState<Settings | null>(null);
  const [clearingTrust, setClearingTrust] = useState<string | null>(null);
  const [backupStats, setBackupStats] = useState<BackupStats | null>(null);
  const [backupStatsLoading, setBackupStatsLoading] = useState(false);
  const [backupStatsTick, setBackupStatsTick] = useState(0);
  const [clearingBackups, setClearingBackups] = useState(false);
  const [envEntries, setEnvEntries] = useState<EnvEntry[]>([]);
  const [providerDrafts, setProviderDrafts] = useState<CustomProvider[]>([]);
  const [defaultModelDraft, setDefaultModelDraft] = useState("");
  const [modelErrors, setModelErrors] = useState<string[]>([]);
  const [modelCatalogTick, setModelCatalogTick] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const savedTimerRef = useRef<number | null>(null);
  const [busyConfirm, setBusyConfirm] = useState(false);
  const [busyCount, setBusyCount] = useState(0);
  const [ompSnapshot, setOmpSnapshot] = useState<OmpSettingsSnapshot | null>(null);
  const [ompLoading, setOmpLoading] = useState(false);
  const [ompError, setOmpError] = useState("");
  const [ompChanges, setOmpChanges] = useState<Record<string, OmpSettingChange>>({});
  const [disabledProvidersDraft, setDisabledProvidersDraft] = useState<string[] | null>(null);
  const [ompReload, setOmpReload] = useState(0);
  const [shortcutsStatusTick, setShortcutsStatusTick] = useState(0);
  const pickedAddedRef = useRef<string | null>(null);
  const lastSettingsRef = useRef<Settings | null>(null);
  const lastDefaultModelRef = useRef<string | null | undefined>(undefined);
  const requestCloseRef = useRef<() => Promise<boolean>>(async () => true);
  const isOmpSection = section.startsWith("omp:");

  useEffect(() => {
    if (!open || !settings) {
      lastSettingsRef.current = null;
      lastDefaultModelRef.current = undefined;
      pickedAddedRef.current = null;
      setSaved(false);
      return;
    }
    const previous = lastSettingsRef.current;
    lastSettingsRef.current = settings;
    const previousDefaultModel = lastDefaultModelRef.current;
    lastDefaultModelRef.current = defaultModel;
    if (
      previous &&
      (settingsDifferOnlyByAppearance(previous, settings) || settingsDifferOnlyByWorkspaceTrust(previous, settings))
    ) {
      setDraft((prev) =>
        prev
          ? {
              ...prev,
              theme: settings.theme,
              workspaceTrust: settings.workspaceTrust,
              fontSize: settings.fontSize,
              compactMode: settings.compactMode,
              closeBehavior: settings.closeBehavior,
              autoLaunch: settings.autoLaunch,
              preventSleepWhileRunning: settings.preventSleepWhileRunning,
              notifications: settings.notifications,
              loadingTips: settings.loadingTips,
            }
          : prev,
      );
      if (previousDefaultModel !== defaultModel) setDefaultModelDraft(defaultModel ?? "");
      return;
    }
    pickedAddedRef.current = null;
    setDraft({ ...settings, providers: [...settings.providers], env: { ...settings.env } });
    setEnvEntries(envRecordToEntries(settings.env));
    setProviderDrafts(JSON.parse(JSON.stringify(settings.providers)) as CustomProvider[]);
    setDefaultModelDraft(defaultModel ?? "");
    setModelErrors([]);
    setDisabledProvidersDraft(null);
  }, [open, settings, defaultModel]);

  useEffect(() => {
    if (!open || section !== "data") return;
    let canceled = false;
    setBackupStatsLoading(true);
    unwrap(api.backupStats())
      .then((stats) => {
        if (!canceled) setBackupStats(stats);
      })
      .catch(() => {
        if (!canceled) setBackupStats(null);
      })
      .finally(() => {
        if (!canceled) setBackupStatsLoading(false);
      });
    return () => {
      canceled = true;
    };
  }, [open, section, backupStatsTick]);

  useEffect(() => {
    if (!open) {
      setOmpChanges({});
      setOmpError("");
      return;
    }
    if (!isOmpSection && section !== "models" && section !== "personalization" && section !== "permissions") return;
    let canceled = false;
    setOmpLoading(true);
    setOmpError("");
    unwrap(api.listOmpSettings(workspace))
      .then((snapshot) => {
        if (!canceled) setOmpSnapshot(snapshot);
      })
      .catch((err) => {
        if (!canceled) setOmpError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!canceled) setOmpLoading(false);
      });
    return () => {
      canceled = true;
    };
  }, [open, isOmpSection, section, workspace, ompReload]);

  const workspaces = useMemo(() => draft?.workspaces ?? [], [draft]);
  const restrictedWorkspaces = useMemo(() => {
    const list: string[] = [];
    const candidates = [
      ...(settings?.workspaces ?? []),
      ...(settings?.defaultWorkspace ? [settings.defaultWorkspace] : []),
    ];
    for (const ws of candidates) {
      if (isRestricted(settings, ws) && !list.some((existing) => samePath(existing, ws))) list.push(ws);
    }
    return list;
  }, [settings]);
  const dirty = useMemo(() => {
    if (!open || !settings || !draft) return false;
    const next = { ...draft, env: envEntriesToRecord(envEntries), providers: providerDrafts };
    if (JSON.stringify(next) !== JSON.stringify(settings)) return true;
    if ((defaultModelDraft.trim() || null) !== (defaultModel ?? null)) return true;
    if (Object.keys(ompChanges).length > 0) return true;
    return disabledProvidersDraft !== null;
  }, [open, settings, draft, envEntries, providerDrafts, defaultModelDraft, defaultModel, ompChanges, disabledProvidersDraft]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || isImeComposing(e)) return;
      // Sub-dialogs (confirm host, model drawers/modals, extension dialogs) own Escape while they are open.
      if (document.querySelector(".confirm-dialog-overlay, .mdl-overlay, .dialog-overlay")) return;
      void requestCloseRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(() => () => {
    if (savedTimerRef.current !== null) window.clearTimeout(savedTimerRef.current);
  }, []);

  if (!open || !draft) return null;
  const requestClose = async (): Promise<boolean> => {
    if (dirty) {
      const confirmed = await confirmDialog({
        title: t("放弃修改？"),
        message: t("有未保存的设置，确定放弃修改吗？"),
        confirmLabel: t("放弃修改"),
        cancelLabel: t("继续编辑"),
        danger: true,
      });
      if (!confirmed) return false;
    }
    onClose();
    return true;
  };
  requestCloseRef.current = requestClose;

  const ompPendingCount = Object.keys(ompChanges).length + (disabledProvidersDraft !== null ? 1 : 0);
  const patchDraft = (patch: Partial<Settings>) => setDraft((prev) => (prev ? { ...prev, ...patch } : prev));
  const backupDraft: BackupSettings = draft.backup ?? {};
  const backupMaxFileBytes = backupDraft.maxFileBytes ?? DEFAULT_BACKUP_MAX_FILE_BYTES;
  const backupMaxSessionBytes = backupDraft.maxSessionBytes ?? DEFAULT_BACKUP_MAX_SESSION_BYTES;
  const backupExcludes = backupDraft.excludes ?? DEFAULT_BACKUP_EXCLUDES;
  const patchBackup = (patch: Partial<BackupSettings>) =>
    patchDraft({ backup: { ...backupDraft, ...patch } });
  const backupDir = appInfo?.backupDir || (appInfo ? `${appInfo.ompRoot}${appInfo.ompRoot.includes("\\") ? "\\" : "/"}backups` : "");
  const backupTotalFiles = backupStats ? backupStats.sessions.reduce((sum, item) => sum + item.files, 0) : 0;
  const clearAllBackups = async () => {
    if (clearingBackups) return;
    const confirmed = await confirmDialog({
      title: t("清空全部文件备份？所有会话的文件备份将被删除，且无法恢复。"),
      danger: true,
    });
    if (!confirmed) return;
    setClearingBackups(true);
    try {
      await unwrap(api.clearBackups());
      setBackupStatsTick((tick) => tick + 1);
      onToast("success", t("已清空全部文件备份"));
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : String(err), t("清空备份失败"));
    } finally {
      setClearingBackups(false);
    }
  };
  const applyImportedSettings = async (patch: Partial<Settings>): Promise<boolean> => {
    if (saving) return false;
    if (section === "models") {
      try {
        const runtime = await unwrap(api.runtimeBusy());
        if (runtime.busy) {
          onToast("warning", t("当前有 {count} 个会话正在生成，请等待结束后再导入配置", { count: runtime.count }));
          return false;
        }
      } catch {
        /* If busy state cannot be read, fall through to validation and save. */
      }
    }
    const base = draft ?? settings;
    if (!base) return false;
    const next = { ...base, ...patch };
    setSaving(true);
    try {
      const validation = await unwrap(api.validateSettings(next));
      if (validation.errors.length > 0) throw new Error(validation.errors.join("\n"));
      if (validation.warnings.length > 0) onToast("warning", validation.warnings.join("\n"));
      await onSave(next);
      setDraft(next);
      setEnvEntries(envRecordToEntries(next.env));
      setProviderDrafts(JSON.parse(JSON.stringify(next.providers)) as CustomProvider[]);
      setModelCatalogTick((tick) => tick + 1);
      return true;
    } finally {
      setSaving(false);
    }
  };
  const clearWorkspaceRestriction = async (workspace: string) => {
    if (!onClearWorkspaceRestriction || clearingTrust) return;
    setClearingTrust(workspace);
    try {
      await onClearWorkspaceRestriction(workspace);
    } catch {
      /* App surfaces the failure through a toast */
    } finally {
      setClearingTrust(null);
    }
  };
  const pickDefaultWorkspace = async () => {
    try {
      const res = await unwrap(api.pickWorkspace());
      if (res.canceled || !res.folder) return;
      const folder = res.folder;
      const added = pickedAddedRef.current;
      const base =
        added && !samePath(added, folder)
          ? draft.workspaces.filter((ws) => !samePath(ws, added))
          : draft.workspaces;
      const existing = base.find((ws) => samePath(ws, folder));
      pickedAddedRef.current = existing ? null : folder;
      patchDraft({
        workspaces: existing ? base : [...base, folder],
        defaultWorkspace: existing ?? folder,
      });
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : String(err));
    }
  };
  const setOmpChange = (key: string, change: OmpSettingChange | null) =>
    setOmpChanges((prev) => {
      const next = { ...prev };
      if (change) next[key] = change;
      else delete next[key];
      return next;
    });

  const performSave = async () => {
    if (modelErrors.length > 0) {
      onToast("error", t("请先修正模型配置错误：{value}", { value: modelErrors[0] }));
      return;
    }
    setSaving(true);
    try {
      const next: Settings = {
        ...draft,
        shortcuts: toStoredShortcuts(draft.shortcuts, PLATFORM),
        env: envEntriesToRecord(envEntries),
        providers: providerDrafts,
      };
      const beforeDefault = defaultModel ?? null;
      let nextDefault = defaultModelDraft.trim() || null;
      let clearedInvalidDefault = false;
      if (beforeDefault && nextDefault === beforeDefault) {
        const reconciled = clearDanglingDefaultModel(beforeDefault, settings?.providers ?? [], providerDrafts);
        nextDefault = reconciled.defaultModel;
        clearedInvalidDefault = reconciled.cleared;
      }
      const defaultChanged = nextDefault !== beforeDefault || clearedInvalidDefault;
      const pendingChanges = Object.values(ompChanges).map((change) => {
        if (
          !defaultChanged ||
          change.key !== "modelRoles" ||
          !change.value ||
          typeof change.value !== "object" ||
          Array.isArray(change.value)
        ) {
          return change;
        }
        // The hero/default control saves through onSaveDefaultModel; keep the whole-record write in sync with it.
        const roles = { ...(change.value as Record<string, string>) };
        if (nextDefault) roles.default = nextDefault;
        else delete roles.default;
        return { ...change, value: roles };
      });
      if (disabledProvidersDraft !== null) {
        const filtered = pendingChanges.filter((change) => change.key !== "disabledProviders");
        filtered.push({ key: "disabledProviders", value: disabledProvidersDraft });
        pendingChanges.splice(0, pendingChanges.length, ...filtered);
      }
      if (pendingChanges.length > 0) {
        await unwrap(api.validateOmpSettings(workspace || draft.defaultWorkspace || "", pendingChanges));
      }
      const validation = await unwrap(api.validateSettings(next));
      if (validation.warnings.length > 0) {
        onToast("warning", validation.warnings.join("\n"));
      }
      await onSave(next);
      if (clearedInvalidDefault || nextDefault !== beforeDefault) {
        await onSaveDefaultModel(nextDefault);
      }
      if (clearedInvalidDefault) {
        onToast("warning", t("默认模型 {beforeDefault} 已随服务商/模型调整失效，已自动清空", { beforeDefault: beforeDefault ?? "" }));
      }
      if (pendingChanges.length > 0) {
        const snapshot = await onSaveOmp(pendingChanges);
        setOmpSnapshot(snapshot);
        setOmpChanges({});
        setDisabledProvidersDraft(null);
      } else if (defaultChanged) {
        try {
          setOmpSnapshot(await unwrap(api.listOmpSettings(workspace)));
        } catch {
          setOmpReload((n) => n + 1);
        }
      }
      setModelCatalogTick((tick) => tick + 1);
      const targetLanguage = resolveLanguage(next.language, navigator.language);
      if (targetLanguage !== getLanguage()) {
        setLanguage(targetLanguage);
        window.location.reload();
        return;
      }
      setShortcutsStatusTick((tick) => tick + 1);
      setSaved(true);
      if (savedTimerRef.current !== null) window.clearTimeout(savedTimerRef.current);
      savedTimerRef.current = window.setTimeout(() => {
        savedTimerRef.current = null;
        setSaved(false);
      }, 2500);
      onToast("success", t("设置已保存"));
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const save = async () => {
    if (section === "models") {
      try {
        const runtime = await unwrap(api.runtimeBusy());
        if (runtime.busy) {
          setBusyCount(runtime.count);
          setBusyConfirm(true);
          return;
        }
      } catch {
        /* If busy state cannot be read, proceed with the existing kernel restart flow. */
      }
    }
    await performSave();
  };

  return (
    <div className="modal-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) void requestClose(); }}>
      <div className={`settings-modal ${section === "models" ? "settings-modal--models" : ""}`}>
        <aside className="settings-nav">
          <div className="settings-nav-title">
            <Logo size={22} /> {t("设置")}</div>
          <div className="settings-nav-scroll">
            {SECTION_LIST.map((item) => (
              <button
                type="button"
                key={item.id}
                className={`settings-nav-item ${section === item.id ? "is-active" : ""}`}
                onClick={() => onSelectSection(item.id)}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            ))}
            <div className="settings-nav-divider">{t("omp 设置")}</div>
            {OMP_SECTION_LIST.map((item) => (
              <button
                type="button"
                key={item.id}
                className={`settings-nav-item ${section === item.id ? "is-active" : ""}`}
                onClick={() => onSelectSection(item.id)}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            ))}
          </div>
        </aside>

        <div className="settings-content">
          <div className="settings-head">
            <div className="settings-title">{t("设置")}</div>
            <button type="button" className="icon-plain" onClick={() => void requestClose()}>
              <X size={18} />
            </button>
          </div>

          <div className="settings-body">
            {section === "appearance" ? (
              <AppearancePanel
                theme={theme}
                effectiveMode={effectiveMode}
                fontSize={fontSize}
                compactMode={compactMode}
                onSelectTheme={onSelectTheme}
                onSelectFontSize={onSelectFontSize}
                onToggleCompact={onToggleCompact}
              />
            ) : section === "desktop" ? (
              <DesktopSettingsPanel settings={settings ?? draft} onSave={onSave} onToast={onToast} />
            ) : section === "shortcuts" ? (
              <ShortcutsPanel
                shortcuts={draft.shortcuts}
                platform={PLATFORM}
                onChangeShortcuts={(next) => patchDraft({ shortcuts: next })}
                statusTick={shortcutsStatusTick}
                onToast={onToast}
              />
            ) : section === "personalization" ? (
              <PersonalizationPanel
                ompSnapshot={ompSnapshot}
                ompLoading={ompLoading}
                ompError={ompError}
                onRetryOmp={() => setOmpReload((n) => n + 1)}
                onSaveOmp={async (changes) => {
                  const snapshot = await onSaveOmp(changes);
                  setOmpSnapshot(snapshot);
                  return snapshot;
                }}
                settings={settings}
                onSave={onSave}
                workspace={workspace}
                onToast={onToast}
              />
            ) : isOmpSection ? (
              section === "omp:memory" ? (
                <MemoryCenter
                  snapshot={ompSnapshot}
                  loading={ompLoading}
                  error={ompError}
                  changes={ompChanges}
                  onDraft={setOmpChange}
                  onRetry={() => setOmpReload((n) => n + 1)}
                  kernelReady={kernelReady}
                  onRunMemoryCommand={onRunMemoryCommand}
                  onToast={onToast}
                />
              ) : (
                <OmpSettingsPanel
                  tab={section.slice(4)}
                  snapshot={ompSnapshot}
                  loading={ompLoading}
                  error={ompError}
                  changes={ompChanges}
                  onDraft={setOmpChange}
                  onRetry={() => setOmpReload((n) => n + 1)}
                />
              )
            ) : (
              <>
            {section === "remote" && <RemoteControlPanel onToast={onToast} />}
            {section === "general" && (
              <>
                <div className="settings-group">
                  <div className="settings-row">
                    <div className="settings-row-label">
                      <div className="settings-label">{t("界面语言")}</div>
                      <div className="settings-desc">{t("保存后生效")}</div>
                    </div>
                    <select
                      className="settings-select"
                      value={draft.language ?? resolveLanguage(undefined, navigator.language)}
                      onChange={(e) => patchDraft({ language: e.target.value as AppLanguage })}
                    >
                      {APP_LANGUAGES.map((lang) => (
                        <option key={lang} value={lang}>
                          {LANGUAGE_NAMES[lang]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="settings-row">
                    <div className="settings-row-label">
                      <div className="settings-label">{t("默认工作区")}</div>
                      <div className="settings-desc">{t("新建任务与会话分组默认使用的工作区目录。")}</div>
                    </div>
                    <div className="settings-row-actions">
                      <select
                        className="settings-select"
                        value={draft.defaultWorkspace ?? ""}
                        onChange={(e) => {
                          const value = e.target.value;
                          const added = pickedAddedRef.current;
                          if (added && !samePath(value, added)) {
                            pickedAddedRef.current = null;
                            patchDraft({
                              defaultWorkspace: value,
                              workspaces: draft.workspaces.filter((ws) => !samePath(ws, added)),
                            });
                          } else {
                            patchDraft({ defaultWorkspace: value });
                          }
                        }}
                      >
                        {workspaces.map((ws) => (
                          <option key={ws} value={ws}>
                            {ws}
                          </option>
                        ))}
                      </select>
                      <button type="button" className="ghost-btn" onClick={() => void pickDefaultWorkspace()}>
                        <FolderOpen size={14} /> {t("选择文件夹…")}</button>
                    </div>
                  </div>
                  <div className="settings-row">
                    <div className="settings-row-label">
                      <div className="settings-label">{t("默认思考强度")}</div>
                      <div className="settings-desc">{t("新会话启动时传给 omp 的思考等级。")}</div>
                    </div>
                    <select
                      className="settings-select"
                      value={draft.thinkingLevel ?? "auto"}
                      onChange={(e) => patchDraft({ thinkingLevel: e.target.value })}
                    >
                      {["auto", "off", "minimal", "low", "medium", "high", "xhigh", "max", "persistent"].map((level) => (
                        <option key={level} value={level}>
                          {level}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="settings-row">
                    <div className="settings-row-label">
                      <div className="settings-label">{t("欢迎语")}</div>
                      <div className="settings-desc">{t("当对话加载较慢时，用一句问候陪你等待。")}</div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={draft.loadingTips !== false}
                      aria-label={t("欢迎语")}
                      className={`nt-switch ${draft.loadingTips !== false ? "is-on" : ""}`}
                      onClick={() => patchDraft({ loadingTips: draft.loadingTips === false })}
                    >
                      <span className="nt-switch-knob" />
                    </button>
                  </div>
                </div>
                <div className="settings-group">
                  <div className="settings-group-title">{t("运行中发送方式")}</div>
                  <div role="radiogroup" aria-label={t("运行中发送方式")}>
                    {(["follow_up", "steer"] as const).map((mode) => {
                      const selected = (draft.runningSendMode ?? "follow_up") === mode;
                      return (
                        <button
                          type="button"
                          key={mode}
                          role="radio"
                          aria-checked={selected}
                          data-running-send-mode={mode}
                          className={`permission-card ${selected ? "is-selected" : ""}`}
                          onClick={() => patchDraft({ runningSendMode: mode })}
                        >
                          <span className={`radio-dot ${selected ? "is-on" : ""}`} />
                          <span className="permission-card-body">
                            <span className="permission-card-title">{mode === "follow_up" ? t("排队发送") : t("立即插话")}</span>
                            <span className="permission-card-desc">
                              {mode === "follow_up"
                                ? t("排队发送：等当前回合结束后再发送")
                                : t("立即插话：注入当前运行的任务（可能打断正在执行的步骤）")}
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            )}

            {section === "models" && !appInfo && <p className="settings-desc">{t("正在加载应用信息…")}</p>}
            {section === "models" && appInfo && (
              <ModelsSettingsPanelV2
                workspace={workspace}
                providers={providerDrafts}
                onChangeProviders={setProviderDrafts}
                envEntries={envEntries}
                onChangeEnvEntries={setEnvEntries}
                appInfo={appInfo}
                defaultModel={defaultModelDraft}
                refreshTick={modelCatalogTick}
                onDefaultModelChange={setDefaultModelDraft}
                onDisabledProvidersChange={setDisabledProvidersDraft}
                onSelectSection={(s) => onSelectSection(s as SettingsSection)}
                topLevel={{
                  providerIcons: draft?.providerIcons,
                  fallbackImageCountBudget: draft?.fallbackImageCountBudget,
                }}
                onChangeTopLevel={(patch) => patchDraft(patch)}
                onApplySettings={applyImportedSettings}
                onToast={onToast}
                onErrorsChange={setModelErrors}
                ompSnapshot={ompSnapshot}
                ompLoading={ompLoading}
                ompError={ompError}
                ompChanges={ompChanges}
                onOmpDraftChange={setOmpChange}
                kernelState={kernelState}
                loadRoleData={loadRoleData}
              />
            )}

            {section === "permissions" && (
              <>
                <div className="settings-group">
                  <div className="settings-group-title">{t("工具审批模式")}</div>
                  {(Object.keys(APPROVAL_COPY) as ApprovalMode[]).map((mode) => (
                    <button
                      type="button"
                      key={mode}
                      className={`permission-card ${draft.approvalMode === mode ? "is-selected" : ""}`}
                      onClick={() => patchDraft({ approvalMode: mode })}
                    >
                      <span className={`radio-dot ${draft.approvalMode === mode ? "is-on" : ""}`} />
                      <span className="permission-card-body">
                        <span className="permission-card-title">{APPROVAL_COPY[mode].label}</span>
                        <span className="permission-card-desc">{APPROVAL_COPY[mode].description}</span>
                      </span>
                    </button>
                  ))}
                  <div className="settings-desc">{t("对应 omp 的")}{" "}<code>--approval-mode</code>{t("，修改后内核会自动重启。")}</div>
                </div>
                <SecurityCenterPanel
                  ompSnapshot={ompSnapshot}
                  ompLoading={ompLoading}
                  ompError={ompError}
                  onSaveOmp={async (changes) => {
                    const snapshot = await onSaveOmp(changes);
                    setOmpSnapshot(snapshot);
                    return snapshot;
                  }}
                  onToast={onToast}
                  onRefreshSnapshot={() => setOmpReload((n) => n + 1)}
                />
              </>
            )}

            {section === "data" && (
              <>
              <div className="settings-group">
                <div className="settings-group-title">{t("工作区信任")}</div>
                <div className="settings-desc">{t("受限模式的工作区会忽略项目级配置与扩展，并禁用 Bash。")}</div>
                {restrictedWorkspaces.length === 0 ? (
                  <div className="settings-desc">{t("暂无受限工作区")}</div>
                ) : (
                  restrictedWorkspaces.map((ws) => (
                    <div className="path-row" key={ws}>
                      <div>
                        <div className="settings-desc mono break">{ws}</div>
                      </div>
                      {onClearWorkspaceRestriction && (
                        <button
                          type="button"
                          className="ghost-btn"
                          disabled={clearingTrust === ws}
                          onClick={() => void clearWorkspaceRestriction(ws)}
                        >
                          <ShieldCheck size={14} /> {clearingTrust === ws ? t("处理中…") : t("解除限制")}
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
               <div className="settings-group">
                 <div className="settings-group-title">{t("文件备份")}</div>
                 <div className="settings-desc">{t("代理通过 write/edit 修改文件前会自动备份到用户数据目录，不写入工作区。")}</div>
                 <div className="settings-row">
                   <div className="settings-row-label">
                     <div className="settings-label">{t("单文件上限（MB）")}</div>
                     <div className="settings-desc">{t("超过该大小的文件不备份，范围 0.5–20。")}</div>
                   </div>
                   <input
                     type="number"
                     className="settings-input"
                     min={0.5}
                     max={20}
                     step={0.5}
                     value={Math.round((backupMaxFileBytes / 1024 / 1024) * 100) / 100}
                     onChange={(e) => {
                       const mb = Number(e.target.value);
                       patchBackup({ maxFileBytes: Number.isFinite(mb) && mb > 0 ? Math.round(mb * 1024 * 1024) : 0 });
                     }}
                   />
                 </div>
                 <div className="settings-row">
                   <div className="settings-row-label">
                     <div className="settings-label">{t("单会话上限（MB）")}</div>
                     <div className="settings-desc">{t("超过后自动清理最旧的备份，范围 10–500。")}</div>
                   </div>
                   <input
                     type="number"
                     className="settings-input"
                     min={10}
                     max={500}
                     step={10}
                     value={Math.round((backupMaxSessionBytes / 1024 / 1024) * 100) / 100}
                     onChange={(e) => {
                       const mb = Number(e.target.value);
                       patchBackup({ maxSessionBytes: Number.isFinite(mb) && mb > 0 ? Math.round(mb * 1024 * 1024) : 0 });
                     }}
                   />
                 </div>
                 <div className="settings-row settings-row-column">
                   <div className="settings-row-label">
                     <div className="settings-label">{t("排除规则")}</div>
                     <div className="settings-desc">{t("每行一条 Glob 规则，匹配的文件修改前不备份。")}</div>
                   </div>
                   <textarea
                     className="settings-textarea"
                     rows={5}
                     value={backupExcludes.join("\n")}
                     onChange={(e) =>
                       patchBackup({
                         excludes: e.target.value
                           .split(/\r?\n/)
                           .map((line) => line.trim())
                           .filter(Boolean),
                       })
                     }
                   />
                 </div>
                 <div className="path-row">
                   <div>
                     <div className="settings-label">{t("当前占用")}</div>
                     <div className="settings-desc">
                       {backupStatsLoading
                         ? t("正在统计…")
                         : backupStats
                           ? t("{sessions} 个会话 · {files} 个文件 · {bytes}", {
                               sessions: backupStats.sessions.length,
                               files: backupTotalFiles,
                               bytes: formatBackupBytes(backupStats.totalBytes),
                             })
                           : t("暂无备份")}
                     </div>
                   </div>
                   <button
                     type="button"
                     className="ghost-btn"
                     disabled={!backupDir}
                     onClick={() => backupDir && onOpenPath(backupDir)}
                   >
                     <FolderOpen size={14} /> {t("打开备份目录")}
                   </button>
                 </div>
                 <div className="path-row">
                   <div>
                     <div className="settings-desc">{t("清空会删除全部会话的备份文件与记录，且无法恢复。")}</div>
                   </div>
                   <button
                     type="button"
                     className="ghost-btn"
                     disabled={clearingBackups || (backupStats?.sessions.length ?? 0) === 0}
                     onClick={() => void clearAllBackups()}
                   >
                     <Trash2 size={14} /> {clearingBackups ? t("清空中…") : t("清空全部备份")}
                   </button>
                 </div>
               </div>
               <StorageCleanupCard
                 userDataDir={appInfo?.userDataDir ?? ""}
                 onToast={onToast}
                 onOpenPath={onOpenPath}
                 onCleared={() => setBackupStatsTick((tick) => tick + 1)}
               />
               <div className="settings-group">
                 <div className="settings-group-title">{t("OmpBuddy 数据目录")}</div>
                {onOpenSetupWizard && (
                  <div className="path-row">
                    <div>
                      <div className="settings-label">{t("设置向导")}</div>
                      <div className="settings-desc">{t("完成后可随时从设置中重开")}</div>
                    </div>
                    <button type="button" className="ghost-btn" onClick={() => { void requestClose().then((closed) => { if (closed) onOpenSetupWizard(); }); }}>
                      <Wrench size={14} /> {t("重新运行设置向导")}
                    </button>
                  </div>
                )}
                <div className="path-row">
                  <div>
                    <div className="settings-label">{t("运行变体 / Profile")}</div>
                    <div className="settings-desc mono break">
                      {appInfo ? `${appInfo.variant} · ${appInfo.profileName}` : "—"}
                    </div>
                  </div>
                </div>
                <div className="path-row">
                  <div>
                    <div className="settings-label">{t("配置文件（settings.json）")}</div>
                    <div className="settings-desc mono break">{appInfo?.configFile}</div>
                  </div>
                  <button type="button" className="ghost-btn" onClick={() => appInfo && onOpenPath(appInfo.userDataDir)}>
                    <FolderOpen size={14} /> {t("打开")}</button>
                </div>
                <div className="path-row">
                  <div>
                    <div className="settings-label">{t("omp 配置根目录（PI_CONFIG_ROOT）")}</div>
                    <div className="settings-desc mono break">{appInfo?.ompRoot}</div>
                  </div>
                  <button type="button" className="ghost-btn" onClick={() => appInfo && onOpenPath(appInfo.ompRoot)}>
                    <FolderOpen size={14} /> {t("打开")}</button>
                </div>
                <div className="path-row">
                  <div>
                    <div className="settings-label">{t("Agent 目录（PI_CODING_AGENT_DIR）")}</div>
                    <div className="settings-desc mono break">{appInfo?.agentDir}</div>
                  </div>
                  <button type="button" className="ghost-btn" onClick={() => appInfo && onOpenPath(appInfo.agentDir)}>
                    <FolderOpen size={14} /> {t("打开")}</button>
                </div>
                <div className="path-row">
                  <div>
                    <div className="settings-label">{t("OmpBuddy 用户数据")}</div>
                    <div className="settings-desc mono break">{appInfo?.userDataDir}</div>
                  </div>
                  <button type="button" className="ghost-btn" onClick={() => appInfo && onOpenPath(appInfo.userDataDir)}>
                    <FolderOpen size={14} /> {t("打开")}</button>
                </div>
                <div className="path-row">
                  <div>
                    <div className="settings-label">{t("Worktree 存储目录")}</div>
                    <div className="settings-desc mono break">{appInfo?.worktreesDir}</div>
                  </div>
                  <button type="button" className="ghost-btn" onClick={() => appInfo && onOpenPath(appInfo.worktreesDir)}>
                    <FolderOpen size={14} /> {t("打开")}</button>
                </div>
                <div className="path-row">
                  <div>
                    <div className="settings-label">{t("默认工作区根目录")}</div>
                    <div className="settings-desc mono break">{appInfo?.workspaceRoot}</div>
                  </div>
                  <button type="button" className="ghost-btn" onClick={() => appInfo && onOpenPath(appInfo.workspaceRoot)}>
                    <FolderOpen size={14} /> {t("打开")}</button>
                </div>
                {appInfo?.settingsRecoveryWarning && (
                  <div className="settings-note">{appInfo.settingsRecoveryWarning}</div>
                )}
                <div className="settings-note">
                  {t("debug 与 prod 使用独立的 profile 目录；OmpBuddy 的 omp 内核使用独立的")}<code>PI_CONFIG_ROOT</code> {" "}{t("与")}{" "}
                  <code>PI_CODING_AGENT_DIR</code>{t("，不会读取或修改本机")}{" "}<code>~/.omp</code> {" "}{t("中的 omp 安装状态。应用自身环境变量统一使用")}{" "}
                  <code>OB_*</code> {t("前缀。")}</div>
              </div>
              </>
            )}

            {section === "about" && (
              <div className="settings-group about-group">
                <Logo size={56} />
                <div className="about-title">OmpBuddy</div>
                <div className="about-sub">{t("基于 omp 的开源桌面 Coding Agent，写代码，也搞定日常与办公。")}</div>
                <div className="about-table">
                  <div>
                    <span>{t("OmpBuddy 版本")}</span>
                    <strong>{appInfo?.version ?? "0.1.0"}</strong>
                  </div>
                  <div>
                    <span>{t("omp 内核")}</span>
                    <strong>v{appInfo?.ompVersion ?? "unknown"}{t("（源码内嵌）")}</strong>
                  </div>
                  <div>
                    <span>Electron</span>
                    <strong>{appInfo?.electronVersion ?? "—"}</strong>
                  </div>
                  <div>
                    <span>{t("运行平台")}</span>
                    <strong>{appInfo?.platform ?? "—"}</strong>
                  </div>
                </div>
                <div className="about-links">
                  <button type="button" className="ghost-btn" onClick={() => void api.openExternal("https://github.com/can1357/oh-my-pi")}>
                    <ExternalLink size={14} /> oh-my-pi
                  </button>
                  <button type="button" className="ghost-btn" onClick={() => void api.openExternal("https://omp.sh/docs")}>
                    <ExternalLink size={14} /> {t("omp 文档")}</button>
                </div>
              </div>
            )}
              </>
            )}
          </div>

          {section !== "about" && section !== "appearance" && section !== "personalization" && section !== "desktop" && section !== "remote" && (
            <div className="settings-foot">
              {saved && !saving && <span className="settings-foot-note">{t("设置已保存")}</span>}
              {ompPendingCount > 0 && <span className="settings-foot-note">{t("omp 设置：{count} 项待保存", { count: ompPendingCount })}</span>}
              {section === "models" && (dirty || ompPendingCount > 0) && (
                <span className="settings-foot-note">{t("保存后将重启模型内核，进行中的生成会中断")}</span>
              )}
              <button type="button" className="ghost-btn" onClick={() => void requestClose()}>
                {t("取消")}</button>
              <button type="button" className="primary-btn" disabled={saving} onClick={() => void save()}>
                {saving ? t("保存中…") : t("保存")}
              </button>
            </div>
          )}
        </div>
      </div>
      {busyConfirm && (
        <div className="dialog-overlay" onMouseDown={(e) => e.target === e.currentTarget && setBusyConfirm(false)}>
          <div className="dialog-card" role="dialog" aria-modal="true" aria-label={t("进行中的生成会被中断")}>
            <div className="dialog-head">
              <div className="dialog-title">{t("进行中的生成会被中断")}</div>
            </div>
            <p className="dialog-hint">{t("当前有 {count} 个会话正在运行。保存模型配置将重启模型内核，中断这些生成。", { count: busyCount })}</p>
            <div className="dialog-actions">
              <button type="button" className="ghost-btn" onClick={() => setBusyConfirm(false)}>{t("取消")}</button>
              <button type="button" className="danger-btn" onClick={() => { setBusyConfirm(false); void performSave(); }}>{t("仍然保存")}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
