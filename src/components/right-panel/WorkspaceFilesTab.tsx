import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  File,
  FileCode,
  FileText,
  Folder,
  FolderOpen,
  Image as ImageIcon,
  RefreshCw,
} from "lucide-react";
import { api, unwrap } from "../../bridge";
import type { FsEntry, Toast } from "../../types";
import { RenameDialog } from "./RenameDialog";
import { effectiveZoom } from "../../lib/menu";
import { t } from "../../lib/i18n";

interface WorkspaceFilesTabProps {
  workspace: string;
  active: boolean;
  fsRevision: number;
  onOpenFile: (path: string) => void;
  onToast: (kind: Toast["kind"], message: string, title?: string) => void;
  onPathRenamed: (from: string, to: string) => void;
  isFileDirty: (path: string) => boolean;
  onSaveFile: (path: string) => Promise<boolean>;
  onDiscardFile: (path: string) => void;
}

const CODE_EXTS: Record<string, true> = {
  js: true,
  mjs: true,
  cjs: true,
  jsx: true,
  ts: true,
  mts: true,
  cts: true,
  tsx: true,
  css: true,
  scss: true,
  less: true,
  html: true,
  htm: true,
  xml: true,
  json: true,
  jsonc: true,
  py: true,
  go: true,
  rs: true,
  java: true,
  c: true,
  h: true,
  cpp: true,
  cc: true,
  hpp: true,
  cs: true,
  php: true,
  rb: true,
  swift: true,
  kt: true,
  sh: true,
  bash: true,
  ps1: true,
  yml: true,
  yaml: true,
  toml: true,
  sql: true,
};
const TEXT_EXTS: Record<string, true> = {
  md: true,
  markdown: true,
  txt: true,
  log: true,
  gitignore: true,
  env: true,
  ini: true,
  csv: true,
};
const IMAGE_EXTS: Record<string, true> = {
  png: true,
  jpg: true,
  jpeg: true,
  gif: true,
  webp: true,
  bmp: true,
  ico: true,
  svg: true,
};

function iconForEntry(entry: FsEntry, expanded: boolean) {
  if (entry.kind === "dir") {
    return expanded ? <FolderOpen size={15} /> : <Folder size={15} />;
  }
  const ext = entry.ext?.replace(/^\./, "").toLowerCase() ?? "";
  if (IMAGE_EXTS[ext]) return <ImageIcon size={15} />;
  if (CODE_EXTS[ext]) return <FileCode size={15} />;
  if (TEXT_EXTS[ext]) return <FileText size={15} />;
  return <File size={15} />;
}

