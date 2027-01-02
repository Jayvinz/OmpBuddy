import type { SessionInfo } from "../types";

export function isArchivedSession(session: Pick<SessionInfo, "archivedAt">): boolean {
  return (
    typeof session.archivedAt === "number" && Number.isFinite(session.archivedAt) && session.archivedAt > 0
  );
}

export function filterVisibleSessions<T extends Pick<SessionInfo, "archivedAt">>(sessions: T[]): T[] {
  return sessions.filter((session) => !isArchivedSession(session));
}

export function archivedSessions<T extends Pick<SessionInfo, "archivedAt">>(sessions: T[]): T[] {
  return sessions.filter(isArchivedSession).sort((a, b) => (b.archivedAt ?? 0) - (a.archivedAt ?? 0));
}
