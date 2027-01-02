import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import {
  File,
  FileCode,
  FileDiff,
  Folder,
  Globe,
  History,
  Image as ImageIcon,
  Maximize2,
  MessageSquareDashed,
  Minimize2,
  Plus,
  SquareTerminal,
  X,
} from "lucide-react";
import { api, unwrap } from "../bridge";
import {
  clampPanelWidth,
  clearEditorDraft,
  createTabId,
  loadPanelState,
  readEditorDraft,
  savePanelState,
  tabLabel,
  writeEditorDraft,
  type RightTab,
} from "../lib/rightPanel";
import { promptDialog } from "../lib/confirm";
import type { ImagePreviewInput, Toast } from "../types";
import { BrowserTab } from "./right-panel/BrowserTab";
import { ChangesTab } from "./right-panel/ChangesTab";
import { FilePreviewTab, type FileTabActions } from "./right-panel/FilePreviewTab";
import { FileVersionsTab } from "./right-panel/FileVersionsTab";
import { ImagePreviewTab } from "./right-panel/ImagePreviewTab";
import { NewTabPage, type NewTabAction } from "./right-panel/NewTabPage";
import { TempChatTab } from "./right-panel/TempChatTab";
import { TerminalTab } from "./right-panel/TerminalTab";
import { WorkspaceFilesTab } from "./right-panel/WorkspaceFilesTab";
import { t } from "../lib/i18n";

interface PanelImageRequest {
  id: number;
  workspace: string;
  image: ImagePreviewInput;
}

interface RightPanelProps {
  workspace: string;
  open: boolean;
  visible: boolean;
  width: number;
  sessionId: string | null;
  kernelReady: boolean;
  fsRevision: number;
  imageRequest: PanelImageRequest | null;
  openFileRequest?: { path: string; nonce: number } | null;
  versionsRequest?: { path: string; nonce: number } | null;
  sessionBusy?: boolean;
  onClose: () => void;
  onWidthChange: (width: number) => void;
  onToast: (kind: Toast["kind"], message: string, title?: string) => void;
}

function tabIcon(tab: RightTab) {
  switch (tab.kind) {
    case "newTab":
      return <File size={14} />;
    case "files":
      return <Folder size={14} />;
    case "changes":
      return <FileDiff size={14} />;
    case "file":
      return <FileCode size={14} />;
    case "versions":
      return <History size={14} />;
    case "image":
      return <ImageIcon size={14} />;
    case "browser":
      return <Globe size={14} />;
    case "terminal":
      return <SquareTerminal size={14} />;
    case "tempChat":
      return <MessageSquareDashed size={14} />;
  }
}

type PendingTabAction =
  | { kind: "activate"; tabId: string }
  | { kind: "close"; tabId: string }
  | { kind: "closeOthers"; tabId: string }
  | { kind: "closeToRight"; tabId: string }
  | { kind: "run"; run: () => void };

interface PendingDirtyConfirm {
  paths: string[];
  action: PendingTabAction;
}

interface PanelWorkspaceProps {
  workspace: string;
  active: boolean;
  open: boolean;
  width: number;
  sessionId: string | null;
  kernelReady: boolean;
  fsRevision: number;
  imageRequest: PanelImageRequest | null;
  openFileRequest?: { path: string; nonce: number } | null;
  versionsRequest?: { path: string; nonce: number } | null;
  sessionBusy?: boolean;
  onClose: () => void;
  onToast: (kind: Toast["kind"], message: string, title?: string) => void;
}

