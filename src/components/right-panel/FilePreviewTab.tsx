import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import hljs from "highlight.js/lib/common";
import { Copy, FilePenLine, FolderOpen, History, Loader2, Pencil } from "lucide-react";
import { api, unwrap } from "../../bridge";
import type { FsReadResult, Toast } from "../../types";
import { ImageCanvas } from "./ImagePreviewTab";
import { MediaPreview, PreviewFallback } from "./MediaPreview";
import { RenameDialog } from "./RenameDialog";
import { Markdown } from "../Markdown";
import { clearEditorDraft, readEditorDraft, writeEditorDraft } from "../../lib/rightPanel";
import { formatBytes, matchEditorLineEndings, previewKindFor } from "../../lib/filePreview";
import { t } from "../../lib/i18n";
import { confirmDialog } from "../../lib/confirm";

export interface FileTabActions {
  save: () => Promise<boolean>;
  discard: () => void;
}

interface FilePreviewTabProps {
  workspace: string;
  path: string;
  fsRevision?: number;
  onOpenVersions?: (path: string) => void;
  onToast: (kind: Toast["kind"], message: string, title?: string) => void;
  onDirtyChange?: (path: string, dirty: boolean) => void;
  onRegisterActions?: (path: string, actions: FileTabActions | null) => void;
  onPathRenamed?: (from: string, to: string) => void;
}

function isEditableText(result: FsReadResult | null): result is Extract<FsReadResult, { kind: "text" }> {
  return !!result && result.kind === "text" && result.encoding === "utf8";
}

