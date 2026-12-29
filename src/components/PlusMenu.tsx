import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen,
  Bot,
  ChevronRight,
  FolderOpen,
  LayoutGrid,
  Link2,
  Paperclip,
  Plus,
  Scissors,
  Search,
  Settings,
  Sparkles,
  Upload,
  X,
} from "lucide-react";
import { api, unwrap } from "../bridge";
import type { AgentAssets, SlashCommand, Toast } from "../types";

export interface InputAttachment {
  kind: "image" | "text";
  name: string;
  mimeType?: string;
  data?: string;
  content?: string;
}

interface PlusMenuProps {
  commands: SlashCommand[];
  assets: AgentAssets | null;
  askMode: boolean;
  onToggleAsk: (enabled: boolean) => void;
  onAddAttachment: (item: InputAttachment) => void;
  onInsertText: (text: string) => void;
  onOpenLibrary: () => void;
  onOpenSkillsView: () => void;
  onToast: (kind: Toast["kind"], message: string, title?: string) => void;
  buttonClassName?: string;
}

const TAG_COLORS = ["#3F6AD8", "#3D8F5B", "#C26A3D", "#7A5AC8", "#B8506A", "#2F8F9D", "#8A6D3B"];

function tagColor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) | 0;
  return TAG_COLORS[Math.abs(hash) % TAG_COLORS.length];
}

