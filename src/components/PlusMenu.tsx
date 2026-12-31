import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Bot,
  ChevronRight,
  LayoutGrid,
  Link2,
  Paperclip,
  Plus,
  Scissors,
  Search,
  Settings,
  Sparkles,
  Upload,
  Wand2,
  X,
} from "lucide-react";
import { api, unwrap } from "../bridge";
import { MAGIC_KEYWORDS } from "../lib/magicKeywords";
import type { CapabilitySnapshot, InputAttachment, SlashCommand, Toast } from "../types";
import { t } from "../lib/i18n";

interface PlusMenuProps {
  commands: SlashCommand[];
  capabilities: CapabilitySnapshot | null;
  askMode: boolean;
  onToggleAsk: (enabled: boolean) => void;
  onAddAttachment: (item: InputAttachment) => void;
  onInsertText: (text: string) => void;
  onInsertMagicKeyword: (word: string) => void;
  onOpenCapabilities: (tab: "skills" | "experts" | "connectors") => void;
  onFocusInput?: () => void;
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
  capabilities,
  askMode,
  onToggleAsk,
  onAddAttachment,
  onInsertText,
  onInsertMagicKeyword,
  onOpenCapabilities,
  onFocusInput,
  onToast,
  buttonClassName = "nt-icon-btn",
}: PlusMenuProps) {
  const [open, setOpen] = useState(false);
  const [sub, setSub] = useState<"none" | "files" | "mode" | "magic" | "experts" | "skills" | "connectors">("none");
  const [capturing, setCapturing] = useState(false);
  const capturingRef = useRef(false);
  const [skillQuery, setSkillQuery] = useState("");
  const [expertQuery, setExpertQuery] = useState("");
  const [connectorQuery, setConnectorQuery] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);

  const skillCommands = useMemo(() => {
    const q = skillQuery.trim().toLowerCase();
    const list = commands.filter(
      (c) => c.source === "skill" || c.source === "custom" || c.source === "extension" || c.source === "mcp_prompt",
    );
    if (!q) return list.slice(0, 40);
    return list
      .filter((c) => c.name.toLowerCase().includes(q) || (c.description ?? "").toLowerCase().includes(q))
      .slice(0, 40);
  }, [commands, skillQuery]);

  const filteredAgents = useMemo(() => {
    const list = (capabilities?.experts ?? []).filter((expert) => expert.enabled);
    const q = expertQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (a) =>
        a.name.toLowerCase().includes(q) ||
        (a.displayName ?? "").toLowerCase().includes(q) ||
        (a.profession ?? "").toLowerCase().includes(q) ||
        a.description.toLowerCase().includes(q),
    );
  }, [capabilities?.experts, expertQuery]);

  const filteredConnectors = useMemo(() => {
    const list = capabilities?.connectors ?? [];
    const q = connectorQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        (c.description ?? "").toLowerCase().includes(q) ||
        (c.command ?? "").toLowerCase().includes(q) ||
        (c.url ?? "").toLowerCase().includes(q),
    );
  }, [capabilities?.connectors, connectorQuery]);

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
      onToast("error", err instanceof Error ? err.message : String(err), t("添加文件失败"));
    }
  }, [close, onAddAttachment, onToast]);

  const captureScreen = useCallback(async () => {
    if (capturingRef.current) return;
    capturingRef.current = true;
    setCapturing(true);
    close();
    try {
      await new Promise<void>((resolve) => setTimeout(resolve, 280));
      const result = await unwrap(api.captureScreenshot());
      if (result.status === "captured") {
        onAddAttachment({ kind: "image", name: result.name, mimeType: result.mimeType, data: result.data });
        onFocusInput?.();
        onToast("success", t("截图已添加到输入框"));
      } else if (result.status === "failed") {
        onToast("error", result.message || t("截图失败，请重试"), t("截图失败"));
      }
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : String(err), t("截图失败"));
    } finally {
      capturingRef.current = false;
      setCapturing(false);
    }
  }, [close, onAddAttachment, onFocusInput, onToast]);

  return (
    <div className="nt-plus-wrap" ref={rootRef}>
      <button
        type="button"
        className={`${buttonClassName} ${open ? "is-active" : ""}`}
        title={t("可添加文件、专家、技能、连接器")}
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
              <span className="nt-menu-row-label">{t("添加文件")}</span>
              <ChevronRight size={14} className="nt-menu-arrow" />
            </button>
            {sub === "files" && (
              <div className="nt-submenu nt-submenu-files">
                <button type="button" className="nt-menu-row" onClick={() => void pickFiles()}>
                  <Upload size={15} />
                  <span className="nt-menu-row-label">{t("本地文件")}</span>
                </button>
                <div className="nt-menu-divider" />
                <button
                  type="button"
                  className="nt-menu-row"
                  onClick={() => setSub("skills")}
                  onMouseEnter={() => setSub("skills")}
                >
                  <Sparkles size={15} />
                  <span className="nt-menu-row-label">{t("技能")}</span>
                  <ChevronRight size={14} className="nt-menu-arrow" />
                </button>
                <button
                  type="button"
                  className="nt-menu-row"
                  onClick={() => setSub("connectors")}
                  onMouseEnter={() => setSub("connectors")}
                >
                  <Link2 size={15} />
                  <span className="nt-menu-row-label">{t("连接器")}</span>
                  <ChevronRight size={14} className="nt-menu-arrow" />
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            className="nt-menu-row"
            disabled={capturing}
            aria-busy={capturing}
            onClick={() => void captureScreen()}
          >
            <Scissors size={16} />
            <span className="nt-menu-row-label">{capturing ? t("截图中…") : t("截图提问")}</span>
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
              <span className="nt-menu-row-label">{t("模式")}</span>
              <ChevronRight size={14} className="nt-menu-arrow" />
            </button>
            {sub === "mode" && (
              <div className="nt-submenu nt-submenu-mode">
                <div className="nt-mode-desc">
                  {askMode
                    ? t("当前为问答模式，适合问问题，找思路，无法做执行。")
                    : t("当前为默认模式，可高效执行并完成任务。")}
                </div>
                <div className="nt-menu-divider" />
                <div className="nt-mode-row">
                  <span className="nt-mode-label">
                    {t("仅问答")}<em>Ask</em>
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
              className={`nt-menu-row ${sub === "magic" ? "is-active" : ""}`}
              onClick={() => setSub("magic")}
              onMouseEnter={() => setSub("magic")}
            >
              <Wand2 size={16} />
              <span className="nt-menu-row-label">{t("魔法词")}</span>
              <ChevronRight size={14} className="nt-menu-arrow" />
            </button>
            {sub === "magic" && (
              <div className="nt-submenu nt-submenu-magic">
                <div className="nt-sub-list">
                  {MAGIC_KEYWORDS.map((keyword) => (
                    <button
                      type="button"
                      key={keyword.word}
                      className="nt-sub-row nt-magic-row"
                      title={keyword.description}
                      onClick={() => {
                        onInsertMagicKeyword(keyword.word);
                        close();
                      }}
                    >
                      <span className="nt-magic-word">{keyword.word}</span>
                      <span className="nt-sub-desc">{keyword.description}</span>
                    </button>
                  ))}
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
              <span className="nt-menu-row-label">{t("专家")}</span>
              <ChevronRight size={14} className="nt-menu-arrow" />
            </button>
            {sub === "experts" && (
              <div className="nt-submenu nt-submenu-experts">
                <div className="nt-sub-search">
                  <Search size={14} />
                  <input
                    autoFocus
                    value={expertQuery}
                    placeholder={t("搜索专家")}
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
                        onInsertText(t("请使用 task 工具调用「{name}」子代理完成以下任务：\n", { name: agent.name }));
                        close();
                      }}
                    >
                      <span className="nt-sub-icon" style={{ background: tagColor(agent.name) }}>
                        {agent.name.slice(0, 1).toUpperCase()}
                      </span>
                      <span className="nt-skill-text">
                        <span className="nt-sub-name">{agent.displayName || agent.name}</span>
                        {(agent.profession || agent.description) && (
                          <span className="nt-sub-desc">{agent.profession || agent.description}</span>
                        )}
                      </span>
                    </button>
                  ))}
                  {filteredAgents.length === 0 && (
                    <div className="nt-sub-empty">{expertQuery ? t("未找到专家") : t("暂无自定义专家")}</div>
                  )}
                </div>
                <div className="nt-sub-foot">
                  <button
                    type="button"
                    className="nt-menu-row"
                    onClick={() => {
                      close();
                      onOpenCapabilities("experts");
                    }}
                  >
                    <Settings size={15} />
                    <span className="nt-menu-row-label">{t("管理专家")}</span>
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
              <span className="nt-menu-row-label">{t("技能")}</span>
              <ChevronRight size={14} className="nt-menu-arrow" />
            </button>
            {sub === "skills" && (
              <div className="nt-submenu nt-submenu-skills">
                <div className="nt-sub-search">
                  <Search size={14} />
                  <input
                    autoFocus
                    value={skillQuery}
                    placeholder={t("搜索技能")}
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
                        <span className="nt-sub-desc">{cmd.description || t("斜杠指令")}</span>
                      </span>
                    </button>
                  ))}
                  {skillCommands.length === 0 && (
                    <div className="nt-sub-empty">{skillQuery ? t("未找到技能") : t("暂无可用技能")}</div>
                  )}
                </div>
                <div className="nt-sub-foot">
                  <button
                    type="button"
                    className="nt-menu-row"
                    onClick={() => {
                      close();
                      onOpenCapabilities("skills");
                    }}
                  >
                    <Settings size={15} />
                    <span className="nt-menu-row-label">{t("管理技能")}</span>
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
              <span className="nt-menu-row-label">{t("连接器")}</span>
              <ChevronRight size={14} className="nt-menu-arrow" />
            </button>
            {sub === "connectors" && (
              <div className="nt-submenu nt-submenu-connectors">
                <div className="nt-sub-search">
                  <Search size={14} />
                  <input
                    autoFocus
                    value={connectorQuery}
                    placeholder={t("搜索连接器")}
                    onChange={(e) => setConnectorQuery(e.target.value)}
                  />
                </div>
                <div className="nt-sub-list">
                  {filteredConnectors.map((server) => (
                    <div className={`nt-sub-row nt-connector-row ${server.enabled ? "" : "is-disabled"}`} key={server.name}>
                      <span className="nt-sub-icon" style={{ background: "var(--wb-bg-control-strong)" }}>
                        <Link2 size={13} />
                      </span>
                      <span className="nt-skill-text">
                        <span className="nt-sub-name">
                          {server.name}
                          {!server.enabled && <span className="nt-sub-tag">{t("未启用")}</span>}
                        </span>
                        <span className="nt-sub-desc">
                          {server.description || server.url || [server.command, ...(server.args ?? [])].filter(Boolean).join(" ")}
                        </span>
                      </span>
                    </div>
                  ))}
                  {filteredConnectors.length === 0 && (
                    <div className="nt-sub-empty">{connectorQuery ? t("未找到连接器") : t("暂无已配置连接器")}</div>
                  )}
                </div>
                <div className="nt-sub-foot">
                  <button
                    type="button"
                    className="nt-menu-row"
                    onClick={() => {
                      close();
                      onOpenCapabilities("connectors");
                    }}
                  >
                    <Settings size={15} />
                    <span className="nt-menu-row-label">{t("管理连接器")}</span>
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
