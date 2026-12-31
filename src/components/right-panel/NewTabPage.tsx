import { FileDiff, Folder, Globe, MessageSquareDashed, SquareTerminal } from "lucide-react";
import { t } from "../../lib/i18n";

export type NewTabAction = "browser" | "files" | "changes" | "terminal" | "tempChat";

interface NewTabPageProps {
  workspace: string;
  hasGit: boolean;
  hasSession: boolean;
  onOpen: (action: NewTabAction) => void;
}

export function NewTabPage({ workspace, hasGit, hasSession, onOpen }: NewTabPageProps) {
  const entries: Array<{
    key: NewTabAction;
    label: string;
    icon: typeof Globe;
    disabled: boolean;
    hint?: string;
  }> = [
    { key: "browser", label: t("打开浏览器"), icon: Globe, disabled: false },
    { key: "files", label: t("查看文件夹"), icon: Folder, disabled: !workspace, hint: t("请选择工作区") },
    { key: "changes", label: t("查看变更"), icon: FileDiff, disabled: !hasGit, hint: t("当前工作区不是 Git 仓库") },
    { key: "terminal", label: t("打开终端"), icon: SquareTerminal, disabled: !workspace, hint: t("请选择工作区") },
    {
      key: "tempChat",
      label: t("新建临时对话（只读）"),
      icon: MessageSquareDashed,
      disabled: !hasSession,
      hint: t("进入会话后可用"),
    },
  ];
  return (
    <div className="rp-newtab">
      <div className="rp-newtab-list" role="list">
        {entries.map((entry) => {
          const Icon = entry.icon;
          return (
            <button
              type="button"
              key={entry.key}
              role="listitem"
              className="rp-newtab-row"
              disabled={entry.disabled}
              title={entry.disabled ? entry.hint : undefined}
              onClick={() => onOpen(entry.key)}
            >
              <Icon size={18} strokeWidth={1.6} />
              <span>{entry.label}</span>
              {entry.disabled && entry.hint && <span className="rp-newtab-hint">{entry.hint}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}