export function PlusMenu({
  commands,
  assets,
  askMode,
  onToggleAsk,
  onAddAttachment,
  onInsertText,
  onOpenLibrary,
  onOpenSkillsView,
  onToast,
  buttonClassName = "nt-icon-btn",
}: PlusMenuProps) {
  const [open, setOpen] = useState(false);
  const [sub, setSub] = useState<"none" | "files" | "mode" | "experts" | "skills" | "connectors">("none");
  const [skillQuery, setSkillQuery] = useState("");
  const [expertQuery, setExpertQuery] = useState("");
  const [connectorQuery, setConnectorQuery] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);

  const skillCommands = useMemo(() => {
    const q = skillQuery.trim().toLowerCase();
    const list = commands.filter(
      (c) => c.source === "skill" || c.source === "custom" || c.source === "extension" || c.source === "mcp_prompt",
    );
    const base = list.length > 0 ? list : commands;
    if (!q) return base.slice(0, 40);
    return base
      .filter((c) => c.name.toLowerCase().includes(q) || (c.description ?? "").toLowerCase().includes(q))
      .slice(0, 40);
  }, [commands, skillQuery]);

  const filteredAgents = useMemo(() => {
    const list = assets?.agents ?? [];
    const q = expertQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter((a) => a.name.toLowerCase().includes(q) || (a.description ?? "").toLowerCase().includes(q));
  }, [assets?.agents, expertQuery]);

  const filteredConnectors = useMemo(() => {
    const list = assets?.mcpServers ?? [];
    const q = connectorQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter((c) => c.name.toLowerCase().includes(q) || (c.detail ?? "").toLowerCase().includes(q));
  }, [assets?.mcpServers, connectorQuery]);

  const close = useCallback(() => {
    setOpen(false);
    setSub("none");
  }, []);

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) close();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, close]);

  const pickFiles = useCallback(async () => {
    close();
    try {
      const result = await unwrap(api.pickFiles());
      for (const item of result.items) {
        if (item.kind === "image" && item.data) {
          onAddAttachment({ kind: "image", name: item.name, mimeType: item.mimeType ?? "image/png", data: item.data });
        } else if (item.kind === "text" && typeof item.content === "string") {
          onAddAttachment({ kind: "text", name: item.name, content: item.content });
        }
      }
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : String(err), "添加文件失败");
    }
  }, [close, onAddAttachment, onToast]);

  const captureScreen = useCallback(async () => {
    close();
    try {
      const shot = await unwrap(api.captureScreen());
      onAddAttachment({ kind: "image", name: shot.name, mimeType: shot.mimeType, data: shot.data });
      onToast("success", "已截取当前屏幕并添加到输入框");
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : String(err), "截图失败");
    }
  }, [close, onAddAttachment, onToast]);

  const openSkillsDir = async () => {
    close();
    try {
      await unwrap(api.openAgentSubdir("skills"));
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : String(err));
    }
  };

  const openAgentsDir = async () => {
    close();
    try {
      await unwrap(api.openAgentSubdir("agents"));
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="nt-plus-wrap" ref={rootRef}>
      <button
        type="button"
        className={`${buttonClassName} ${open ? "is-active" : ""}`}
        title="可添加文件、专家、技能、连接器"
        onClick={() => {
          if (open) close();
          else {
            setOpen(true);
            setSub("none");
          }
        }}
      >
        {open ? <X size={18} /> : <Plus size={18} />}
      </button>

      {open && (
        <div className="nt-plus-menu">
          <div className="nt-menu-rowwrap">
            <button
              type="button"
              className={`nt-menu-row ${sub === "files" ? "is-active" : ""}`}
              onClick={() => setSub("files")}
              onMouseEnter={() => setSub("files")}
            >
              <Paperclip size={16} />
              <span className="nt-menu-row-label">添加文件</span>
              <ChevronRight size={14} className="nt-menu-arrow" />
            </button>
            {sub === "files" && (
              <div className="nt-submenu nt-submenu-files">
                <button type="button" className="nt-menu-row" onClick={() => void pickFiles()}>
                  <Upload size={15} />
                  <span className="nt-menu-row-label">本地文件</span>
                </button>
                <button
                  type="button"
                  className="nt-menu-row"
                  onClick={() => {
                    close();
                    onOpenLibrary();
                  }}
                >
                  <BookOpen size={15} />
                  <span className="nt-menu-row-label">资料库</span>
                </button>
                <div className="nt-menu-divider" />
                <button
                  type="button"
                  className="nt-menu-row"
                  onClick={() => setSub("skills")}
                  onMouseEnter={() => setSub("skills")}
                >
                  <Sparkles size={15} />
                  <span className="nt-menu-row-label">技能</span>
                  <ChevronRight size={14} className="nt-menu-arrow" />
                </button>
                <button
                  type="button"
                  className="nt-menu-row"
                  onClick={() => setSub("connectors")}
                  onMouseEnter={() => setSub("connectors")}
                >
                  <Link2 size={15} />
                  <span className="nt-menu-row-label">连接器</span>
                  <ChevronRight size={14} className="nt-menu-arrow" />
                </button>
              </div>
            )}
          </div>

          <button type="button" className="nt-menu-row" onClick={() => void captureScreen()}>
            <Scissors size={16} />
            <span className="nt-menu-row-label">截图提问</span>
          </button>

          <div className="nt-menu-divider" />

          <div className="nt-menu-rowwrap">
            <button
              type="button"
              className={`nt-menu-row ${sub === "mode" ? "is-active" : ""}`}
              onClick={() => setSub("mode")}
              onMouseEnter={() => setSub("mode")}
            >
              <LayoutGrid size={16} />
              <span className="nt-menu-row-label">模式</span>
              <ChevronRight size={14} className="nt-menu-arrow" />
            </button>
            {sub === "mode" && (
              <div className="nt-submenu nt-submenu-mode">
                <div className="nt-mode-desc">
                  {askMode
                    ? "当前为问答模式，适合问问题，找思路，无法做执行。"
                    : "当前为默认模式，可高效执行并完成任务。"}
                </div>
                <div className="nt-menu-divider" />
                <div className="nt-mode-row">
                  <span className="nt-mode-label">
                    仅问答 <em>Ask</em>
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={askMode}
                    className={`nt-switch ${askMode ? "is-on" : ""}`}
                    onClick={() => onToggleAsk(!askMode)}
                  >
                    <span className="nt-switch-knob" />
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="nt-menu-rowwrap">
            <button
              type="button"
              className={`nt-menu-row ${sub === "experts" ? "is-active" : ""}`}
              onClick={() => setSub("experts")}
              onMouseEnter={() => setSub("experts")}
            >
              <Bot size={16} />
              <span className="nt-menu-row-label">专家</span>
              <ChevronRight size={14} className="nt-menu-arrow" />
            </button>
            {sub === "experts" && (
              <div className="nt-submenu nt-submenu-experts">
                <div className="nt-sub-search">
                  <Search size={14} />
                  <input
                    autoFocus
                    value={expertQuery}
                    placeholder="搜索专家"
                    onChange={(e) => setExpertQuery(e.target.value)}
                  />
                </div>
                <div className="nt-sub-list">
                  {filteredAgents.map((agent) => (
                    <button
                      type="button"
                      key={agent.name}
                      className="nt-sub-row"
                      title={agent.description || agent.name}
                      onClick={() => {
                        onInsertText(`请使用「${agent.name}」专家来完成以下任务：\n`);
                        close();
                      }}
                    >
                      <span className="nt-sub-icon" style={{ background: tagColor(agent.name) }}>
                        {agent.name.slice(0, 1).toUpperCase()}
                      </span>
                      <span className="nt-sub-name">{agent.name}</span>
                    </button>
                  ))}
                  {filteredAgents.length === 0 && (
                    <div className="nt-sub-empty">{expertQuery ? "未找到专家" : "暂无可用专家"}</div>
                  )}
                </div>
                <div className="nt-sub-foot">
                  <button type="button" className="nt-menu-row" onClick={() => void openAgentsDir()}>
                    <FolderOpen size={15} />
                    <span className="nt-menu-row-label">管理专家</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="nt-menu-rowwrap">
            <button
              type="button"
              className={`nt-menu-row ${sub === "skills" ? "is-active" : ""}`}
              onClick={() => setSub("skills")}
              onMouseEnter={() => setSub("skills")}
            >
              <Sparkles size={16} />
              <span className="nt-menu-row-label">技能</span>
              <ChevronRight size={14} className="nt-menu-arrow" />
            </button>
            {sub === "skills" && (
              <div className="nt-submenu nt-submenu-skills">
                <div className="nt-sub-search">
                  <Search size={14} />
                  <input
                    autoFocus
                    value={skillQuery}
                    placeholder="搜索技能"
                    onChange={(e) => setSkillQuery(e.target.value)}
                  />
                </div>
                <div className="nt-sub-list">
                  {skillCommands.map((cmd) => (
                    <button
                      type="button"
                      key={cmd.name}
                      className="nt-sub-row nt-skill-row"
                      onClick={() => {
                        onInsertText(`/${cmd.name} `);
                        close();
                      }}
                    >
                      <span className="nt-sub-icon" style={{ background: tagColor(cmd.name) }}>
                        {cmd.name.slice(0, 1).toUpperCase()}
                      </span>
                      <span className="nt-skill-text">
                        <span className="nt-sub-name">{cmd.name.replace(/^skill:/, "")}</span>
                        <span className="nt-sub-desc">{cmd.description || "斜杠指令"}</span>
                      </span>
                    </button>
                  ))}
                  {skillCommands.length === 0 && (
                    <div className="nt-sub-empty">{skillQuery ? "未找到技能" : "暂无可用技能"}</div>
                  )}
                </div>
                <div className="nt-sub-foot">
                  <button type="button" className="nt-menu-row" onClick={() => void openSkillsDir()}>
                    <Upload size={15} />
                    <span className="nt-menu-row-label">从本地添加技能</span>
                  </button>
                  <button
                    type="button"
                    className="nt-menu-row"
                    onClick={() => {
                      close();
                      onOpenSkillsView();
                    }}
                  >
                    <Settings size={15} />
                    <span className="nt-menu-row-label">管理技能</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="nt-menu-rowwrap">
            <button
              type="button"
              className={`nt-menu-row ${sub === "connectors" ? "is-active" : ""}`}
              onClick={() => setSub("connectors")}
              onMouseEnter={() => setSub("connectors")}
            >
              <Link2 size={16} />
              <span className="nt-menu-row-label">连接器</span>
              <ChevronRight size={14} className="nt-menu-arrow" />
            </button>
            {sub === "connectors" && (
              <div className="nt-submenu nt-submenu-connectors">
                <div className="nt-sub-search">
                  <Search size={14} />
                  <input
                    autoFocus
                    value={connectorQuery}
                    placeholder="搜索连接器"
                    onChange={(e) => setConnectorQuery(e.target.value)}
                  />
                </div>
                <div className="nt-sub-list">
                  {filteredConnectors.map((server) => (
                    <div className="nt-sub-row nt-connector-row" key={server.name}>
                      <span className="nt-sub-icon" style={{ background: "#5E6F64" }}>
                        <Link2 size={13} />
                      </span>
                      <span className="nt-skill-text">
                        <span className="nt-sub-name">{server.name}</span>
                        {server.detail && <span className="nt-sub-desc">{server.detail}</span>}
                      </span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={true}
                        className="nt-switch is-on"
                        title="MCP 连接器在 mcp.json 中管理"
                        onClick={() => onToast("info", "MCP 连接器请在 agent 目录的 mcp.json 中配置，重启内核后生效")}
                      >
                        <span className="nt-switch-knob" />
                      </button>
                    </div>
                  ))}
                  {filteredConnectors.length === 0 && (
                    <div className="nt-sub-empty">{connectorQuery ? "未找到连接器" : "暂无可用连接器"}</div>
                  )}
                </div>
                <div className="nt-sub-foot">
                  <button
                    type="button"
                    className="nt-menu-row"
                    onClick={() => {
                      close();
                      onOpenSkillsView();
                    }}
                  >
                    <Settings size={15} />
                    <span className="nt-menu-row-label">管理连接器</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
