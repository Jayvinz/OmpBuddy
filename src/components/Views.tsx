import { useMemo, useState } from "react";
import {
  BookOpen,
  Clock3,
  Compass,
  ExternalLink,
  FolderOpen,
  MessageSquare,
  Play,
  RefreshCw,
  Search,
  Sparkles,
} from "lucide-react";
import type { AppInfo, KernelState, SessionInfo, SlashCommand } from "../types";
import { formatRelative } from "../lib/messages";
import { Logo } from "./Logo";

interface BaseViewProps {
  appInfo: AppInfo | null;
  onOpenPath: (path: string) => void;
  onOpenExternal: (url: string) => void;
}

export function AssistantView({
  state,
  onOpenSettings,
  onPromptSuggestion,
}: {
  state: KernelState | null;
  onOpenSettings: (section?: string) => void;
  onPromptSuggestion: (text: string) => void;
}) {
  const todos = state?.todoPhases ?? [];
  return (
    <div className="page-view">
      <header className="page-header">
        <div className="page-title">助理 <span className="beta-badge">BETA</span></div>
      </header>
      <div className="page-body">
        <div className="info-card">
          <div className="info-card-head">
            <Logo size={36} />
            <div>
              <div className="info-card-title">omp 子代理与任务清单</div>
              <div className="info-card-desc">
                PiBuddy 使用 omp 的 task 工具派生并行子代理；当前会话的任务计划会显示在下方。
              </div>
            </div>
          </div>
          <div className="info-card-actions">
            <button
              type="button"
              className="primary-btn"
              onClick={() => onPromptSuggestion("使用 task 工具并行调研当前仓库的结构与关键模块，并汇总结果")}
            >
              <Play size={14} /> 让 PiBuddy 派生一个子代理
            </button>
            <button type="button" className="ghost-btn" onClick={() => onOpenSettings("models")}>
              模型设置
            </button>
          </div>
        </div>

        <div className="panel-card">
          <div className="panel-card-title">当前会话任务清单</div>
          {todos.length === 0 && <div className="empty-hint">当前会话还没有任务清单。omp 在执行多步任务时会自动维护。</div>}
          {todos.map((phase, pi) => (
            <div className="todo-phase" key={`${phase.name}-${pi}`}>
              {phase.name && <div className="todo-phase-name">{phase.name}</div>}
              {(phase.tasks ?? []).map((task, ti) => (
                <div className={`todo-task todo-${task.status ?? "pending"}`} key={`${task.content}-${ti}`}>
                  <span className="todo-dot" />
                  <span>{task.content}</span>
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function SkillsView({
  commands,
  appInfo,
  onOpenPath,
  onInsertCommand,
}: BaseViewProps & { commands: SlashCommand[]; onInsertCommand: (name: string) => void }) {
  const [query, setQuery] = useState("");
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands;
    return commands.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        (c.description ?? "").toLowerCase().includes(q) ||
        (c.source ?? "").toLowerCase().includes(q),
    );
  }, [commands, query]);

  return (
    <div className="page-view">
      <header className="page-header">
        <div className="page-title">专家 · 技能 · 连接器</div>
      </header>
      <div className="page-body">
        <div className="panel-card">
          <div className="panel-card-row">
            <div className="panel-card-title">omp 指令与技能（{commands.length}）</div>
            <div className="search-box">
              <Search size={14} />
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="搜索技能与指令" />
            </div>
          </div>
          <div className="command-grid">
            {filtered.map((cmd) => (
              <button type="button" key={cmd.name} className="command-card" onClick={() => onInsertCommand(`/${cmd.name} `)}>
                <div className="command-card-head">
                  <span className="command-name">/{cmd.name}</span>
                  {cmd.source && <span className="command-source">{cmd.source}</span>}
                </div>
                <div className="command-desc">{cmd.description || cmd.input?.hint || "斜杠指令"}</div>
              </button>
            ))}
            {filtered.length === 0 && <div className="empty-hint">没有匹配的指令。</div>}
          </div>
        </div>
        <div className="panel-card">
          <div className="panel-card-title">MCP 连接器</div>
          <div className="info-text">
            omp 会从内嵌 Agent 目录读取 <code>mcp.json</code> 并在会话启动时连接 MCP 服务器。把配置文件放到下面的目录后重启内核即可生效。
          </div>
          <div className="path-inline">
            <code>{appInfo?.agentDir}/mcp.json</code>
            <button type="button" className="ghost-btn" onClick={() => appInfo && onOpenPath(appInfo.agentDir)}>
              <FolderOpen size={14} /> 打开目录
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function AutomationsView({
  state,
  onInsertCommand,
}: {
  state: KernelState | null;
  onInsertCommand: (command: string) => void;
}) {
  const hasGoal = !!state?.goal;
  const hasLoop = !!state?.loop;
  return (
    <div className="page-view">
      <header className="page-header">
        <div className="page-title">定时任务</div>
      </header>
      <div className="page-body">
        <div className="info-card">
          <div className="info-card-head">
            <Clock3 size={22} />
            <div>
              <div className="info-card-title">用 omp 的 loop / goal 模式运行周期任务</div>
              <div className="info-card-desc">
                omp 原生支持在会话中通过 <code>/loop</code> 与 goal 模式持续迭代目标。PiBuddy 把当前会话的循环与目标状态显示在这里，
                执行仍由内嵌 omp 内核完成。
              </div>
            </div>
          </div>
          <div className="info-card-actions">
            <button type="button" className="primary-btn" onClick={() => onInsertCommand("/loop ")}>
              <Play size={14} /> 新建循环任务
            </button>
          </div>
        </div>
        <div className="panel-card">
          <div className="panel-card-title">当前会话状态</div>
          <div className="kv-grid">
            <div>
              <span>Goal 模式</span>
              <strong>{hasGoal ? "运行中" : "未启用"}</strong>
            </div>
            <div>
              <span>Loop 模式</span>
              <strong>{hasLoop ? "运行中" : "未启用"}</strong>
            </div>
          </div>
          {(hasGoal || hasLoop) && (
            <pre className="tool-pre">{JSON.stringify({ goal: state?.goal, loop: state?.loop }, null, 2)}</pre>
          )}
        </div>
      </div>
    </div>
  );
}

export function LibraryView({
  sessions,
  onOpenSession,
  onRefresh,
  appInfo,
  onOpenPath,
}: BaseViewProps & {
  sessions: SessionInfo[];
  onOpenSession: (session: SessionInfo) => void;
  onRefresh: () => void;
}) {
  return (
    <div className="page-view">
      <header className="page-header">
        <div className="page-title">资料库</div>
        <button type="button" className="ghost-btn" onClick={onRefresh}>
          <RefreshCw size={14} /> 刷新
        </button>
      </header>
      <div className="page-body">
        <div className="panel-card">
          <div className="panel-card-row">
            <div className="panel-card-title">全部会话（{sessions.length}）</div>
            <button type="button" className="ghost-btn" onClick={() => appInfo && onOpenPath(appInfo.agentDir)}>
              <FolderOpen size={14} /> 打开数据目录
            </button>
          </div>
          <div className="library-list">
            {sessions.map((session) => (
              <button
                type="button"
                key={session.file}
                className="library-row"
                onClick={() => onOpenSession(session)}
              >
                <span className="library-icon">
                  <MessageSquare size={15} />
                </span>
                <span className="library-main">
                  <span className="library-title">{session.title || "新会话"}</span>
                  <span className="library-path">{session.cwd}</span>
                </span>
                <span className="library-time">{formatRelative(session.updatedAt)}</span>
              </button>
            ))}
            {sessions.length === 0 && <div className="empty-hint">还没有已保存的会话。</div>}
          </div>
        </div>
      </div>
    </div>
  );
}

export function DiscoverView({ appInfo, onOpenExternal, onOpenSettings }: BaseViewProps & { onOpenSettings: (section?: string) => void }) {
  return (
    <div className="page-view">
      <header className="page-header">
        <div className="page-title">发现</div>
      </header>
      <div className="page-body">
        <div className="discover-grid">
          <div className="discover-card">
            <BookOpen size={22} />
            <div className="discover-title">omp 文档</div>
            <div className="discover-desc">查看 omp 的工具、技能、MCP 与配置文档。</div>
            <button type="button" className="ghost-btn" onClick={() => onOpenExternal("https://omp.sh/docs")}>
              <ExternalLink size={14} /> 打开文档
            </button>
          </div>
          <div className="discover-card">
            <Sparkles size={22} />
            <div className="discover-title">模型服务</div>
            <div className="discover-desc">接入任意 OpenAI / Anthropic 兼容网关，或填写内置服务商的 API Key。</div>
            <button type="button" className="ghost-btn" onClick={() => onOpenSettings("models")}>
              配置模型
            </button>
          </div>
          <div className="discover-card">
            <Compass size={22} />
            <div className="discover-title">内嵌内核</div>
            <div className="discover-desc">
              PiBuddy {appInfo?.version ?? "0.1.0"} · omp v{appInfo?.ompVersion ?? "?"}
              <br />
              内核源码位于应用内置的 vendor/oh-my-pi，可直接定制。
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
