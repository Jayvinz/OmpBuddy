import type { ExtensionPresentationState } from "../lib/extensionPresentation";

interface ExtensionPresentationProps {
  state: ExtensionPresentationState;
  placement: "above" | "below";
}

export function ExtensionPresentation({ state, placement }: ExtensionPresentationProps) {
  const wanted = placement === "above" ? "aboveEditor" : "belowEditor";
  const widgets = Object.entries(state.widgets).filter(([, widget]) => widget.placement === wanted);
  const statuses = placement === "above" ? Object.entries(state.statuses).filter(([, text]) => text.length > 0) : [];
  if (widgets.length === 0 && statuses.length === 0) return null;

  return (
    <div className={`extension-presentation extension-presentation-${placement}`}>
      {widgets.map(([key, widget]) => (
        <div className="extension-widget" key={key}>
          {widget.lines.map((line, index) => (
            <div className="extension-widget-line" key={index}>
              {line || " "}
            </div>
          ))}
        </div>
      ))}
      {statuses.length > 0 && (
        <div className="extension-status-row">
          {statuses.map(([key, text], index) => (
            <span className="extension-status" key={key} title={text}>
              {index > 0 && <span className="extension-status-sep"> · </span>}
              {text}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