export function WorkspaceFilesTab({
  workspace,
  active,
  fsRevision,
  onOpenFile,
  onToast,
  onPathRenamed,
  isFileDirty,
  onSaveFile,
  onDiscardFile,
}: WorkspaceFilesTabProps) {
  const [children, setChildren] = useState<Record<string, FsEntry[]>>({});
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState<Set<string>>(new Set());
  const [truncated, setTruncated] = useState<Record<string, boolean>>({});
  const [rootError, setRootError] = useState("");
  const [rootLoading, setRootLoading] = useState(false);
  const [contextMenu, setContextMenu] = useState<{ path: string; x: number; y: number } | null>(null);
  const [renameTarget, setRenameTarget] = useState<string | null>(null);
  const requestSeq = useRef(0);
  const expandedRef = useRef(expanded);
  expandedRef.current = expanded;
  const workspaceRef = useRef(workspace);
  workspaceRef.current = workspace;

  const loadDir = useCallback(
    async (relPath: string, seq?: number) => {
      const currentWorkspace = workspaceRef.current;
      if (!currentWorkspace) return;
      setLoading((prev) => new Set(prev).add(relPath));
      try {
        const result = await unwrap(api.fsList(currentWorkspace, relPath));
        if (seq !== undefined && seq !== requestSeq.current) return;
        setChildren((prev) => ({ ...prev, [relPath]: result.entries }));
        setTruncated((prev) => ({ ...prev, [relPath]: result.truncated }));
        if (relPath === "") setRootError("");
      } catch (err) {
        if (seq !== undefined && seq !== requestSeq.current) return;
        const message = err instanceof Error ? err.message : String(err);
        if (relPath === "") setRootError(message);
        else onToast("error", message, t("加载目录失败"));
      } finally {
        setLoading((prev) => {
          if (!prev.has(relPath)) return prev;
          const next = new Set(prev);
          next.delete(relPath);
          return next;
        });
      }
    },
    [onToast],
  );

  const refresh = useCallback(
    async (showLoading = false) => {
      const seq = ++requestSeq.current;
      if (showLoading) setRootLoading(true);
      const paths = ["", ...expandedRef.current];
      await Promise.all(paths.map((relPath) => loadDir(relPath, seq)));
      if (seq === requestSeq.current) setRootLoading(false);
    },
    [loadDir],
  );

  useEffect(() => {
    setChildren({});
    setExpanded(new Set());
    setTruncated({});
    setRootError("");
    if (!workspace) return;
    void refresh(true);
    // workspace change resets the tree; refresh reads workspaceRef
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspace]);

  useEffect(() => {
    if (!active || !workspace) return;
    void refresh();
    const offChanged = api.onFsChanged((payload) => {
      if (payload.workspace.replace(/\\/g, "/").toLowerCase() === workspace.replace(/\\/g, "/").toLowerCase()) {
        void refresh();
      }
    });
    void api.fsWatchStart(workspace).catch(() => undefined);
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    return () => {
      offChanged();
      window.removeEventListener("focus", onFocus);
      void api.fsWatchStop(workspace).catch(() => undefined);
    };
  }, [active, workspace, refresh]);

  useEffect(() => {
    if (active && fsRevision > 0) void refresh();
  }, [fsRevision, active, refresh]);

  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    window.addEventListener("click", close);
    window.addEventListener("contextmenu", close);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("contextmenu", close);
    };
  }, [contextMenu]);

  const toggleDir = useCallback(
    (path: string) => {
      setExpanded((prev) => {
        const next = new Set(prev);
        if (next.has(path)) {
          next.delete(path);
        } else {
          next.add(path);
          if (!children[path]) void loadDir(path);
        }
        return next;
      });
    },
    [children, loadDir],
  );

  const rootEntries = children[""] ?? [];
  const renderLevel = (parent: string, depth: number) => {
    const entries = children[parent] ?? [];
    if (loading.has(parent) && entries.length === 0) {
      return <div className="rp-tree-note" style={{ paddingLeft: 12 + depth * 14 }}>{t("加载中…")}</div>;
    }
    if (entries.length === 0) {
      return <div className="rp-tree-note" style={{ paddingLeft: 12 + depth * 14 }}>{t("空目录")}</div>;
    }
    return (
      <>
        {entries.map((entry) => {
          const isDir = entry.kind === "dir";
          const isExpanded = expanded.has(entry.path);
          return (
            <div key={entry.path} role="treeitem" aria-expanded={isDir ? isExpanded : undefined}>
              <button
                type="button"
                className="rp-tree-row"
                style={{ paddingLeft: 8 + depth * 14 }}
                onClick={() => (isDir ? toggleDir(entry.path) : onOpenFile(entry.path))}
                onContextMenu={(event) => {
                  if (isDir) return;
                  event.preventDefault();
                  event.stopPropagation();
                  const zoom = effectiveZoom(event.currentTarget);
                  setContextMenu({ path: entry.path, x: event.clientX / zoom, y: event.clientY / zoom });
                }}
                title={entry.path}
              >
                {isDir ? (
                  isExpanded ? (
                    <ChevronDown size={13} className="rp-tree-chevron" />
                  ) : (
                    <ChevronRight size={13} className="rp-tree-chevron" />
                  )
                ) : (
                  <span className="rp-tree-chevron" />
                )}
                <span className={`rp-tree-icon${entry.ext ? ` ext-${entry.ext.replace(/^\./, "")}` : ""}`}>
                  {iconForEntry(entry, isExpanded)}
                </span>
                <span className="rp-tree-name">{entry.name}</span>
              </button>
              {isDir && isExpanded && (
                <div role="group">{renderLevel(entry.path, depth + 1)}</div>
              )}
            </div>
          );
        })}
        {truncated[parent] && (
          <div className="rp-tree-note" style={{ paddingLeft: 12 + depth * 14 }}>
            {t("目录条目过多，已截断显示")}</div>
        )}
      </>
    );
  };

  const rootNote = useMemo(() => {
    if (!workspace) return t("请选择工作区");
    if (rootError) return t("无法加载工作区：{rootError}", { rootError: rootError });
    if (rootLoading && rootEntries.length === 0) return t("正在加载文件树…");
    if (!rootLoading && rootEntries.length === 0) return t("当前工作区没有文件");
    return "";
  }, [workspace, rootError, rootLoading, rootEntries.length]);

  return (
    <div className="rp-files">
      {renameTarget && (
        <RenameDialog
          workspace={workspace}
          path={renameTarget}
          dirty={isFileDirty(renameTarget)}
          onSave={() => onSaveFile(renameTarget)}
          onDiscard={() => onDiscardFile(renameTarget)}
          onPathRenamed={onPathRenamed}
          onClose={() => setRenameTarget(null)}
          onToast={onToast}
        />
      )}
      {contextMenu && (
        <div
          className="rp-tree-context"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onClick={(event) => event.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => {
              setRenameTarget(contextMenu.path);
              setContextMenu(null);
            }}
          >
            {t("重命名")}
          </button>
        </div>
      )}
      <div className="rp-toolbar">
        <span className="rp-toolbar-title" title={workspace}>
          {t("工作空间")}</span>
        <button type="button" className="rp-icon-btn" title={t("刷新")} onClick={() => void refresh(true)}>
          <RefreshCw size={14} />
        </button>
      </div>
      <div className="rp-tree" role="tree" aria-label={t("工作空间文件")}>
        {rootNote ? <div className="rp-tree-note">{rootNote}</div> : renderLevel("", 0)}
      </div>
    </div>
  );
}