function PanelWorkspace({
  workspace,
  active,
  open,
  width,
  sessionId,
  kernelReady,
  fsRevision,
  imageRequest,
  openFileRequest,
  versionsRequest,
  sessionBusy,
  onClose,
  onToast,
}: PanelWorkspaceProps) {
  const [initialState] = useState(() => loadPanelState(workspace));
  const [tabs, setTabs] = useState<RightTab[]>(initialState.tabs);
  const [activeTabId, setActiveTabId] = useState<string | null>(initialState.activeTabId);
  const [hasGit, setHasGit] = useState<boolean | null>(null);
  const [maximized, setMaximized] = useState(false);
  const [contextTabId, setContextTabId] = useState<string | null>(null);
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;
  const activeTabIdRef = useRef(activeTabId);
  activeTabIdRef.current = activeTabId;
  const prevSessionRef = useRef<string | null>(null);
  const handledImageRequestRef = useRef(0);
  const [dirtyPaths, setDirtyPaths] = useState<Set<string>>(() => new Set());
  const dirtyPathsRef = useRef(dirtyPaths);
  dirtyPathsRef.current = dirtyPaths;
  const fileActionsRef = useRef(new Map<string, FileTabActions>());
  const [treeRevision, setTreeRevision] = useState(0);
  const [pendingConfirm, setPendingConfirm] = useState<PendingDirtyConfirm | null>(null);

  const handleDirtyChange = useCallback((filePath: string, dirty: boolean) => {
    setDirtyPaths((prev) => {
      if (dirty === prev.has(filePath)) return prev;
      const next = new Set(prev);
      if (dirty) next.add(filePath);
      else next.delete(filePath);
      return next;
    });
  }, []);

  const registerFileActions = useCallback((filePath: string, actions: FileTabActions | null) => {
    if (actions) fileActionsRef.current.set(filePath, actions);
    else fileActionsRef.current.delete(filePath);
  }, []);

  const isFileDirty = useCallback((filePath: string) => dirtyPathsRef.current.has(filePath), []);

  const saveFile = useCallback(async (filePath: string) => {
    const actions = fileActionsRef.current.get(filePath);
    if (!actions) return true;
    return actions.save();
  }, []);

  const discardFile = useCallback((filePath: string) => {
    fileActionsRef.current.get(filePath)?.discard();
  }, []);

  const runWithDirtyGuard = useCallback((run: () => void) => {
    const activeTab = tabsRef.current.find((tab) => tab.id === activeTabIdRef.current);
    if (activeTab && activeTab.kind === "file" && dirtyPathsRef.current.has(activeTab.path)) {
      setPendingConfirm({ paths: [activeTab.path], action: { kind: "run", run } });
      return;
    }
    run();
  }, []);

  const handlePathRenamed = useCallback(
    (from: string, to: string) => {
      setTabs((current) =>
        current.map((tab) =>
          (tab.kind === "file" || tab.kind === "versions") && tab.path === from ? { ...tab, path: to } : tab,
        ),
      );
      setDirtyPaths((prev) => {
        if (!prev.has(from)) return prev;
        const next = new Set(prev);
        next.delete(from);
        next.add(to);
        return next;
      });
      const oldDraft = readEditorDraft(workspace, from);
      if (oldDraft !== null) {
        writeEditorDraft(workspace, to, oldDraft);
        clearEditorDraft(workspace, from);
      }
      setTreeRevision((value) => value + 1);
    },
    [workspace],
  );

  useEffect(() => {
    savePanelState(workspace, tabs, activeTabId);
  }, [workspace, tabs, activeTabId]);

  useEffect(() => {
    if (open && tabs.length === 0) {
      const id = createTabId();
      setTabs([{ id, kind: "newTab" }]);
      setActiveTabId(id);
    }
  }, [open, tabs.length]);

  useEffect(() => {
    if (!active || !workspace) return;
    let canceled = false;
    unwrap(api.gitInfo(workspace))
      .then((info) => {
        if (!canceled) setHasGit(info.isGit);
      })
      .catch(() => {
        if (!canceled) setHasGit(false);
      });
    return () => {
      canceled = true;
    };
  }, [active, workspace, fsRevision]);

  useEffect(() => {
    if (!sessionId) return;
    const previous = prevSessionRef.current;
    prevSessionRef.current = sessionId;
    const current = tabsRef.current;
    const stale = current.filter(
      (tab): tab is Extract<RightTab, { kind: "tempChat" }> =>
        tab.kind === "tempChat" && tab.sessionId !== sessionId,
    );
    if (stale.length === 0) return;
    for (const tab of stale) {
      if (tab.recordId) {
        void api.kernelCommand(workspace, { type: "btw_cancel", recordId: tab.recordId }).catch(() => undefined);
      }
    }
    if (previous && previous !== sessionId) {
      onToast("info", t("主会话已切换，已关闭临时对话"), t("临时对话"));
    }
    const staleIds = new Set(stale.map((tab) => tab.id));
    const remaining = current.filter((tab) => !staleIds.has(tab.id));
    setTabs(remaining);
    if (activeTabIdRef.current && staleIds.has(activeTabIdRef.current)) {
      setActiveTabId(remaining[0]?.id ?? null);
    }
  }, [sessionId, workspace, onToast]);

  const updateTab = useCallback((id: string, patch: Partial<RightTab>) => {
    setTabs((current) =>
      current.map((tab) => (tab.id === id ? ({ ...tab, ...patch } as RightTab) : tab)),
    );
  }, []);

  const activateTab = useCallback((id: string) => {
    const activeTab = tabsRef.current.find((tab) => tab.id === activeTabIdRef.current);
    if (activeTab && activeTab.kind === "file" && activeTab.id !== id && dirtyPathsRef.current.has(activeTab.path)) {
      setPendingConfirm({ paths: [activeTab.path], action: { kind: "activate", tabId: id } });
      return;
    }
    setActiveTabId(id);
  }, []);

  const performCloseTab = useCallback(
    (id: string) => {
      const tab = tabsRef.current.find((item) => item.id === id);
      if (!tab) return;
      if (tab.kind === "terminal") {
        void api.terminalKill(tab.termId).catch(() => undefined);
      } else if (tab.kind === "tempChat" && tab.recordId) {
        void api.kernelCommand(workspace, { type: "btw_cancel", recordId: tab.recordId }).catch(() => undefined);
      }
      const remaining = tabsRef.current.filter((item) => item.id !== id);
      if (remaining.length === 0) {
        setTabs([]);
        setActiveTabId(null);
        onClose();
        return;
      }
      setTabs(remaining);
      if (activeTabIdRef.current === id) {
        const index = tabsRef.current.findIndex((item) => item.id === id);
        const next = remaining[Math.min(index, remaining.length - 1)];
        setActiveTabId(next?.id ?? null);
      }
    },
    [workspace, onClose],
  );

  const closeTab = useCallback(
    (id: string) => {
      const tab = tabsRef.current.find((item) => item.id === id);
      if (!tab) return;
      if (tab.kind === "file" && dirtyPathsRef.current.has(tab.path)) {
        setPendingConfirm({ paths: [tab.path], action: { kind: "close", tabId: id } });
        return;
      }
      performCloseTab(id);
    },
    [performCloseTab],
  );

  const performOpenResource = useCallback((tab: RightTab) => {
    const current = tabsRef.current;
    const activeId = activeTabIdRef.current;
    const activeTab = current.find((item) => item.id === activeId);
    if (activeTab?.kind === "newTab") {
      setTabs(current.map((item) => (item.id === activeTab.id ? tab : item)));
      setActiveTabId(tab.id);
      return;
    }
    setTabs([...current, tab]);
    setActiveTabId(tab.id);
  }, []);

  const openResource = useCallback(
    (tab: RightTab) => {
      runWithDirtyGuard(() => performOpenResource(tab));
    },
    [performOpenResource, runWithDirtyGuard],
  );

  const openNewTab = useCallback(() => {
    runWithDirtyGuard(() => {
      const id = createTabId();
      setTabs((current) => [...current, { id, kind: "newTab" }]);
      setActiveTabId(id);
    });
  }, [runWithDirtyGuard]);

  const openSingleton = useCallback(
    (kind: "files" | "changes") => {
      const existing = tabsRef.current.find((tab) => tab.kind === kind);
      if (existing) {
        runWithDirtyGuard(() => {
          const activeTab = tabsRef.current.find((tab) => tab.id === activeTabIdRef.current);
          if (activeTab?.kind === "newTab") {
            setTabs(tabsRef.current.filter((tab) => tab.id !== activeTab.id));
          }
          setActiveTabId(existing.id);
        });
        return;
      }
      openResource(
        kind === "files"
          ? { id: createTabId(), kind: "files", expanded: [] }
          : { id: createTabId(), kind: "changes" },
      );
    },
    [openResource, runWithDirtyGuard],
  );

  const openFile = useCallback(
    (path: string) => {
      const existing = tabsRef.current.find((tab) => tab.kind === "file" && tab.path === path);
      if (existing) {
        activateTab(existing.id);
        return;
      }
      openResource({ id: createTabId(), kind: "file", path });
    },
    [activateTab, openResource],
  );

  const openImage = useCallback(
    (image: ImagePreviewInput) => {
      const existing = tabsRef.current.find(
        (tab) =>
          tab.kind === "image" &&
          (image.path ? tab.path === image.path : tab.src === image.src && tab.name === image.name),
      );
      if (existing && existing.kind === "image") {
        if (existing.src !== image.src || existing.name !== image.name || (image.path && existing.path !== image.path)) {
          setTabs((current) =>
            current.map((tab) =>
              tab.id === existing.id && tab.kind === "image"
                ? {
                    ...tab,
                    src: image.src,
                    name: image.name,
                    ...(image.path ? { path: image.path } : {}),
                  }
                : tab,
            ),
          );
        }
        activateTab(existing.id);
        return;
      }
      openResource({
        id: createTabId(),
        kind: "image",
        src: image.src,
        name: image.name,
        ...(image.path ? { path: image.path } : {}),
      });
    },
    [activateTab, openResource],
  );

  useEffect(() => {
    if (!imageRequest || imageRequest.id === handledImageRequestRef.current) return;
    handledImageRequestRef.current = imageRequest.id;
    openImage(imageRequest.image);
  }, [imageRequest, openImage]);

  const handledOpenFileRequestRef = useRef<number | null>(null);
  useEffect(() => {
    if (!active || !openFileRequest) return;
    if (handledOpenFileRequestRef.current === openFileRequest.nonce) return;
    handledOpenFileRequestRef.current = openFileRequest.nonce;
    openFile(openFileRequest.path);
  }, [active, openFileRequest, openFile]);

  const openVersions = useCallback(
    (versionsPath: string) => {
      const existing = tabsRef.current.find((tab) => tab.kind === "versions" && tab.path === versionsPath);
      if (existing) {
        runWithDirtyGuard(() => {
          const activeTab = tabsRef.current.find((tab) => tab.id === activeTabIdRef.current);
          if (activeTab?.kind === "newTab") {
            setTabs(tabsRef.current.filter((tab) => tab.id !== activeTab.id));
          }
          setActiveTabId(existing.id);
        });
        return;
      }
      const current = tabsRef.current;
      const activeId = activeTabIdRef.current;
      const activeTab = current.find((item) => item.id === activeId);
      const tab: RightTab = { id: createTabId(), kind: "versions", path: versionsPath };
      if (activeTab?.kind === "newTab") {
        setTabs(current.map((item) => (item.id === activeTab.id ? tab : item)));
        setActiveTabId(tab.id);
        return;
      }
      setTabs([...current, tab]);
      setActiveTabId(tab.id);
    },
    [runWithDirtyGuard],
  );

  const handledVersionsRequestRef = useRef<number | null>(null);
  useEffect(() => {
    if (!active || !versionsRequest) return;
    if (handledVersionsRequestRef.current === versionsRequest.nonce) return;
    handledVersionsRequestRef.current = versionsRequest.nonce;
    openVersions(versionsRequest.path);
  }, [active, versionsRequest, openVersions]);

  const handleNewTabAction = useCallback(
    async (action: NewTabAction) => {
      if (action === "browser") {
        openResource({ id: createTabId(), kind: "browser", url: "about:blank", title: t("新标签页") });
        return;
      }
      if (action === "files") {
        openSingleton("files");
        return;
      }
      if (action === "changes") {
        if (!hasGit) {
          onToast("warning", t("当前工作区不是 Git 仓库"), t("文件变更"));
          return;
        }
        openSingleton("changes");
        return;
      }
      if (action === "terminal") {
        try {
          const created = await unwrap(api.terminalCreate(workspace, 80, 24));
          openResource({ id: createTabId(), kind: "terminal", termId: created.id, title: created.title || t("终端") });
        } catch (err) {
          onToast("error", err instanceof Error ? err.message : String(err), t("打开终端失败"));
        }
        return;
      }
      if (action === "tempChat") {
        if (!sessionId || !kernelReady) {
          onToast("warning", t("进入会话并等待内核就绪后才能使用临时对话"), t("临时对话"));
          return;
        }
        openResource({
          id: createTabId(),
          kind: "tempChat",
          recordId: null,
          sessionId,
          title: t("临时对话"),
        });
      }
    },
    [hasGit, kernelReady, onToast, openResource, openSingleton, sessionId, workspace],
  );

  useEffect(() => {
    if (!active) return;
    const offOpen = api.onBrowserOpenTab((payload) => {
      if (!payload.url) return;
      const tab: RightTab = { id: createTabId(), kind: "browser", url: payload.url, title: t("新标签页") };
      setTabs((current) => [...current, tab]);
      setActiveTabId(tab.id);
    });
    const offNotice = api.onBrowserNotice((notice) => {
      onToast(notice.kind === "download-blocked" ? "warning" : "info", notice.message, t("浏览器"));
    });
    return () => {
      offOpen();
      offNotice();
    };
  }, [active, onToast]);

  useEffect(() => {
    if (!contextTabId) return;
    const close = () => setContextTabId(null);
    window.addEventListener("click", close);
    return () => window.removeEventListener("click", close);
  }, [contextTabId]);

  const performCloseOthers = (id: string) => {
    const kept = tabsRef.current.filter((tab) => tab.id === id);
    for (const tab of tabsRef.current) {
      if (tab.id === id) continue;
      if (tab.kind === "terminal") void api.terminalKill(tab.termId).catch(() => undefined);
      if (tab.kind === "tempChat" && tab.recordId) {
        void api.kernelCommand(workspace, { type: "btw_cancel", recordId: tab.recordId }).catch(() => undefined);
      }
    }
    setTabs(kept);
    setActiveTabId(id);
  };

  const performCloseToRight = (id: string) => {
    const index = tabsRef.current.findIndex((tab) => tab.id === id);
    if (index < 0) return;
    const removed = tabsRef.current.slice(index + 1);
    for (const tab of removed) {
      if (tab.kind === "terminal") void api.terminalKill(tab.termId).catch(() => undefined);
      if (tab.kind === "tempChat" && tab.recordId) {
        void api.kernelCommand(workspace, { type: "btw_cancel", recordId: tab.recordId }).catch(() => undefined);
      }
    }
    if (activeTabIdRef.current && removed.some((tab) => tab.id === activeTabIdRef.current)) {
      setActiveTabId(id);
    }
    setTabs(tabsRef.current.slice(0, index + 1));
  };

  const dirtyPathsIn = (tabsToCheck: RightTab[]) =>
    tabsToCheck
      .filter((tab): tab is Extract<RightTab, { kind: "file" }> => tab.kind === "file" && dirtyPathsRef.current.has(tab.path))
      .map((tab) => tab.path);

  const closeOthers = (id: string) => {
    const dirty = dirtyPathsIn(tabsRef.current.filter((tab) => tab.id !== id));
    if (dirty.length > 0) {
      setPendingConfirm({ paths: dirty, action: { kind: "closeOthers", tabId: id } });
      return;
    }
    performCloseOthers(id);
  };

  const closeToRight = (id: string) => {
    const index = tabsRef.current.findIndex((tab) => tab.id === id);
    if (index < 0) return;
    const dirty = dirtyPathsIn(tabsRef.current.slice(index + 1));
    if (dirty.length > 0) {
      setPendingConfirm({ paths: dirty, action: { kind: "closeToRight", tabId: id } });
      return;
    }
    performCloseToRight(id);
  };

  const runPendingAction = (action: PendingTabAction) => {
    if (action.kind === "activate") setActiveTabId(action.tabId);
    else if (action.kind === "close") performCloseTab(action.tabId);
    else if (action.kind === "closeOthers") performCloseOthers(action.tabId);
    else if (action.kind === "closeToRight") performCloseToRight(action.tabId);
    else action.run();
  };

  const handleConfirmSave = async () => {
    if (!pendingConfirm) return;
    const { paths, action } = pendingConfirm;
    for (const filePath of paths) {
      const actions = fileActionsRef.current.get(filePath);
      if (actions) {
        const saved = await actions.save();
        if (!saved) {
          setPendingConfirm(null);
          return;
        }
      }
    }
    setPendingConfirm(null);
    runPendingAction(action);
  };

  const handleConfirmDiscard = () => {
    if (!pendingConfirm) return;
    const { paths, action } = pendingConfirm;
    for (const filePath of paths) fileActionsRef.current.get(filePath)?.discard();
    setPendingConfirm(null);
    runPendingAction(action);
  };

  const renderPane = (tab: RightTab) => {
    const isActive = active && open && tab.id === activeTabId;
    switch (tab.kind) {
      case "newTab":
        return (
          <NewTabPage
            workspace={workspace}
            hasGit={hasGit === true}
            hasSession={!!sessionId && kernelReady}
            onOpen={(action) => void handleNewTabAction(action)}
          />
        );
      case "files":
        return (
          <WorkspaceFilesTab
            workspace={workspace}
            active={isActive}
            fsRevision={fsRevision + treeRevision}
            onOpenFile={openFile}
            onToast={onToast}
            onPathRenamed={handlePathRenamed}
            isFileDirty={isFileDirty}
            onSaveFile={saveFile}
            onDiscardFile={discardFile}
          />
        );
      case "changes":
        return (
          <ChangesTab
            workspace={workspace}
            active={isActive}
            fsRevision={fsRevision}
            sessionId={sessionId}
            onOpenFile={openFile}
            onToast={onToast}
          />
        );
      case "file":
        return (
          <FilePreviewTab
            workspace={workspace}
            path={tab.path}
            fsRevision={fsRevision}
            onOpenVersions={openVersions}
            onToast={onToast}
            onDirtyChange={handleDirtyChange}
            onRegisterActions={registerFileActions}
            onPathRenamed={handlePathRenamed}
          />
        );
      case "versions":
        return (
          <FileVersionsTab
            workspace={workspace}
            sessionId={sessionId}
            path={tab.path}
            active={isActive}
            fsRevision={fsRevision}
            busy={sessionBusy}
            onToast={onToast}
          />
        );
      case "image":
        return <ImagePreviewTab src={tab.src} name={tab.name} />;
      case "browser":
        return (
          <BrowserTab
            initialUrl={tab.url}
            active={isActive}
            onUpdateTab={(patch) => updateTab(tab.id, patch)}
            onToast={onToast}
          />
        );
      case "terminal":
        return (
          <TerminalTab
            workspace={workspace}
            termId={tab.termId}
            title={tab.title}
            active={isActive}
            onTermChange={(termId, title) => updateTab(tab.id, { termId, title })}
            onToast={onToast}
          />
        );
      case "tempChat":
        return (
          <TempChatTab
            workspace={workspace}
            sessionId={tab.sessionId}
            recordId={tab.recordId}
            kernelReady={kernelReady}
            onUpdateTab={(patch) => updateTab(tab.id, patch)}
            onToast={onToast}
          />
        );
    }
  };

  const style = active && open ? { width: maximized ? undefined : width } : undefined;

  return (
    <div
      className={`rp-panel${maximized && active && open ? " is-maximized" : ""}`}
      style={style}
      hidden={!active || !open}
    >
      <div className="rp-tabbar">
        <div className="rp-tabs" role="tablist">
          {tabs.map((tab) => (
            <div
              key={tab.id}
              className={`rp-tab${tab.id === activeTabId ? " is-active" : ""}`}
              role="tab"
              aria-selected={tab.id === activeTabId}
              tabIndex={0}
              title={tabLabel(tab)}
              onClick={(event) => {
                event.currentTarget.scrollIntoView?.({ block: "nearest", inline: "nearest" });
                activateTab(tab.id);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  activateTab(tab.id);
                }
              }}
              onAuxClick={(event) => {
                if (event.button === 1) {
                  event.preventDefault();
                  closeTab(tab.id);
                }
              }}
              onContextMenu={(event) => {
                event.preventDefault();
                setContextTabId(tab.id);
              }}
              onDoubleClick={() => {
                if (tab.kind === "terminal" || tab.kind === "tempChat") {
                  void promptDialog({
                    title: t("重命名标签页"),
                    initialValue: tab.title,
                    confirmLabel: t("重命名"),
                  }).then((next) => {
                    if (next?.trim()) updateTab(tab.id, { title: next.trim() });
                  });
                }
              }}
            >
              <span className="rp-tab-icon">{tabIcon(tab)}</span>
              <span className="rp-tab-title">{tabLabel(tab)}</span>
              <button
                type="button"
                className="rp-tab-close"
                title={t("关闭标签页")}
                onClick={(event) => {
                  event.stopPropagation();
                  closeTab(tab.id);
                }}
              >
                <X size={13} />
              </button>
            </div>
          ))}
        </div>
        <div className="rp-tabbar-actions">
          <button
            type="button"
            className="rp-icon-btn"
            title={t("新标签页")}
            onClick={openNewTab}
          >
            <Plus size={16} />
          </button>
          <button
            type="button"
            className="rp-icon-btn"
            title={maximized ? t("还原面板") : t("最大化面板")}
            onClick={() => setMaximized((value) => !value)}
          >
            {maximized ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
          </button>
          <button type="button" className="rp-icon-btn" title={t("收起右侧面板")} onClick={onClose}>
            <X size={15} />
          </button>
        </div>
      </div>
      {contextTabId && (
        <div
          className="rp-tab-context"
          style={{ left: 12 }}
          onClick={(event) => event.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => {
              closeTab(contextTabId);
              setContextTabId(null);
            }}
          >
            {t("关闭标签页")}</button>
          <button
            type="button"
            onClick={() => {
              closeOthers(contextTabId);
              setContextTabId(null);
            }}
          >
            {t("关闭其他标签页")}</button>
          <button
            type="button"
            onClick={() => {
              closeToRight(contextTabId);
              setContextTabId(null);
            }}
          >
            {t("关闭右侧标签页")}</button>
        </div>
      )}
      {pendingConfirm && (
        <div className="rp-confirm-overlay" role="dialog" aria-modal="true" aria-label={t("未保存的修改")}>
          <div className="rp-confirm-dialog">
            <div className="rp-confirm-title">{t("未保存的修改")}</div>
            <div className="rp-confirm-message">{t("有未保存的修改，是否保存？")}</div>
            <div className="rp-confirm-actions">
              <button type="button" className="rp-btn-primary rp-confirm-save" onClick={() => void handleConfirmSave()}>
                {t("保存")}
              </button>
              <button type="button" className="rp-btn rp-confirm-discard" onClick={handleConfirmDiscard}>
                {t("放弃")}
              </button>
              <button type="button" className="rp-btn rp-confirm-cancel" onClick={() => setPendingConfirm(null)}>
                {t("取消")}
              </button>
            </div>
          </div>
        </div>
      )}
      <div className="rp-panes">
        {tabs.length === 0 && (
          <div className="rp-empty">{t("点击右上角 + 打开新标签页")}</div>
        )}
        {tabs.map((tab) => (
          <div key={tab.id} className="rp-pane" hidden={tab.id !== activeTabId}>
            {renderPane(tab)}
          </div>
        ))}
      </div>
    </div>
  );
}

