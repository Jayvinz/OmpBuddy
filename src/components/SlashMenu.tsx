import { useEffect, useMemo, useRef, useState } from "react";
import { Command, Sparkles } from "lucide-react";
import type { SlashCommand } from "../types";
import { getSlashQuery, matchSlashCommands, type SlashCommandGroups } from "../lib/slashCommands";
import { t } from "../lib/i18n";

export function useSlashCompletion(value: string, commands: SlashCommand[]) {
  const query = getSlashQuery(value);
  const groups = useMemo(() => matchSlashCommands(commands, query), [commands, query]);
  const items = useMemo(() => [...groups.skills, ...groups.commands], [groups]);
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    setActiveIndex((index) => (index < items.length ? index : 0));
  }, [items.length]);

  return {
    open: query !== null && items.length > 0,
    groups,
    items,
    activeIndex,
    setActiveIndex,
  };
}

interface SlashMenuProps {
  groups: SlashCommandGroups;
  activeIndex: number;
  onHover: (index: number) => void;
  onPick: (command: SlashCommand) => void;
}

export function SlashMenu({ groups, activeIndex, onHover, onPick }: SlashMenuProps) {
  const activeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  const renderRow = (cmd: SlashCommand, index: number, isSkill: boolean) => (
    <button
      type="button"
      key={cmd.name}
      ref={index === activeIndex ? activeRef : undefined}
      className={`slash-row ${index === activeIndex ? "is-active" : ""}`}
      onMouseEnter={() => onHover(index)}
      onClick={() => onPick(cmd)}
    >
      {isSkill ? <Sparkles size={14} className="slash-icon" /> : <Command size={14} className="slash-icon" />}
      <span className="slash-name">{isSkill ? cmd.name.replace(/^skill:/, "") : `/${cmd.name}`}</span>
      <span className="slash-desc">{cmd.description || cmd.input?.hint || ""}</span>
    </button>
  );

  return (
    <div className="slash-menu">
      {groups.skills.length > 0 && (
        <div className="slash-group">
          <div className="slash-head">
            <Sparkles size={13} /> {t("技能")} ({groups.skills.length})
          </div>
          {groups.skills.map((cmd, index) => renderRow(cmd, index, true))}
        </div>
      )}
      {groups.commands.length > 0 && (
        <div className="slash-group">
          <div className="slash-head">
            <Command size={13} /> {t("指令")} ({groups.commands.length})
          </div>
          {groups.commands.map((cmd, index) => renderRow(cmd, groups.skills.length + index, false))}
        </div>
      )}
    </div>
  );
}
