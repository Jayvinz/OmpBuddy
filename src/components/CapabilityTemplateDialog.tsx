import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { api, unwrap } from "../bridge";
import type {
  CapabilityDirs,
  CapabilityTemplate,
  CapabilityTemplateContext,
  CapabilityTemplateKind,
  Toast,
} from "../types";
import { buildPrompt, templatesFor } from "../lib/capabilityTemplates";
import { isImeComposing } from "../lib/cliTerminal";
import { t } from "../lib/i18n";

interface CapabilityTemplateDialogProps {
  kind: CapabilityTemplateKind;
  dirs: CapabilityDirs;
  onClose: () => void;
  onToast: (kind: Toast["kind"], message: string, title?: string) => void;
  onStartTaskWithPrompt?: (text: string) => void;
}

export function CapabilityTemplateDialog({
  kind,
  dirs,
  onClose,
  onToast,
  onStartTaskWithPrompt,
}: CapabilityTemplateDialogProps) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const title = kind === "skill" ? t("用 AI 创建技能") : t("用 AI 创建专家");
  const templates = templatesFor(kind);
  const ctx: CapabilityTemplateContext = {
    agentDir: dirs.agentDir,
    skillsDir: dirs.skillsDir,
    agentsDir: dirs.agentsDir,
    expertsDir: dirs.expertsDir,
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !isImeComposing(event)) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const copyPrompt = async (prompt: string) => {
    try {
      await unwrap(api.writeClipboard(prompt));
      onToast("success", t("已复制"));
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : String(err), t("复制失败"));
    }
  };

  return (
    <div className="modal-overlay" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div
        className="dialog-card cap-dialog cap-template-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-cap-template-dialog
      >
        <div className="dialog-head">
          <div className="dialog-title">{title}</div>
          <button
            type="button"
            className="icon-plain"
            data-template-close
            title={t("关闭")}
            aria-label={t("关闭")}
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>
        <div className="cap-template-note">
          {t("选择示例模板，把提示词发送给任意任务，由 agent 按 omp 规范创建并保存到你的能力目录。")}
        </div>
        <div className="cap-dialog-body cap-template-list">
          {templates.map((template: CapabilityTemplate) => {
            const prompt = buildPrompt(template, ctx);
            const isOpen = expanded[template.id] === true;
            return (
              <div className="cap-template-card" key={template.id} data-template-card={template.id}>
                <div className="cap-template-head">
                  <div className="cap-template-main">
                    <div className="cap-template-title">{template.title}</div>
                    <div className="cap-template-desc">{template.description}</div>
                  </div>
                  <button
                    type="button"
                    className="ghost-btn"
                    data-template-toggle={template.id}
                    aria-expanded={isOpen}
                    onClick={() => setExpanded((prev) => ({ ...prev, [template.id]: !isOpen }))}
                  >
                    {isOpen ? t("收起提示词") : t("查看提示词")}
                  </button>
                </div>
                {isOpen && (
                  <pre className="cap-template-prompt" data-template-prompt={template.id}>
                    {prompt}
                  </pre>
                )}
                <div className="cap-template-actions">
                  <button
                    type="button"
                    className="ghost-btn"
                    data-template-copy={template.id}
                    onClick={() => void copyPrompt(prompt)}
                  >
                    {t("复制提示词")}
                  </button>
                  {onStartTaskWithPrompt && (
                    <button
                      type="button"
                      className="primary-btn"
                      data-template-use={template.id}
                      onClick={() => {
                        onStartTaskWithPrompt(prompt);
                        onClose();
                      }}
                    >
                      {t("在新任务中使用")}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
