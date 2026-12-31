import { EditingView } from "./EditingView";
import { SelectingView } from "./SelectingView";
import type { OverlaySnapshot } from "./types";

export function Editor({ snapshot, displayId }: { snapshot: OverlaySnapshot; displayId: number }) {
  if (snapshot.phase === "selecting") {
    return <SelectingView key={`selecting:${snapshot.sessionId}`} snapshot={snapshot} displayId={displayId} />;
  }
  return <EditingView key={`editing:${snapshot.sessionId}`} snapshot={snapshot} />;
}
