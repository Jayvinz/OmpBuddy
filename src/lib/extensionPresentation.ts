export type ExtensionWidgetPlacement = "aboveEditor" | "belowEditor";

export interface ExtensionWidgetEntry {
  placement: ExtensionWidgetPlacement;
  lines: string[];
}

export interface ExtensionPresentationState {
  statuses: Record<string, string>;
  widgets: Record<string, ExtensionWidgetEntry>;
}

export function emptyPresentation(): ExtensionPresentationState {
  return { statuses: {}, widgets: {} };
}

function sameLines(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((line, index) => line === b[index]);
}

/** Apply a presentation extension_ui_request payload; unknown methods and malformed fields are ignored. */
export function applyPresentationFrame(
  state: ExtensionPresentationState,
  frame: Record<string, unknown>,
): ExtensionPresentationState {
  const method = typeof frame.method === "string" ? frame.method : "";
  if (method === "setStatus") {
    const key = typeof frame.statusKey === "string" ? frame.statusKey : "";
    if (!key) return state;
    if (typeof frame.statusText !== "string") {
      if (!(key in state.statuses)) return state;
      const statuses = { ...state.statuses };
      delete statuses[key];
      return { ...state, statuses };
    }
    if (state.statuses[key] === frame.statusText) return state;
    return { ...state, statuses: { ...state.statuses, [key]: frame.statusText } };
  }
  if (method === "setWidget") {
    const key = typeof frame.widgetKey === "string" ? frame.widgetKey : "";
    if (!key) return state;
    if (frame.widgetLines === undefined) {
      if (!(key in state.widgets)) return state;
      const widgets = { ...state.widgets };
      delete widgets[key];
      return { ...state, widgets };
    }
    if (!Array.isArray(frame.widgetLines) || !frame.widgetLines.every((line): line is string => typeof line === "string")) {
      return state;
    }
    const placement: ExtensionWidgetPlacement = frame.widgetPlacement === "belowEditor" ? "belowEditor" : "aboveEditor";
    const existing = state.widgets[key];
    if (existing && existing.placement === placement && sameLines(existing.lines, frame.widgetLines)) return state;
    return {
      ...state,
      widgets: { ...state.widgets, [key]: { placement, lines: [...frame.widgetLines] } },
    };
  }
  return state;
}
