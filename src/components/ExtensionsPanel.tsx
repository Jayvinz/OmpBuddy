import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, Download, Package, Plus, RefreshCw, Search, Terminal, Trash2 } from "lucide-react";
import { api, unwrap } from "../bridge";
import type {
  AvailablePluginInfo,
  MarketplaceInfo,
  PluginCenterActionRequest,
  PluginCenterSnapshot,
  PluginInfo,
  PluginScope,
  Toast,
} from "../types";

interface ExtensionsPanelProps {
  workspace: string;
  refreshNonce: number;
  onToast: (kind: Toast["kind"], message: string, title?: string) => void;
  onCountChange: (count: number) => void;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function ExtensionsPanel({ workspace, refreshNonce, onToast, onCountChange }: ExtensionsPanelProps) {
  const [snapshot, setSnapshot] = useState<PluginCenterSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [busyKey, setBusyKey] = useState("");
  const [query, setQuery] = useState("");
  const [marketSource, setMarketSource] = useState("");
  const [installScope, setInstallScope] = useState<PluginScope>("user");

  const load = useCallback(
    async (quiet = false) => {
      setLoading(true);
      if (!quiet) setError("");
      try {
        const data = await unwrap(api.pluginsSnapshot(workspace || undefined));
        setSnapshot(data);
        setError("");
        onCountChange(data.installed.length);
      } catch (err) {
        const message = errorMessage(err);
        setError(message);
        if (!quiet) onToast("error", message, "读取扩展失败");
      } finally {
        setLoading(false);
      }
    },
    [workspace, onToast, onCountChange],
  );

  useEffect(() => {
    void load();
  }, [load, refreshNonce]);

  const runAction = useCallback(
    async (key: string, action: PluginCenterActionRequest, title: string): Promise<boolean> => {
      if (busyKey) return false;
      setBusyKey(key);
      try {
        const result = await unwrap(api.pluginAction(workspace || undefined, action));
        setSnapshot(result.snapshot);
        onCountChange(result.snapshot.installed.length);
        onToast("success", result.message, title);
        return true;
      } catch (err) {
        onToast("error", errorMessage(err), title);
        return false;
      } finally {
        setBusyKey("");
      }
    },
    [busyKey, workspace, onToast, onCountChange],
  );

  const trimmed = query.trim().toLowerCase();
  const installed = snapshot?.installed ?? [];
  const marketplaces = snapshot?.marketplaces ?? [];
  const available = snapshot?.available ?? [];
  const installedIds = useMemo(() => new Set(installed.map((plugin) => plugin.id)), [installed]);
  const filteredInstalled = useMemo(() => {
    if (!trimmed) return installed;
    return installed.filter((plugin) =>
      `${plugin.id} ${plugin.name} ${plugin.description ?? ""} ${plugin.source} ${plugin.scope ?? ""}`.toLowerCase().includes(trimmed),
    );
  }, [installed, trimmed]);
  const filteredAvailable = useMemo(() => {
    if (!trimmed) return available;
    return available.filter((plugin) =>
      `${plugin.id} ${plugin.name} ${plugin.description ?? ""} ${plugin.marketplace ?? ""}`.toLowerCase().includes(trimmed),
    );
  }, [available, trimmed]);

  const addMarketplace = async () => {
    const source = marketSource.trim();
    if (!source) {
      onToast("warning", "请填写市场来源（owner/repo、URL 或本地目录）", "添加市场");
      return;
    }
    const ok = await runAction("market:add", { kind: "addMarketplace", source }, "添加市场");
    if (ok) setMarketSource("");
  };

  const togglePlugin = (plugin: PluginInfo) => {
    const scope = plugin.source === "marketplace" ? plugin.scope : undefined;
    void runAction(
      `toggle:${plugin.id}`,
      { kind: plugin.enabled ? "disable" : "enable", pluginId: plugin.id, ...(scope ? { scope } : {}) },
      plugin.enabled ? "禁用插件" : "启用插件",
    );
  };

  const uninstallPlugin = (plugin: PluginInfo) => {
    if (!window.confirm(`确定卸载插件「${plugin.name}」吗？`)) return;
    const scope = plugin.source === "marketplace" ? plugin.scope : undefined;
    void runAction(
      `uninstall:${plugin.id}`,
      { kind: "uninstall", pluginId: plugin.id, ...(scope ? { scope } : {}) },
      "卸载插件",
    );
  };

  const installPlugin = (plugin: AvailablePluginInfo) => {
    void runAction(
      `install:${plugin.id}`,
      { kind: "install", pluginId: plugin.id, scope: installScope },
      "安装插件",
    );
  };

  const updateMarketplace = (marketplace: MarketplaceInfo) => {
    void runAction(`market:update:${marketplace.name}`, { kind: "updateMarketplaces", name: marketplace.name }, "更新市场");
  };

  const removeMarketplace = (marketplace: MarketplaceInfo) => {
    if (!window.confirm(`确定移除市场「${marketplace.name}」吗？已安装的插件不会被卸载。`)) return;
    void runAction(`market:remove:${marketplace.name}`, { kind: "removeMarketplace", name: marketplace.name }, "移除市场");
  };

  const disabled = busyKey !== "";

  return (
    <div className="ext-body">
      <div className="cap-banner ext-hint">
        <Terminal size={14} />
        <span>
          扩展插件由 <code>omp plugin</code> CLI 管理；安装/卸载/启用/禁用后请点击右上角「重启内核生效」。会话内可用{" "}
          <code>/plugins list</code>、<code>/marketplace discover</code>、<code>/plugins enable|disable</code>。
        </span>
      </div>
      {error && (
        <div className="cap-banner cap-banner-error">
          <AlertTriangle size={14} /> {error}
          <button type="button" className="cap-link-btn" onClick={() => void load()}>
            重试
          </button>
        </div>
      )}
      {snapshot?.discoverError && (
        <div className="cap-banner cap-banner-warn">
          <AlertTriangle size={14} /> 部分市场插件发现失败：{snapshot.discoverError}
        </div>
      )}

      <div className="ext-toolbar">
        <div className="search-box cap-search ext-search">
          <Search size={14} />
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索已安装插件与市场插件" />
        </div>
        <span className="ext-count">
          {installed.length} 个已安装 · {marketplaces.length} 个市场 · {available.length} 个可用
        </span>
        {loading && snapshot && <span className="ext-loading">刷新中…</span>}
      </div>

      {loading && !snapshot ? (
        <div className="cap-state">正在读取扩展插件列表…</div>
      ) : snapshot ? (
        <>
          <section className="ext-section">
            <div className="ext-section-head">
              <div className="ext-section-title">
                已安装 <span className="cap-badge">{installed.length}</span>
              </div>
            </div>
            {filteredInstalled.length === 0 ? (
              <div className="cap-state ext-empty">
                {trimmed ? "没有匹配的已安装插件" : "还没有安装任何插件。可在下方浏览市场插件并安装。"}
              </div>
            ) : (
              <div className="cap-list">
                {filteredInstalled.map((plugin) => (
                  <div
                    className={`cap-row ${plugin.enabled ? "" : "is-disabled"}`}
                    key={`${plugin.source}:${plugin.scope ?? ""}:${plugin.id}`}
                  >
                    <span className="cap-row-icon">
                      <Package size={15} />
                    </span>
                    <div className="cap-row-main">
                      <div className="cap-row-title">
                        <span className="cap-row-name">{plugin.name}</span>
                        {plugin.version && <span className="cap-badge">{plugin.version}</span>}
                        <span className="cap-badge">{plugin.source === "npm" ? "npm" : "市场"}</span>
                        {plugin.scope && <span className="cap-badge cap-badge-muted">{plugin.scope}</span>}
                        {plugin.shadowedBy && <span className="cap-badge cap-badge-warn">被项目安装覆盖</span>}
                        {!plugin.enabled && <span className="cap-badge cap-badge-warn">已禁用</span>}
                      </div>
                      {plugin.description && <div className="cap-row-desc">{plugin.description}</div>}
                      <div className="cap-row-sub">{plugin.id}</div>
                    </div>
                    <div className="cap-row-actions">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={plugin.enabled}
                        aria-label={`${plugin.enabled ? "禁用" : "启用"} ${plugin.name}`}
                        title={plugin.enabled ? "禁用" : "启用"}
                        disabled={disabled}
                        className={`nt-switch ${plugin.enabled ? "is-on" : ""}`}
                        onClick={() => togglePlugin(plugin)}
                      >
                        <span className="nt-switch-knob" />
                      </button>
                      <button
                        type="button"
                        className="cap-icon-btn cap-icon-danger"
                        title="卸载"
                        disabled={disabled}
                        onClick={() => uninstallPlugin(plugin)}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="ext-section">
            <div className="ext-section-head">
              <div className="ext-section-title">
                市场与可用插件 <span className="cap-badge">{available.length}</span>
              </div>
              <div className="ext-section-actions">
                <label className="ext-scope-label">
                  安装范围
                  <select
                    className="settings-select ext-scope-select"
                    value={installScope}
                    onChange={(event) => setInstallScope(event.target.value === "project" ? "project" : "user")}
                  >
                    <option value="user">user（全局）</option>
                    <option value="project">project（当前项目）</option>
                  </select>
                </label>
                <button
                  type="button"
                  className="ghost-btn ext-small-btn"
                  disabled={disabled || marketplaces.length === 0}
                  onClick={() => void runAction("market:update-all", { kind: "updateMarketplaces" }, "更新全部市场")}
                >
                  <RefreshCw size={13} /> 更新全部
                </button>
              </div>
            </div>
            <div className="ext-market-add">
              <input
                className="settings-input"
                value={marketSource}
                spellCheck={false}
                placeholder="添加市场：owner/repo、URL 或本地目录"
                onChange={(event) => setMarketSource(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") addMarketplace();
                }}
              />
              <button type="button" className="primary-btn" disabled={disabled} onClick={addMarketplace}>
                <Plus size={14} /> 添加市场
              </button>
            </div>
            {marketplaces.length === 0 ? (
              <div className="ext-empty-line">尚未配置市场。添加 Git 仓库、目录 URL 或本地目录后即可浏览插件。</div>
            ) : (
              <div className="ext-market-list">
                {marketplaces.map((marketplace) => (
                  <div className="ext-market-row" key={marketplace.name}>
                    <div className="ext-market-main">
                      <span className="ext-market-name">{marketplace.name}</span>
                      <span className="ext-market-source">{marketplace.source}</span>
                    </div>
                    <div className="cap-row-actions">
                      <button
                        type="button"
                        className="ghost-btn ext-small-btn"
                        disabled={disabled}
                        onClick={() => updateMarketplace(marketplace)}
                      >
                        <RefreshCw size={13} /> 更新
                      </button>
                      <button
                        type="button"
                        className="cap-icon-btn cap-icon-danger"
                        title="移除市场"
                        disabled={disabled}
                        onClick={() => removeMarketplace(marketplace)}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
            {filteredAvailable.length === 0 ? (
              <div className="cap-state ext-empty">
                {marketplaces.length === 0
                  ? "添加市场后可浏览可用插件。"
                  : trimmed
                    ? "没有匹配的可用插件"
                    : "市场中暂无可用插件"}
              </div>
            ) : (
              <div className="cap-list">
                {filteredAvailable.map((plugin) => (
                  <div className="cap-row" key={plugin.id}>
                    <span className="cap-row-icon">
                      <Package size={15} />
                    </span>
                    <div className="cap-row-main">
                      <div className="cap-row-title">
                        <span className="cap-row-name">{plugin.name}</span>
                        {plugin.version && <span className="cap-badge">{plugin.version}</span>}
                        {plugin.marketplace && <span className="cap-badge cap-badge-muted">{plugin.marketplace}</span>}
                        {installedIds.has(plugin.id) && <span className="cap-badge cap-badge-ok">已安装</span>}
                      </div>
                      {plugin.description && <div className="cap-row-desc">{plugin.description}</div>}
                      <div className="cap-row-sub">{plugin.id}</div>
                    </div>
                    <div className="cap-row-actions">
                      {!installedIds.has(plugin.id) && (
                        <button
                          type="button"
                          className="ghost-btn ext-small-btn"
                          disabled={disabled}
                          onClick={() => installPlugin(plugin)}
                        >
                          <Download size={13} /> 安装
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="ext-commands">
            <div className="ext-commands-title">会话内扩展命令</div>
            <div className="ext-command-list">
              <code>/marketplace add &lt;source&gt;</code>
              <span>添加市场来源</span>
              <code>/marketplace discover [marketplace]</code>
              <span>浏览可用插件</span>
              <code>/marketplace install name@marketplace</code>
              <span>安装市场插件</span>
              <code>/plugins list</code>
              <span>查看已安装插件</span>
              <code>/plugins enable|disable &lt;id&gt;</code>
              <span>启用或禁用插件（运行中会话即时刷新）</span>
            </div>
          </section>
        </>
      ) : null}
    </div>
  );
}