export function FilePreviewTab({
  workspace,
  path,
  fsRevision = 0,
  onOpenVersions,
  onToast,
  onDirtyChange,
  onRegisterActions,
  onPathRenamed,
}: FilePreviewTabProps) {
  const [result, setResult] = useState<FsReadResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [editing, setEditing] = useState(false);
  const [view, setView] = useState<"modified" | "original">("modified");
  const [previewView, setPreviewView] = useState<"preview" | "source">("preview");
  const [editorText, setEditorText] = useState("");
  const [conflict, setConflict] = useState<{ currentMtimeMs?: number } | null>(null);
  const [draftBanner, setDraftBanner] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const editingRef = useRef(false);
  const loadedKeyRef = useRef("");
  const savingRef = useRef(false);
  const draftWarnedRef = useRef(false);
  const saveRef = useRef<(overrideMtimeMs?: number | null) => Promise<boolean>>(async () => false);
  const discardRef = useRef<() => void>(() => undefined);

  const editable = isEditableText(result);
  const previewKind = result ? previewKindFor(path, result) : null;
  const dirty =
    editing &&
    result?.kind === "text" &&
    matchEditorLineEndings(editorText, result.content) !== result.content;
  editingRef.current = editing;

  useEffect(() => {
    if (!workspace || !path) return;
    const key = `${workspace}::${path}`;
    const pathChanged = loadedKeyRef.current !== key;
    if (!pathChanged && editingRef.current) return;
    loadedKeyRef.current = key;
    let canceled = false;
    setLoading(true);
    setError("");
    setConflict(null);
    setEditing(false);
    setView("modified");
    setPreviewView("preview");
    setRenameOpen(false);
    setDraftBanner(null);
    setResult(null);
    setEditorText("");
    unwrap(api.fsRead(workspace, path))
      .then((data) => {
        if (canceled) return;
        setResult(data);
        if (data.kind === "text") {
          setEditorText(data.content);
          if (data.encoding === "utf8") {
            const stored = readEditorDraft(workspace, path);
            if (stored !== null && matchEditorLineEndings(stored, data.content) !== data.content) setDraftBanner(stored);
            else if (stored !== null) clearEditorDraft(workspace, path);
          }
        }
      })
      .catch((err) => {
        if (!canceled) setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!canceled) setLoading(false);
      });
    return () => {
      canceled = true;
    };
  }, [workspace, path, fsRevision]);

  useEffect(() => {
    if (!editable || !editing || draftBanner !== null) return;
    if (!dirty) {
      clearEditorDraft(workspace, path);
      return;
    }
    const written = writeEditorDraft(workspace, path, editorText);
    if (written !== "ok" && !draftWarnedRef.current) {
      draftWarnedRef.current = true;
      onToast(
        "warning",
        written === "too-large" ? t("草稿过大，未能保存到本地草稿") : t("本地草稿存储空间不足，未能保存草稿"),
        t("草稿"),
      );
    }
  }, [editable, editing, dirty, editorText, draftBanner, result, workspace, path, onToast]);

  useEffect(() => {
    onDirtyChange?.(path, dirty);
  }, [path, dirty, onDirtyChange]);

  useEffect(
    () => () => {
      onDirtyChange?.(path, false);
    },
    [path, onDirtyChange],
  );

  const highlighted = useMemo(() => {
    if (!result || result.kind !== "text") return "";
    const language = result.language;
    if (language && language !== "plaintext" && hljs.getLanguage(language)) {
      try {
        return hljs.highlight(result.content, { language, ignoreIllegals: true }).value;
      } catch {
        /* fall back to escaped text */
      }
    }
    return result.content.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }, [result]);

  const copyPath = async () => {
    try {
      await api.writeClipboard(path);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : String(err), t("复制失败"));
    }
  };

  const reveal = async () => {
    try {
      await unwrap(api.fsReveal(workspace, path));
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : String(err), t("打开失败"));
    }
  };

  const save = async (overrideMtimeMs?: number | null): Promise<boolean> => {
    if (!result || result.kind !== "text" || result.encoding !== "utf8") return false;
    if (savingRef.current) return false;
    savingRef.current = true;
    setSaving(true);
    setError("");
    try {
      const content = matchEditorLineEndings(editorText, result.content);
      const expectedMtimeMs = overrideMtimeMs === undefined ? result.mtimeMs : overrideMtimeMs ?? undefined;
      const data = await unwrap(api.fsWrite(workspace, path, content, expectedMtimeMs));
      setResult((prev) =>
        prev && prev.kind === "text" ? { ...prev, content, size: data.size, mtimeMs: data.mtimeMs } : prev,
      );
      setEditorText(content);
      clearEditorDraft(workspace, path);
      setDraftBanner(null);
      setConflict(null);
      onToast("success", t("已保存"), t("保存"));
      return true;
    } catch (err) {
      const code = err instanceof Error && "code" in err && typeof err.code === "string" ? err.code : undefined;
      if (code === "mtime-conflict") {
        let currentMtimeMs: number | undefined;
        if (err && typeof err === "object") {
          if ("currentMtimeMs" in err && typeof err.currentMtimeMs === "number") {
            currentMtimeMs = err.currentMtimeMs;
          } else if (
            "data" in err &&
            err.data &&
            typeof err.data === "object" &&
            "currentMtimeMs" in err.data &&
            typeof err.data.currentMtimeMs === "number"
          ) {
            currentMtimeMs = err.data.currentMtimeMs;
          }
        }
        setConflict({ currentMtimeMs });
        return false;
      }
      const message = err instanceof Error ? err.message : String(err);
      setError(message);
      onToast("error", message, t("保存失败"));
      return false;
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const discard = () => {
    clearEditorDraft(workspace, path);
    setEditorText(result && result.kind === "text" ? result.content : "");
    setEditing(false);
    setView("modified");
    setConflict(null);
    setError("");
    setDraftBanner(null);
  };

  saveRef.current = save;
  discardRef.current = discard;

  useEffect(() => {
    if (!onRegisterActions) return;
    onRegisterActions(path, {
      save: () => saveRef.current(),
      discard: () => discardRef.current(),
    });
    return () => onRegisterActions(path, null);
  }, [path, onRegisterActions]);

  const startEditing = () => {
    if (!editable) return;
    setEditing(true);
    setView("modified");
    setConflict(null);
    setError("");
  };

  const cancelEdit = async () => {
    if (dirty) {
      const confirmed = await confirmDialog({ title: t("放弃未保存的修改？"), danger: true });
      if (!confirmed) return;
      discard();
      return;
    }
    setEditing(false);
    setView("modified");
    setConflict(null);
    setError("");
  };

  const reload = async () => {
    if (dirty) {
      const confirmed = await confirmDialog({ title: t("放弃未保存的修改？"), danger: true });
      if (!confirmed) return;
    }
    setError("");
    try {
      const data = await unwrap(api.fsRead(workspace, path));
      setResult(data);
      setEditorText(data.kind === "text" ? data.content : "");
      clearEditorDraft(workspace, path);
      setDraftBanner(null);
      setConflict(null);
      if (!(data.kind === "text" && data.encoding === "utf8")) setEditing(false);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setError(message);
      onToast("error", message, t("打开失败"));
    }
  };

  const handleEditorChange = (value: string) => {
    setEditorText(value);
    setError("");
    if (draftBanner !== null) setDraftBanner(null);
  };

  const handleEditorKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
      event.preventDefault();
      if (dirty) void save();
      return;
    }
    if (event.key === "Tab" && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      const element = event.currentTarget;
      const start = element.selectionStart;
      const end = element.selectionEnd;
      handleEditorChange(`${editorText.slice(0, start)}  ${editorText.slice(end)}`);
      window.requestAnimationFrame(() => {
        element.selectionStart = element.selectionEnd = start + 2;
      });
    }
  };

  const editTitle = !result || loading
    ? t("编辑")
    : result.kind === "text" && result.encoding === "gb18030"
      ? t("GB18030 编码文件暂不支持编辑，避免编码损坏")
      : result.kind === "too-large"
        ? t("文件过大，无法编辑")
        : result.kind === "binary"
          ? t("二进制文件无法编辑")
          : result.kind === "image"
            ? t("图片文件无法编辑")
            : t("编辑");

  return (
    <div className="rp-file-preview">
      <div className="rp-toolbar rp-file-toolbar">
        <span className="rp-toolbar-title rp-file-path" title={path}>
          {path}
        </span>
        {!editing ? (
          <>
            {result?.kind === "text" && (previewKind === "markdown" || previewKind === "html") && (
              <div className="rp-view-toggle rp-preview-toggle" role="group" aria-label={t("预览")}>
                <button
                  type="button"
                  className={previewView === "preview" ? "is-active" : ""}
                  onClick={() => setPreviewView("preview")}
                >
                  {t("预览")}
                </button>
                <button
                  type="button"
                  className={previewView === "source" ? "is-active" : ""}
                  onClick={() => setPreviewView("source")}
                >
                  {t("源码")}
                </button>
              </div>
            )}
            <button type="button" className="rp-icon-btn" title={copied ? t("已复制") : t("复制文件路径")} onClick={() => void copyPath()}>
              <Copy size={14} />
            </button>
            <button type="button" className="rp-icon-btn" title={t("在资源管理器中显示")} onClick={() => void reveal()}>
              <FolderOpen size={14} />
            </button>
            <button
              type="button"
              className="rp-icon-btn"
              title={t("历史版本")}
              aria-label={t("历史版本")}
              onClick={() => onOpenVersions?.(path)}
            >
              <History size={14} />
            </button>
            <button
              type="button"
              className="rp-icon-btn rp-edit-btn"
              title={editTitle}
              aria-label={t("编辑")}
              disabled={!editable || loading}
              onClick={startEditing}
            >
              <Pencil size={14} />
            </button>
            <button
              type="button"
              className="rp-icon-btn rp-rename-btn"
              title={t("重命名")}
              aria-label={t("重命名")}
              disabled={loading || !result}
              onClick={() => setRenameOpen(true)}
            >
              <FilePenLine size={14} />
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className="rp-btn-primary rp-save-btn"
              disabled={!dirty || saving}
              onClick={() => void save()}
            >
              {t("保存")}
            </button>
            <button type="button" className="rp-btn rp-cancel-btn" onClick={() => void cancelEdit()}>
              {t("取消")}
            </button>
            <div className="rp-view-toggle" role="group" aria-label={t("原始")}>
              <button
                type="button"
                className={view === "original" ? "is-active" : ""}
                onClick={() => setView("original")}
              >
                {t("原始")}
              </button>
              <button
                type="button"
                className={view === "modified" ? "is-active" : ""}
                onClick={() => setView("modified")}
              >
                {t("修改")}
              </button>
            </div>
            <button
              type="button"
              className="rp-icon-btn rp-rename-btn"
              title={t("重命名")}
              aria-label={t("重命名")}
              onClick={() => setRenameOpen(true)}
            >
              <FilePenLine size={14} />
            </button>
          </>
        )}
      </div>
      {renameOpen && result && (
        <RenameDialog
          workspace={workspace}
          path={path}
          dirty={dirty}
          onSave={() => save()}
          onDiscard={discard}
          onPathRenamed={onPathRenamed ?? (() => undefined)}
          onClose={() => setRenameOpen(false)}
          onToast={onToast}
        />
      )}
      <div className="rp-file-body">
        {loading && (
          <div className="rp-empty">
            <Loader2 size={16} className="spin" /> {t("正在读取文件…")}</div>
        )}
        {!loading && error && (
          <div className="rp-empty rp-error">
            {t("无法加载文件：")}
            {error}
          </div>
        )}
        {!loading && result?.kind === "text" && (
          <>
            <div className="rp-file-meta">
              {result.language} · {result.encoding === "gb18030" ? "GB18030" : "UTF-8"} · {formatBytes(result.size)}
            </div>
            {editable && draftBanner !== null && (
              <div className="rp-draft-banner" role="status">
                <span className="rp-banner-text">{t("有未保存的草稿")}</span>
                <button
                  type="button"
                  className="rp-btn-primary rp-restore-draft"
                  onClick={() => {
                    setEditorText(draftBanner);
                    setEditing(true);
                    setView("modified");
                    setDraftBanner(null);
                    setConflict(null);
                  }}
                >
                  {t("恢复草稿")}
                </button>
                <button
                  type="button"
                  className="rp-btn rp-discard-draft"
                  onClick={() => {
                    clearEditorDraft(workspace, path);
                    setDraftBanner(null);
                  }}
                >
                  {t("丢弃草稿")}
                </button>
              </div>
            )}
            {conflict && (
              <div className="rp-conflict-banner" role="alert">
                <span className="rp-banner-text">{t("文件已被其他程序修改")}</span>
                <button type="button" className="rp-btn rp-conflict-reload" onClick={() => void reload()}>
                  {t("重新加载")}
                </button>
                <button
                  type="button"
                  className="rp-btn-primary rp-conflict-overwrite"
                  disabled={saving}
                  onClick={() => void save(conflict.currentMtimeMs ?? null)}
                >
                  {t("覆盖保存")}
                </button>
              </div>
            )}
            {error && (
              <div className="rp-file-error rp-error">
                <span>{error}</span>
                <button type="button" className="rp-btn rp-error-reload" onClick={() => void reload()}>
                  {t("重新加载")}
                </button>
              </div>
            )}
            {editing && view === "modified" ? (
              <textarea
                ref={textareaRef}
                className="rp-editor"
                aria-label={t("编辑")}
                spellCheck={false}
                value={editorText}
                onChange={(event) => handleEditorChange(event.target.value)}
                onKeyDown={handleEditorKeyDown}
              />
            ) : !editing && previewView === "preview" && previewKind === "markdown" ? (
              <div className="rp-markdown-preview">
                <Markdown text={result.content} workspace={workspace} onToast={onToast} />
              </div>
            ) : !editing && previewView === "preview" && previewKind === "html" ? (
              <iframe sandbox="" srcDoc={result.content} title={path} className="rp-html-frame" />
            ) : (
              <pre className="rp-code">
                <code className="hljs" dangerouslySetInnerHTML={{ __html: highlighted }} />
              </pre>
            )}
          </>
        )}
        {!loading && result?.kind === "image" && (
          <>
            <div className="rp-file-meta">{formatBytes(result.size)}</div>
            <ImageCanvas src={result.dataUrl} alt={path} />
          </>
        )}
        {!loading && result?.kind === "media" && (
          <MediaPreview workspace={workspace} path={path} result={result} onToast={onToast} />
        )}
        {!loading && result?.kind === "binary" && (
          <PreviewFallback
            workspace={workspace}
            path={path}
            reason={`${formatBytes(result.size)} · ${t("二进制文件")}`}
            onToast={onToast}
          />
        )}
        {!loading && result?.kind === "too-large" && (
          <PreviewFallback
            workspace={workspace}
            path={path}
            reason={`${formatBytes(result.size)} · ${t("文件过大")}`}
            onToast={onToast}
          />
        )}
      </div>
    </div>
  );
}
