import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Columns2,
  Copy,
  FilePlus,
  FileX,
  FolderOpen,
  GitBranch,
  Loader2,
  RefreshCw,
  Rows2,
  Sparkles,
  Undo2,
  Upload,
  WrapText,
  X,
} from "lucide-react";
import { api, unwrap } from "../../bridge";
import { CHANGE_FILTER_SCOPES, filterGitChanges } from "../../lib/changesFilter";
import { PLATFORM } from "../../lib/platform";
import { parseUnifiedDiff } from "../../lib/diff";
import { parseCommitSuggestionOutput, type CommitSuggestion } from "../../lib/reviewCommit";
import type { ChangeScope, GitChangeFile, GitChangesInfo, GitFileDiff, Toast } from "../../types";
import { DiffView } from "./DiffView";
import { t } from "../../lib/i18n";
import { confirmDialog } from "../../lib/confirm";

interface ChangesTabProps {
  workspace: string;
  active: boolean;
  fsRevision: number;
  sessionId: string | null;
  onOpenFile: (path: string) => void;
  onToast: (kind: Toast["kind"], message: string, title?: string) => void;
}

function statusLetter(file: GitChangeFile): string {
  switch (file.status) {
    case "added":
      return "A";
    case "deleted":
      return "D";
    case "renamed":
      return "R";
    case "copied":
      return "C";
    case "untracked":
      return "U";
    case "conflicted":
      return "!";
    default:
      return "M";
  }
}

function statusLabel(file: GitChangeFile): string {
  switch (file.status) {
    case "added":
      return t("新增");
    case "deleted":
      return t("删除");
    case "renamed":
      return t("重命名");
    case "copied":
      return t("复制");
    case "untracked":
      return t("未跟踪");
    case "conflicted":
      return t("冲突");
    default:
      return t("修改");
  }
}

