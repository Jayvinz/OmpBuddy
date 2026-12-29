import { useEffect, useRef, useState } from "react";
import { Check, Loader2, Wrench } from "lucide-react";
import type { KernelModel, ModelPickerResult, PickerRow } from "../types";

interface ModelPickerProps {
  currentModel?: KernelModel;
  currentModelId?: string;
  customProviderIds: string[];
  queryModels: () => Promise<ModelPickerResult>;
  onSelect: (row: PickerRow) => Promise<void>;
  onOpenSettings: () => void;
  onClose: () => void;
  className?: string;
}

const AVATAR_COLORS = ["#3F6AD8", "#3D8F5B", "#C26A3D", "#7A5AC8", "#B8506A", "#2F8F9D", "#8A6D3B"];

function avatarColor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) | 0;
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}

export function ModelPicker({
  currentModel,
  currentModelId,
  customProviderIds,
  queryModels,
  onSelect,
  onOpenSettings,
  onClose,
  className,
}: ModelPickerProps) {
  const [result, setResult] = useState<ModelPickerResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let canceled = false;
    setLoading(true);
    queryModels()
      .then((res) => {
        if (canceled) return;
        setResult(res);
        setError("");
      })
      .catch((err: unknown) => {
        if (canceled) return;
        setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!canceled) setLoading(false);
      });
    return () => {
      canceled = true;
    };
  }, [queryModels]);

  useEffect(() => {
    const onDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) onClose();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  const rows = result?.rows ?? [];
  const customSet = new Set(customProviderIds.map((id) => id.toLowerCase()));
  const builtinRows = rows.filter((row) => !customSet.has(row.provider.toLowerCase()));
  const customRows = rows.filter((row) => customSet.has(row.provider.toLowerCase()));

  const isCurrent = (row: PickerRow) => {
    if (row.current) return true;
    if (currentModel && row.provider === currentModel.provider && row.id === currentModel.id) return true;
    return !!currentModelId && `${row.provider}/${row.id}` === currentModelId;
  };

  const pick = async (row: PickerRow) => {
    if (busyKey) return;
    setBusyKey(`${row.provider}/${row.id}`);
    try {
      await onSelect(row);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyKey(null);
    }
  };

  const renderRow = (row: PickerRow) => {
    const key = `${row.provider}/${row.id}/${row.role ?? ""}`;
    const current = isCurrent(row);
    const name = row.name || row.id;
    return (
      <button
        type="button"
        key={key}
        className={`mp-row ${current ? "is-current" : ""}`}
        title={`${row.provider}/${row.id}`}
        onClick={() => void pick(row)}
      >
        <span className="mp-row-icon" style={{ background: avatarColor(row.provider) }}>
          {(name.match(/[A-Za-z0-9]/)?.[0] ?? "M").toUpperCase()}
        </span>
        <span className="mp-row-name">{name}</span>
        {row.role && <span className="mp-row-tag">@{row.role}</span>}
        {busyKey === `${row.provider}/${row.id}` && <Loader2 size={14} className="spin" />}
        {current && !busyKey && (
          <span className="mp-row-check">
            <Check size={15} />
          </span>
        )}
      </button>
    );
  };

  return (
    <div className={`model-picker ${className ?? ""}`} ref={rootRef}>
      <div className="mp-list">
        {loading && (
          <div className="mp-state">
            <Loader2 size={15} className="spin" /> 正在加载模型…
          </div>
        )}
        {!loading && error && <div className="mp-state mp-error">{error}</div>}
        {!loading && !error && rows.length === 0 && (
          <div className="mp-state">还没有配置自定义模型</div>
        )}
        {!loading && !error && builtinRows.map((row) => renderRow(row))}
        {!loading && !error && customRows.length > 0 && (
          <div className="mp-section">自定义模型</div>
        )}
        {!loading && !error && customRows.map((row) => renderRow(row))}
      </div>
      <div className="mp-foot">
        <button
          type="button"
          className="mp-config"
          onClick={() => {
            onClose();
            onOpenSettings();
          }}
        >
          <Wrench size={14} />
          <span>配置自定义模型</span>
        </button>
      </div>
    </div>
  );
}
