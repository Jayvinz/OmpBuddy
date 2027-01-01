import type { SlashCommand } from "../types";

export interface SlashCommandGroups {
  skills: SlashCommand[];
  commands: SlashCommand[];
}

export function getSlashQuery(value: string): string | null {
  if (!value.startsWith("/") || /\s/.test(value)) return null;
  return value.slice(1).toLowerCase();
}

export function matchSlashCommands(
  commands: SlashCommand[],
  query: string | null,
): SlashCommandGroups {
  const groups: SlashCommandGroups = { skills: [], commands: [] };
  if (query === null) return groups;
  for (const command of commands) {
    const name = command.name.toLowerCase();
    const matched =
      name.startsWith(query) ||
      name.includes(query) ||
      (command.aliases ?? []).some((alias) => alias.toLowerCase().startsWith(query));
    if (!matched) continue;
    if (command.source === "skill") groups.skills.push(command);
    else groups.commands.push(command);
  }
  return groups;
}