export function ChangesTab({ workspace, active, fsRevision, sessionId, onOpenFile, onToast }: ChangesTabProps) {
  const [info, setInfo] = useState<GitChangesInfo | null>(null);
  const [selectedPath, setSelectedPath] = useState("");
  const [diffSide, setDiffSide] = useState<"unstaged" | "staged">("unstaged");
  const [diff, setDiff] = useState<GitFileDiff | null>(null);
  const [loading, setLoading] = useState(false);
  const [diffLoading, setDiffLoading] = useState(false);
  const [error, setError] = useState("");
  const [diffError, setDiffError] = useState("");
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<"unified" | "split">("unified");
  const [wordWrap, setWordWrap] = useState(false);
  const [commitMessage, setCommitMessage] = useState("");
  const [pushing, setPushing] = useState(false);
  const [copiedPath, setCopiedPath] = useState("");
  const [suggestion, setSuggestion] = useState<CommitSuggestion | null>(null);
  const [suggestionLoading, setSuggestionLoading] = useState(false);
  const [suggestionError, setSuggestionError] = useState("");
  const [scope, setScope] = useState<ChangeScope>("all");
  const [scopedPaths, setScopedPaths] = useState<Record<"session" | "lastTurn", string[]>>({
    session: [],
    lastTurn: [],
  });
  const infoSeq = useRef(0);
  const pathsSeq = useRef(0);
  const diffSeq = useRef(0);
  const selectedRef = useRef("");
  selectedRef.current = selectedPath;
  const workspaceRef = useRef(workspace);
  workspaceRef.current = workspace;
  const sessionIdRef = useRef(sessionId);
  sessionIdRef.current = sessionId;
  const onToastRef = useRef(onToast);
  onToastRef.current = onToast;

  useEffect(() => {
    setSuggestion(null);
    setSuggestionError("");
  }, [workspace]);

  const loadPaths = useCallback(async () => {
    const currentSessionId = sessionIdRef.current;
    const seq = ++pathsSeq.current;
    if (!currentSessionId) {
      setScopedPaths({ session: [], lastTurn: [] });
      return;
    }
    try {
      const [sessionResult, lastTurnResult] = await Promise.all([
        unwrap(api.backupPaths(currentSessionId, "session")),
        unwrap(api.backupPaths(currentSessionId, "lastTurn")),
      ]);
      if (seq !== pathsSeq.current || sessionIdRef.current !== currentSessionId) return;
      setScopedPaths({ session: sessionResult.paths, lastTurn: lastTurnResult.paths });
    } catch (err) {
      if (seq !== pathsSeq.current || sessionIdRef.current !== currentSessionId) return;
      setScopedPaths({ session: [], lastTurn: [] });
      setScope("all");
      onToastRef.current("error", err instanceof Error ? err.message : String(err), t("操作失败"));
    }
  }, []);

  const sessionFiles = useMemo(
    () => (info ? filterGitChanges(info.files, scopedPaths.session, PLATFORM) : []),
    [info, scopedPaths.session],
  );
  const lastTurnFiles = useMemo(
    () => (info ? filterGitChanges(info.files, scopedPaths.lastTurn, PLATFORM) : []),
    [info, scopedPaths.lastTurn],
  );
  const visibleFiles = scope === "all" ? info?.files ?? [] : scope === "session" ? sessionFiles : lastTurnFiles;

  const selectedFile = useMemo(
    () => visibleFiles.find((file) => file.path === selectedPath) ?? null,
    [visibleFiles, selectedPath],
  );

  const loadDiff = useCallback(
    async (path: string, side: "unstaged" | "staged") => {
      const currentWorkspace = workspaceRef.current;
      if (!currentWorkspace || !path) {
        setDiff(null);
        return;
      }
      const seq = ++diffSeq.current;
      setDiffLoading(true);
      setDiffError("");
      try {
        const result = await unwrap(api.gitFileDiff(currentWorkspace, path, side === "staged"));
        if (seq === diffSeq.current) setDiff(result);
      } catch (err) {
        if (seq === diffSeq.current) {
          setDiff(null);
          setDiffError(err instanceof Error ? err.message : String(err));
        }
      } finally {
        if (seq === diffSeq.current) setDiffLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (!info) return;
    const current = selectedRef.current;
    if (visibleFiles.length === 0) {
      setSelectedPath("");
      setDiff(null);
      setDiffError("");
      return;
    }
    if (visibleFiles.some((file) => file.path === current)) return;
    const first = visibleFiles[0];
    setSelectedPath(first.path);
    const side: "unstaged" | "staged" = first.staged && !first.unstaged ? "staged" : "unstaged";
    setDiffSide(side);
    void loadDiff(first.path, side);
  }, [info, visibleFiles, loadDiff]);

  const refresh = useCallback(
    async (showLoading = false) => {
      const currentWorkspace = workspaceRef.current;
      if (!currentWorkspace) return;
      const seq = ++infoSeq.current;
      if (showLoading) setLoading(true);
      try {
        const next = await unwrap(api.gitChanges(currentWorkspace));
        if (seq !== infoSeq.current) return;
        setInfo(next);
        setError("");
        const previous = selectedRef.current;
        const stillThere = next.files.some((file) => file.path === previous);
        const nextPath = stillThere ? previous : next.files[0]?.path ?? "";
        setSelectedPath(nextPath);
        const file = next.files.find((item) => item.path === nextPath);
        if (file) {
          const side: "unstaged" | "staged" = file.staged && !file.unstaged ? "staged" : "unstaged";
          setDiffSide(side);
          void loadDiff(nextPath, side);
        } else {
          setDiff(null);
        }
      } catch (err) {
        if (seq === infoSeq.current) setError(err instanceof Error ? err.message : String(err));
      } finally {
        if (seq === infoSeq.current) setLoading(false);
      }
    },
    [loadDiff],
  );

  useEffect(() => {
    setInfo(null);
    setSelectedPath("");
    setDiff(null);
    setError("");
    if (!workspace) return;
    void refresh(true);
  }, [workspace, refresh]);

  useEffect(() => {
    setScope("all");
    setScopedPaths({ session: [], lastTurn: [] });
    pathsSeq.current += 1;
    if (!workspace || !sessionId) return;
    void loadPaths();
  }, [workspace, sessionId, loadPaths]);

  useEffect(() => {
    if (!active || !workspace) return;
    void refresh();
    const onFocus = () => {
      void refresh();
      void loadPaths();
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [active, workspace, refresh, loadPaths]);

  useEffect(() => {
    if (active && fsRevision > 0) {
      void refresh();
      void loadPaths();
    }
  }, [fsRevision, active, refresh, loadPaths]);

  const selectFile = (file: GitChangeFile) => {
    setSelectedPath(file.path);
    const side: "unstaged" | "staged" = file.staged && !file.unstaged ? "staged" : "unstaged";
    setDiffSide(side);
    void loadDiff(file.path, side);
  };

  const switchDiffSide = (side: "unstaged" | "staged") => {
    if (!selectedPath) return;
    setDiffSide(side);
    void loadDiff(selectedPath, side);
  };

  const applyChanges = (next: GitChangesInfo) => {
    setInfo(next);
    const current = selectedRef.current;
    if (!next.files.some((file) => file.path === current)) {
      const first = next.files[0]?.path ?? "";
      setSelectedPath(first);
      if (first) {
        const file = next.files[0];
        const side: "unstaged" | "staged" = file.staged && !file.unstaged ? "staged" : "unstaged";
        setDiffSide(side);
        void loadDiff(first, side);
      } else {
        setDiff(null);
      }
    } else {
      const file = next.files.find((item) => item.path === current);
      if (file) {
        const side: "unstaged" | "staged" = file.staged && !file.unstaged ? "staged" : "unstaged";
        setDiffSide(side);
        void loadDiff(current, side);
      }
    }
  };

  const runAction = async (label: string, action: () => Promise<GitChangesInfo>) => {
    if (busy) return;
    setBusy(true);
    try {
      const next = await action();
      applyChanges(next);
      onToast("success", label, t("文件变更"));
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : String(err), t("操作失败"));
      void refresh();
    } finally {
      setBusy(false);
    }
  };

  const stageSelected = () => {
    if (!selectedPath) return;
    void runAction(t("已暂存"), () => unwrap(api.gitStage(workspace, [selectedPath])));
  };
  const unstageSelected = () => {
    if (!selectedPath) return;
    void runAction(t("已取消暂存"), () => unwrap(api.gitUnstage(workspace, [selectedPath])));
  };
  const discardSelected = () => {
    if (!selectedPath) return;
    void (async () => {
      const ok = await confirmDialog({
        title: t("放弃更改"),
        message: t("放弃 {selectedPath} 的未暂存改动？该操作不可撤销。", { selectedPath: selectedPath }),
        confirmLabel: t("放弃更改"),
        danger: true,
      });
      if (!ok) return;
      void runAction(t("已放弃更改"), () => unwrap(api.gitDiscard(workspace, selectedPath)));
    })();
  };
  const restoreSelected = () => {
    if (!selectedPath) return;
    void (async () => {
      const ok = await confirmDialog({
        title: t("恢复到 HEAD"),
        message: t("将 {selectedPath} 恢复到 HEAD？已暂存与未暂存的改动都会丢失。", { selectedPath: selectedPath }),
        confirmLabel: t("恢复"),
        danger: true,
      });
      if (!ok) return;
      void runAction(t("已恢复文件"), () => unwrap(api.gitRestore(workspace, selectedPath)));
    })();
  };
  const deleteSelected = () => {
    if (!selectedPath) return;
    void (async () => {
      const ok = await confirmDialog({
        title: t("删除文件"),
        message: t("删除未跟踪文件 {selectedPath}？文件会移到系统回收站。", { selectedPath: selectedPath }),
        confirmLabel: t("删除"),
        danger: true,
      });
      if (!ok) return;
      void runAction(t("已删除文件"), () => unwrap(api.gitDelete(workspace, selectedPath)));
    })();
  };

  const copyPath = async (path: string) => {
    try {
      await api.writeClipboard(path);
      setCopiedPath(path);
      window.setTimeout(() => setCopiedPath(""), 1500);
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : String(err), t("复制失败"));
    }
  };

  const commit = async () => {
    if (!info || info.files.length === 0 || busy) return;
    if (!commitMessage.trim()) {
      onToast("warning", t("请输入提交信息"), t("提交变更"));
      return;
    }
    setBusy(true);
    try {
      const next = await unwrap(
        api.gitCommit(
          workspace,
          info.files.map((file) => file.path),
          commitMessage.trim(),
        ),
      );
      applyChanges(next);
      setCommitMessage("");
      onToast("success", t("已提交变更"), "Git");
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : String(err), t("提交失败"));
    } finally {
      setBusy(false);
    }
  };

  const generateSuggestion = async () => {
    if (suggestionLoading || !info) return;
    setSuggestionLoading(true);
    setSuggestionError("");
    try {
      const result = await unwrap(api.commitSuggestion(workspace));
      const parsed = parseCommitSuggestionOutput([result.raw, result.stderr].filter(Boolean).join("\n"));
      setSuggestion(parsed);
      if (parsed.mode === "none") onToast("info", t("没有可提交的变更"), t("提交建议"));
    } catch (err) {
      setSuggestion(null);
      setSuggestionError(err instanceof Error ? err.message : String(err));
      onToast("error", err instanceof Error ? err.message : String(err), t("生成提交建议失败"));
    } finally {
      setSuggestionLoading(false);
    }
  };

  const copySuggestion = async () => {
    if (!suggestion) return;
    const text = suggestion.commits.length > 0 ? suggestion.commits.map((commit) => commit.message).join("\n\n") : suggestion.raw;
    try {
      await api.writeClipboard(text);
      onToast("success", t("已复制提交建议"), t("提交建议"));
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : String(err), t("复制失败"));
    }
  };

  const push = async () => {
    if (pushing) return;
    setPushing(true);
    try {
      await unwrap(api.gitPush(workspace));
      onToast("success", t("已推送"), "Git");
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : String(err), t("推送失败"));
    } finally {
      setPushing(false);
    }
  };

  const parsedDiff = useMemo(() => (diff?.kind === "diff" ? parseUnifiedDiff(diff.unified) : []), [diff]);
  const bothSides = selectedFile?.staged === true && selectedFile?.unstaged === true;

  return (
    <div className="rp-changes">
      <div className="rp-toolbar">
        <span className="rp-toolbar-title">
          <GitBranch size={13} /> {info?.branch || t("文件变更")}
        </span>
        <button
          type="button"
          className="rp-icon-btn"
          title={t("刷新")}
          disabled={loading}
          onClick={() => {
            void refresh(true);
            void loadPaths();
          }}
        >
          <RefreshCw size={14} className={loading ? "spin" : ""} />
        </button>
      </div>
      {info?.isGit && (
        <div className="rp-change-scope">
          <div className="rp-seg" role="tablist" aria-label={t("文件变更")}>
            {CHANGE_FILTER_SCOPES.map((item) => {
              const disabled = item.filterable && !sessionId;
              const count =
                item.value === "all" ? info.files.length : item.value === "session" ? sessionFiles.length : lastTurnFiles.length;
              const label = item.value === "all" ? t("全部") : item.value === "session" ? t("本会话") : t("上一轮");
              return (
                <button
                  key={item.value}
                  type="button"
                  role="tab"
                  aria-selected={scope === item.value}
                  data-change-scope={item.value}
                  className={scope === item.value ? "is-active" : ""}
                  disabled={disabled}
                  title={disabled ? t("会话开始后可用") : undefined}
                  onClick={() => setScope(item.value)}
                >
                  {label}{sessionId || item.value === "all" ? ` ${count}` : ""}
                </button>
              );
            })}
          </div>
          {scope !== "all" && (
            <div className="rp-change-scope-hint">{t("仅统计代理通过 write/edit 写入的文件；Bash 或手动改动不计入。")}</div>
          )}
        </div>
      )}
      {loading && !info && (
        <div className="rp-empty">
          <Loader2 size={16} className="spin" /> {t("正在加载变更…")}</div>
      )}
      {!loading && error && <div className="rp-empty rp-error">{t("无法加载变更：")}{error}</div>}
      {!loading && info && !info.isGit && <div className="rp-empty">{t("当前工作区不是 Git 仓库")}</div>}
      {!loading && info?.isGit && (
        <>
          {info.files.length === 0 ? (
            <div className="rp-empty">{t("暂无文件变更")}</div>
          ) : visibleFiles.length === 0 ? (
            <div className="rp-empty rp-scope-empty">
              {scope === "session" ? t("本会话暂无代理文件改动（仅统计 write/edit）") : t("上一轮暂无代理文件改动")}
            </div>
          ) : (
            <div className="rp-changes-body">
              <div className="rp-change-list" role="listbox" aria-label={t("变更文件")}>
                {visibleFiles.map((file) => (
                  <button
                    type="button"
                    key={file.path}
                    role="option"
                    aria-selected={file.path === selectedPath}
                    className={`rp-change-row${file.path === selectedPath ? " is-selected" : ""}`}
                    onClick={() => selectFile(file)}
                    title={file.origPath ? `${file.origPath} → ${file.path}` : file.path}
                  >
                    <span className={`rp-status-badge is-${file.status}`}>{statusLetter(file)}</span>
                    <span className="rp-change-name">{file.path.split("/").pop() || file.path}</span>
                    {file.path !== (file.path.split("/").pop() || file.path) && (
                      <span className="rp-change-path">{file.path}</span>
                    )}
                    <span className="rp-change-stats">
                      {file.additions > 0 && <span className="is-add">+{file.additions}</span>}
                      {file.deletions > 0 && <span className="is-del">-{file.deletions}</span>}
                    </span>
                  </button>
                ))}
              </div>
              <div className="rp-change-detail">
                {selectedFile && (
                  <div className="rp-change-detail-head">
                    <div className="rp-change-detail-title">
                      <span className={`rp-status-badge is-${selectedFile.status}`}>{statusLetter(selectedFile)}</span>
                      <span className="rp-change-detail-path" title={selectedFile.path}>
                        {selectedFile.path}
                      </span>
                      <span className="rp-change-detail-status">{statusLabel(selectedFile)}</span>
                    </div>
                    <div className="rp-change-actions">
                      <button
                        type="button"
                        className="rp-icon-btn"
                        title={copiedPath === selectedFile.path ? t("已复制") : t("复制文件路径")}
                        onClick={() => void copyPath(selectedFile.path)}
                      >
                        <Copy size={14} />
                      </button>
                      {!selectedFile.untracked && (
                        <button
                          type="button"
                          className="rp-icon-btn"
                          title={t("在标签页打开文件")}
                          onClick={() => onOpenFile(selectedFile.path)}
                        >
                          <FolderOpen size={14} />
                        </button>
                      )}
                      {!selectedFile.staged && (
                        <button type="button" className="rp-small-btn" disabled={busy} onClick={stageSelected}>
                          <FilePlus size={13} /> {t("暂存")}</button>
                      )}
                      {selectedFile.staged && (
                        <button type="button" className="rp-small-btn" disabled={busy} onClick={unstageSelected}>
                          <Undo2 size={13} /> {t("取消暂存")}</button>
                      )}
                      {selectedFile.unstaged && !selectedFile.untracked && (
                        <button type="button" className="rp-small-btn is-danger" disabled={busy} onClick={discardSelected}>
                          <FileX size={13} /> {t("放弃更改")}</button>
                      )}
                      {(selectedFile.staged || selectedFile.status === "conflicted") && !selectedFile.untracked && (
                        <button type="button" className="rp-small-btn is-danger" disabled={busy} onClick={restoreSelected}>
                          {t("恢复到 HEAD")}</button>
                      )}
                      {selectedFile.untracked && (
                        <button type="button" className="rp-small-btn is-danger" disabled={busy} onClick={deleteSelected}>
                          {t("删除")}</button>
                      )}
                    </div>
                  </div>
                )}
                {selectedFile && (
                  <div className="rp-diff-toolbar">
                    {bothSides && (
                      <div className="rp-seg">
                        <button
                          type="button"
                          className={diffSide === "unstaged" ? "is-active" : ""}
                          onClick={() => switchDiffSide("unstaged")}
                        >
                          {t("工作区")}</button>
                        <button
                          type="button"
                          className={diffSide === "staged" ? "is-active" : ""}
                          onClick={() => switchDiffSide("staged")}
                        >
                          {t("暂存区")}</button>
                      </div>
                    )}
                    <div className="rp-seg">
                      <button
                        type="button"
                        className={mode === "unified" ? "is-active" : ""}
                        title={t("统一视图")}
                        onClick={() => setMode("unified")}
                      >
                        <Rows2 size={13} />
                      </button>
                      <button
                        type="button"
                        className={mode === "split" ? "is-active" : ""}
                        title={t("并排视图")}
                        onClick={() => setMode("split")}
                      >
                        <Columns2 size={13} />
                      </button>
                    </div>
                    <button
                      type="button"
                      className={`rp-icon-btn${wordWrap ? " is-active" : ""}`}
                      title={t("自动换行")}
                      onClick={() => setWordWrap((value) => !value)}
                    >
                      <WrapText size={14} />
                    </button>
                  </div>
                )}
                <div className="rp-diff-body">
                  {diffLoading && (
                    <div className="rp-empty">
                      <Loader2 size={16} className="spin" /> {t("正在加载差异…")}</div>
                  )}
                  {!diffLoading && diffError && <div className="rp-empty rp-error">{t("无法加载差异：")}{diffError}</div>}
                  {!diffLoading && !diffError && diff?.kind === "diff" && (
                    <DiffView files={parsedDiff} mode={mode} wordWrap={wordWrap} />
                  )}
                  {!diffLoading && !diffError && diff && diff.kind !== "diff" && selectedFile && (
                    <div className="rp-no-details">
                      <div className="rp-no-details-icon">
                        <FileX size={30} />
                      </div>
                      <div className="rp-no-details-title">{t("暂无详情")}</div>
                      <div className="rp-no-details-name">{selectedFile.path}</div>
                      <div className="rp-no-details-reason">
                        {diff.kind === "binary"
                          ? t("二进制文件不支持差异预览")
                          : diff.kind === "too-large"
                            ? t("文件或差异过大，未生成预览")
                            : t("没有可显示的差异内容")}
                      </div>
                      <button
                        type="button"
                        className="rp-outline-btn"
                        onClick={() => void copyPath(selectedFile.path)}
                      >
                        {copiedPath === selectedFile.path ? (
                          <>
                            <Check size={13} /> {t("已复制")}</>
                        ) : (
                          t("复制文件路径")
                        )}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
          <div className="rp-commit-suggestion">
            <div className="rp-suggestion-bar">
              <button
                type="button"
                className="rp-small-btn"
                disabled={suggestionLoading || info.files.length === 0}
                title={t("使用 omp commit --dry-run 生成只读提交建议")}
                onClick={() => void generateSuggestion()}
              >
                {suggestionLoading ? <Loader2 size={13} className="spin" /> : <Sparkles size={13} />}
                {suggestionLoading ? t("正在生成建议…") : t("生成提交建议")}
              </button>
              {suggestion && <span className="rp-suggestion-note">{t("只读建议，不会自动提交")}</span>}
              {suggestion && (
                <button type="button" className="rp-icon-btn" title={t("复制提交建议")} onClick={() => void copySuggestion()}>
                  <Copy size={13} />
                </button>
              )}
              {(suggestion || suggestionError) && (
                <button
                  type="button"
                  className="rp-icon-btn"
                  title={t("关闭建议")}
                  onClick={() => {
                    setSuggestion(null);
                    setSuggestionError("");
                  }}
                >
                  <X size={13} />
                </button>
              )}
            </div>
            {suggestionError && <div className="rp-suggestion-error">{suggestionError}</div>}
            {suggestion && (
              <div className="rp-suggestion-panel">
                {suggestion.mode === "split" ? (
                  <ol className="rp-suggestion-commits">
                    {suggestion.commits.map((commit) => (
                      <li key={commit.index}>
                        <div className="rp-suggestion-index">Commit {commit.index}</div>
                        <pre className="rp-suggestion-message">{commit.message}</pre>
                        {commit.changes.length > 0 && (
                          <div className="rp-suggestion-changes">
                            {commit.changes.map((change) => (
                              <span className="rp-suggestion-file" key={change}>
                                {change}
                              </span>
                            ))}
                          </div>
                        )}
                      </li>
                    ))}
                  </ol>
                ) : suggestion.mode === "single" ? (
                  <pre className="rp-suggestion-message">{suggestion.commits[0]?.message}</pre>
                ) : suggestion.mode === "none" ? (
                  <div className="rp-suggestion-empty">{t("没有可提交的变更。")}</div>
                ) : (
                  <pre className="rp-suggestion-raw">{suggestion.raw || t("（无输出）")}</pre>
                )}
                {suggestion.warnings.length > 0 && (
                  <div className="rp-suggestion-warnings">
                    {suggestion.warnings.map((warning, index) => (
                      <div key={index}>{warning}</div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
          <div className="rp-commit-bar">
            <input
              type="text"
              className="rp-commit-input"
              placeholder={t("提交信息")}
              value={commitMessage}
              onChange={(event) => setCommitMessage(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") void commit();
              }}
            />
            <button
              type="button"
              className="rp-small-btn is-primary"
              disabled={busy || info.files.length === 0 || !commitMessage.trim()}
              onClick={() => void commit()}
            >
              {busy ? <Loader2 size={13} className="spin" /> : null}
              {t("提交变更")}{info.files.length > 0 ? ` (${info.files.length})` : ""}
            </button>
            <button type="button" className="rp-small-btn" disabled={pushing} onClick={() => void push()}>
              {pushing ? <Loader2 size={13} className="spin" /> : <Upload size={13} />}
              {t("推送")}</button>
          </div>
        </>
      )}
    </div>
  );
}
