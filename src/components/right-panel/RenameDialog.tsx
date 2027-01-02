import { useEffect, useState } from "react";
import { api, unwrap } from "../../bridge";
import { validateRenameName } from "../../lib/rightPanel";
import type { Toast } from "../../types";
import { t } from "../../lib/i18n";

interface RenameDialogProps {
  workspace: string;
  path: string;
  dirty: boolean;
  onSave?: () => Promise<boolean>;
  onDiscard?: () => void;
  onPathRenamed: (from: string, to: string) => void;
  onClose: () => void;
  onToast: (kind: Toast["kind"], message: string, title?: string) => void;
}

export function RenameDialog({
  workspace,
  path,
  dirty,
  onSave,
  onDiscard,
  onPathRenamed,
  onClose,
  onToast,
}: RenameDialogProps) {
  const normalizedPath = path.replace(/\\/g, "/");
  const basename = normalizedPath.split("/").pop() || normalizedPath;
  const parentDir = normalizedPath.includes("/") ? normalizedPath.slice(0, normalizedPath.lastIndexOf("/")) : "";
  const [name, setName] = useState(basename);
  const [siblings, setSiblings] = useState<string[]>([]);
  const [serverError, setServerError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let canceled = false;
    unwrap(api.fsList(workspace, parentDir))
      .then((data) => {
        if (!canceled) setSiblings(data.entries.filter((entry) => entry.kind === "file").map((entry) => entry.name));
      })
      .catch(() => undefined);
    return () => {
      canceled = true;
    };
  }, [workspace, parentDir]);

  const checkName = (value: string): string | null => {
    const baseError = validateRenameName(value);
    if (baseError) return baseError;
    if (siblings.some((item) => item !== basename && item.toLowerCase() === value.toLowerCase())) {
      return t("目标已存在");
    }
    return null;
  };

  const unchanged = name === basename;
  const validationError = unchanged ? "" : checkName(name) ?? "";
  const shownError = serverError || validationError;

  const submit = async (mode: "rename" | "save" | "discard") => {
    if (busy || unchanged) return;
    const error = checkName(name);
    if (error) {
      setServerError(error);
      return;
    }
    setBusy(true);
    setServerError("");
    try {
      if (dirty && mode === "save") {
        const saved = await onSave?.();
        if (!saved) {
          setServerError(t("保存失败，未重命名"));
          return;
        }
      } else if (dirty && mode === "discard") {
        onDiscard?.();
      }
      const toRel = parentDir ? `${parentDir}/${name}` : name;
      const data = await unwrap(api.fsRename(workspace, normalizedPath, toRel));
      onToast("success", t("已重命名"), t("重命名"));
      onPathRenamed(path, data.path);
      onClose();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setServerError(message);
      if (message !== t("目标已存在")) onToast("error", message, t("重命名失败"));
    } finally {
      setBusy(false);
    }
  };

  const canSubmit = !busy && !unchanged && !validationError;

  return (
    <div className="rp-rename-dialog" role="dialog" aria-label={t("重命名")}>
      <div className="rp-rename-title" title={path}>
        {t("重命名")} · {basename}
      </div>
      <input
        className="rp-rename-input"
        autoFocus
        value={name}
        spellCheck={false}
        aria-label={t("新名称")}
        placeholder={t("新名称")}
        onChange={(event) => {
          setName(event.target.value);
          setServerError("");
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            void submit(dirty ? "save" : "rename");
          } else if (event.key === "Escape") {
            event.preventDefault();
            onClose();
          }
        }}
      />
      {shownError && <div className="rp-rename-error rp-error">{shownError}</div>}
      <div className="rp-rename-actions">
        {dirty ? (
          <>
            <button
              type="button"
              className="rp-btn-primary"
              disabled={!canSubmit}
              onClick={() => void submit("save")}
            >
              {t("保存并重命名")}
            </button>
            <button
              type="button"
              className="rp-btn"
              disabled={!canSubmit}
              onClick={() => void submit("discard")}
            >
              {t("放弃修改并重命名")}
            </button>
          </>
        ) : (
          <button
            type="button"
            className="rp-btn-primary"
            disabled={!canSubmit}
            onClick={() => void submit("rename")}
          >
            {t("重命名")}
          </button>
        )}
        <button type="button" className="rp-btn" disabled={busy} onClick={onClose}>
          {t("取消")}
        </button>
      </div>
    </div>
  );
}