export function RightPanel({
  workspace,
  open,
  visible,
  width,
  sessionId,
  kernelReady,
  fsRevision,
  imageRequest,
  openFileRequest,
  versionsRequest,
  sessionBusy,
  onClose,
  onWidthChange,
  onToast,
}: RightPanelProps) {
  const [visited, setVisited] = useState<string[]>(() => (workspace ? [workspace] : []));
  const resizingRef = useRef(false);
  const startXRef = useRef(0);
  const startWidthRef = useRef(width);
  const widthRef = useRef(width);
  widthRef.current = width;

  useEffect(() => {
    if (!workspace) return;
    setVisited((current) => (current.includes(workspace) ? current : [...current, workspace]));
  }, [workspace]);

  const onResizeStart = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    resizingRef.current = true;
    startXRef.current = event.clientX;
    startWidthRef.current = widthRef.current;
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onResizeMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!resizingRef.current) return;
    const next = clampPanelWidth(startWidthRef.current + (startXRef.current - event.clientX));
    onWidthChange(next);
  };
  const onResizeEnd = (event: ReactPointerEvent<HTMLDivElement>) => {
    resizingRef.current = false;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      /* ignore */
    }
  };

  const showPanel = open && visible && !!workspace;

  return (
    <div className={`rp-host${showPanel ? "" : " is-hidden"}`} aria-hidden={!showPanel}>
      {showPanel && (
        <div
          className="rp-resizer"
          role="separator"
          aria-orientation="vertical"
          aria-label={t("调整右侧面板宽度")}
          onPointerDown={onResizeStart}
          onPointerMove={onResizeMove}
          onPointerUp={onResizeEnd}
          onPointerCancel={onResizeEnd}
          onDoubleClick={() => onWidthChange(480)}
        />
      )}
      {visited.map((ws) => (
        <PanelWorkspace
          key={ws}
          workspace={ws}
          active={ws === workspace && visible}
          open={open && ws === workspace && visible}
          width={width}
          sessionId={ws === workspace ? sessionId : null}
          kernelReady={ws === workspace ? kernelReady : false}
          fsRevision={ws === workspace ? fsRevision : 0}
          imageRequest={imageRequest && imageRequest.workspace === ws ? imageRequest : null}
          openFileRequest={ws === workspace ? openFileRequest : null}
          versionsRequest={ws === workspace ? versionsRequest : null}
          sessionBusy={ws === workspace ? sessionBusy : false}
          onClose={onClose}
          onToast={onToast}
        />
      ))}
      {!workspace && showPanel && <div className="rp-panel rp-empty">{t("请选择工作区")}</div>}
    </div>
  );
}
