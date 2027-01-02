import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FolderPlus, RefreshCw, Save, Trash2 } from "lucide-react";
import { api, unwrap } from "../bridge";
import type {
  ApprovalGrant,
  OmpSettingChange,
  OmpSettingsSnapshot,
  Toast,
  ToolApprovalRecord,
  ToolPolicyChoice,
} from "../types";
import { t } from "../lib/i18n";
import {
  COMMON_APPROVAL_TOOLS,
  TOOL_POLICY_OPTIONS,
  mergeToolApproval,
  normalizeRestrictedFolders,
  parseGrantRows,
  validateRestrictedFolders,
} from "../lib/securityCenter";

interface SecurityCenterPanelProps {
  ompSnapshot: OmpSettingsSnapshot | null;
  ompLoading?: boolean;
  ompError?: string;
  onSaveOmp: (changes: OmpSettingChange[]) => Promise<OmpSettingsSnapshot>;
  onToast: (kind: Toast["kind"], message: string, title?: string, action?: Toast["action"]) => void;
  onRefreshSnapshot: () => void;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function displayPolicy(value: unknown): ToolPolicyChoice {
  return value === "allow" || value === "prompt" || value === "deny" ? value : "default";
}

function formatGrantTime(value: string): string {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

const COMMON_TOOL_SET = new Set<string>(COMMON_APPROVAL_TOOLS);

export function SecurityCenterPanel({
  ompSnapshot,
  ompLoading,
  ompError,
  onSaveOmp,
  onToast,
  onRefreshSnapshot,
}: SecurityCenterPanelProps) {
  const snapshotReady = !!ompSnapshot;
  const approvalEntry = ompSnapshot?.entries.find((entry) => entry.id === "tools.approval");
  const approvalProjectOverride = approvalEntry?.provenance === "project";
  const approvalValue = approvalEntry?.hasGlobal ? approvalEntry.globalValue : null;
  const rawApproval = useMemo<Record<string, unknown>>(
    () => (isRecord(approvalValue) ? approvalValue : {}),
    [approvalValue],
  );
  const approvalRecordJson = JSON.stringify(rawApproval);
  const approvalRows = useMemo(
    () => [...COMMON_APPROVAL_TOOLS, ...Object.keys(rawApproval).filter((tool) => !COMMON_TOOL_SET.has(tool)).sort()],
    [rawApproval],
  );
  const [approvalDrafts, setApprovalDrafts] = useState<Record<string, ToolPolicyChoice>>({});
  const [approvalSaving, setApprovalSaving] = useState(false);

  useEffect(() => {
    setApprovalDrafts({});
  }, [approvalRecordJson]);

  const approvalDirty = Object.keys(approvalDrafts).length > 0;

  const choosePolicy = (tool: string, policy: ToolPolicyChoice) => {
    setApprovalDrafts((prev) => {
      const next = { ...prev };
      if (policy === displayPolicy(rawApproval[tool])) delete next[tool];
      else next[tool] = policy;
      return next;
    });
  };

  const saveApproval = async () => {
    if (!snapshotReady || approvalSaving || !approvalDirty) return;
    setApprovalSaving(true);
    try {
      let nextRecord = { ...rawApproval } as ToolApprovalRecord;
      for (const [tool, policy] of Object.entries(approvalDrafts)) {
        nextRecord = mergeToolApproval(nextRecord, tool, policy);
      }
      await onSaveOmp([{ key: "tools.approval", value: nextRecord }]);
      setApprovalDrafts({});
      onToast("success", t("已保存；下一个工具调用生效"));
    } catch (err) {
      onToast("error", errorMessage(err));
    } finally {
      setApprovalSaving(false);
    }
  };

  const folderEntry = ompSnapshot?.entries.find((entry) => entry.id === "tools.restrictedFolders");
  const foldersProjectOverride = folderEntry?.provenance === "project";
  const folderValue = folderEntry?.hasGlobal ? folderEntry.globalValue : null;
  const baselineFolders = useMemo(
    () => normalizeRestrictedFolders(Array.isArray(folderValue) ? folderValue : []),
    [folderValue],
  );
  const baselineFoldersJson = JSON.stringify(baselineFolders);
  const [folderDraft, setFolderDraft] = useState<string[]>([]);
  const [folderError, setFolderError] = useState("");
  const [folderBusy, setFolderBusy] = useState(false);
  const [folderSaving, setFolderSaving] = useState(false);

  useEffect(() => {
    setFolderDraft(baselineFolders);
    setFolderError("");
    // Only reset when the persisted list value actually changes, so unsaved edits survive snapshot refreshes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baselineFoldersJson]);

  const folderDirty = JSON.stringify(folderDraft) !== baselineFoldersJson;

  const addFolder = async () => {
    if (!snapshotReady || folderBusy || folderSaving) return;
    setFolderBusy(true);
    try {
      const picked = await unwrap(api.pickDirectory());
      if (picked.canceled || !picked.folder) return;
      const validation = validateRestrictedFolders([picked.folder]);
      if (validation) {
        setFolderError(t(validation));
        return;
      }
      setFolderDraft((prev) => normalizeRestrictedFolders([...prev, picked.folder]));
      setFolderError("");
    } catch (err) {
      const message = errorMessage(err);
      setFolderError(message);
      onToast("error", message);
    } finally {
      setFolderBusy(false);
    }
  };

  const removeFolder = (index: number) => {
    if (!snapshotReady || folderSaving) return;
    setFolderDraft((prev) => prev.filter((_, itemIndex) => itemIndex !== index));
    setFolderError("");
  };

  const saveFolders = async () => {
    if (!snapshotReady || folderSaving) return;
    const validation = validateRestrictedFolders(folderDraft);
    if (validation) {
      setFolderError(t(validation));
      onToast("error", t(validation));
      return;
    }
    const folders = normalizeRestrictedFolders(folderDraft);
    setFolderSaving(true);
    try {
      const change: OmpSettingChange =
        folders.length === 0
          ? { key: "tools.restrictedFolders", reset: true }
          : { key: "tools.restrictedFolders", value: folders };
      await onSaveOmp([change]);
      setFolderDraft(folders);
      setFolderError("");
      onToast("success", t("已保存；下一个工具调用生效"));
    } catch (err) {
      const message = errorMessage(err);
      setFolderError(message);
      onToast("error", message);
    } finally {
      setFolderSaving(false);
    }
  };

  const [grants, setGrants] = useState<ApprovalGrant[]>([]);
  const [grantLoading, setGrantLoading] = useState(false);
  const [grantError, setGrantError] = useState("");
  const [grantTick, setGrantTick] = useState(0);
  const [clearingGrants, setClearingGrants] = useState(false);
  const [confirmingClear, setConfirmingClear] = useState(false);
  const grantSeqRef = useRef(0);

  const loadGrants = useCallback(async () => {
    const seq = ++grantSeqRef.current;
    setGrantLoading(true);
    setGrantError("");
    try {
      const result = await unwrap(api.listApprovalGrants());
      if (seq !== grantSeqRef.current) return;
      setGrants(parseGrantRows(result.grants));
    } catch (err) {
      if (seq !== grantSeqRef.current) return;
      setGrantError(errorMessage(err));
    } finally {
      if (seq === grantSeqRef.current) setGrantLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadGrants();
  }, [loadGrants, grantTick]);

  const clearGrants = async () => {
    if (clearingGrants) return;
    setClearingGrants(true);
    setGrantError("");
    try {
      const result = await unwrap(api.clearApprovalGrants());
      setConfirmingClear(false);
      setGrants([]);
      onToast("success", t("已清除 {length} 条已记住的授权", { length: result.cleared }));
      setGrantTick((tick) => tick + 1);
    } catch (err) {
      const message = errorMessage(err);
      setConfirmingClear(false);
      setGrantError(message);
      onToast("error", message);
    } finally {
      setClearingGrants(false);
    }
  };

  return (
    <div className="security-center" data-security-center>
      {ompError && !ompSnapshot && (
        <div className="security-error" data-omp-error>
          <span>{t("读取 omp 设置失败：")}{ompError}</span>
          <button type="button" className="ghost-btn" onClick={onRefreshSnapshot}>
            {t("重试")}
          </button>
        </div>
      )}
      {ompLoading && !ompSnapshot && <div className="settings-desc">{t("正在读取 omp 设置…")}</div>}

      <div className="settings-group" data-security-section="tool-approval">
        <div className="settings-group-title">{t("逐工具审批策略")}</div>
        <div className="settings-desc">
          {t("为常用工具设置 allow / prompt / deny；选择“默认”会移除对应的 tools.approval 键。")}
        </div>
        {approvalProjectOverride && (
          <div className="settings-desc security-project-note" data-security-project-override="approval">
            {t("当前生效值来自项目配置；此处保存的是全局值，可能不会覆盖项目配置。")}
          </div>
        )}
        <div className="security-tool-rows">
          {approvalRows.map((tool) => (
            <div className="settings-row security-tool-row" key={tool}>
              <div className="settings-row-label">
                <code className="security-tool-name">{tool}</code>
              </div>
              <select
                className="settings-select security-tool-select"
                data-tool-approval-row={tool}
                aria-label={tool}
                value={approvalDrafts[tool] ?? displayPolicy(rawApproval[tool])}
                disabled={approvalSaving || !snapshotReady}
                onChange={(event) => choosePolicy(tool, event.target.value as ToolPolicyChoice)}
              >
                {TOOL_POLICY_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {t(option.label)}
                  </option>
                ))}
              </select>
            </div>
          ))}
        </div>
        <div className="settings-row-actions security-actions">
          <button
            type="button"
            className="primary-btn"
            data-tool-approval-save
            disabled={!snapshotReady || !approvalDirty || approvalSaving}
            onClick={() => void saveApproval()}
          >
            <Save size={14} /> {approvalSaving ? t("处理中…") : t("保存")}
          </button>
        </div>
      </div>

      <div className="settings-group" data-security-section="restricted-folders">
        <div className="settings-group-title">{t("受限文件夹")}</div>
        <div className="settings-desc">
          {t("这些文件夹内的每次读/写/命令都需要显式批准，不受审批模式与已记住授权影响")}
        </div>
        {foldersProjectOverride && (
          <div className="settings-desc security-project-note" data-security-project-override="restricted-folders">
            {t("当前生效值来自项目配置；此处保存的是全局值，可能不会覆盖项目配置。")}
          </div>
        )}
        {folderDraft.length === 0 ? (
          <div className="settings-desc security-empty">{t("尚未添加受限文件夹")}</div>
        ) : (
          folderDraft.map((folder, index) => (
            <div className="path-row security-folder-row" key={`${index}-${folder}`} data-restricted-row={folder}>
              <div className="settings-desc mono break">{folder}</div>
              <button
                type="button"
                className="ghost-btn"
                data-restricted-remove={index}
                aria-label={`${t("删除")} ${folder}`}
                disabled={!snapshotReady || folderSaving}
                onClick={() => removeFolder(index)}
              >
                <Trash2 size={14} /> {t("删除")}
              </button>
            </div>
          ))
        )}
        {folderError && (
          <div className="security-error" data-restricted-error>
            {folderError}
          </div>
        )}
        <div className="settings-row-actions security-actions">
          <button
            type="button"
            className="ghost-btn"
            data-restricted-add
            disabled={!snapshotReady || folderBusy || folderSaving}
            onClick={() => void addFolder()}
          >
            <FolderPlus size={14} /> {folderBusy ? t("处理中…") : t("添加文件夹…")}
          </button>
          <button
            type="button"
            className="primary-btn"
            data-restricted-save
            disabled={!snapshotReady || !folderDirty || folderSaving}
            onClick={() => void saveFolders()}
          >
            <Save size={14} /> {folderSaving ? t("处理中…") : t("保存")}
          </button>
        </div>
      </div>

      <div className="settings-group" data-security-section="grants">
        <div className="settings-group-title">{t("已记住的授权")}</div>
        <div className="settings-desc">
          {t("清除后跨会话授权立即失效；当前会话内核内存中的授权在重启会话后失效")}
        </div>
        {grantError && (
          <div className="security-error" data-grant-error>
            <span>{t("读取已记住的授权失败：")}{grantError}</span>
            <button
              type="button"
              className="ghost-btn"
              data-grant-retry
              disabled={grantLoading}
              onClick={() => setGrantTick((tick) => tick + 1)}
            >
              {t("重试")}
            </button>
          </div>
        )}
        {grantLoading && grants.length === 0 && (
          <div className="settings-desc">{t("正在读取已记住的授权…")}</div>
        )}
        {!grantLoading && !grantError && grants.length === 0 && (
          <div className="settings-desc security-empty">{t("暂无已记住的授权")}</div>
        )}
        {grants.map((grant) => (
          <div className="path-row security-grant-row" key={grant.key} data-grant-row={grant.key} title={grant.key}>
            <div className="security-grant-main">
              <code className="security-grant-tool">{grant.tool || "—"}</code>
              <span className="settings-desc mono break security-grant-subject">{grant.subject}</span>
              <span className="settings-desc security-grant-time">{formatGrantTime(grant.approvedAt)}</span>
            </div>
          </div>
        ))}
        <div className="settings-row-actions security-actions">
          <button
            type="button"
            className="ghost-btn"
            data-grant-refresh
            disabled={grantLoading}
            onClick={() => setGrantTick((tick) => tick + 1)}
          >
            <RefreshCw size={14} /> {grantLoading ? t("处理中…") : t("刷新")}
          </button>
          <button
            type="button"
            className="ghost-btn security-danger-btn"
            data-grant-clear
            disabled={clearingGrants || grantLoading}
            onClick={() => setConfirmingClear(true)}
          >
            <Trash2 size={14} /> {t("清除全部已记住的授权")}
          </button>
        </div>
        {confirmingClear && (
          <div className="security-confirm" data-grant-clear-confirm-box>
            <span className="settings-desc">{t("确定清除全部已记住的授权吗？")}</span>
            <div className="settings-row-actions">
              <button
                type="button"
                className="ghost-btn"
                data-grant-cancel
                disabled={clearingGrants}
                onClick={() => setConfirmingClear(false)}
              >
                {t("取消")}
              </button>
              <button
                type="button"
                className="primary-btn"
                data-grant-clear-confirm
                disabled={clearingGrants}
                onClick={() => void clearGrants()}
              >
                {clearingGrants ? t("处理中…") : t("确认清除")}
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="settings-note security-scope-note" data-security-scope>
        {t(
          "文件/命令/网络优先级规则、沙箱、敏感词脱敏、审计日志、AI 审批不在 OmpBuddy 范围；如需更多 omp 原生设置，可到『omp 设置 → 交互』",
        )}
      </div>
    </div>
  );
}
