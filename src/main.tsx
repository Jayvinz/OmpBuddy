import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./styles/tokens.css";
import "./styles/app.css";
import "./styles/global-search.css";
import "./styles/right-panel.css";

const SCROLLBAR_VISIBLE_MS = 700;
const scrollbarTimers = new WeakMap<Element, number>();

document.addEventListener(
  "scroll",
  (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    target.classList.add("is-scrolling");
    const previous = scrollbarTimers.get(target);
    if (previous !== undefined) window.clearTimeout(previous);
    const timer = window.setTimeout(() => {
      target.classList.remove("is-scrolling");
      scrollbarTimers.delete(target);
    }, SCROLLBAR_VISIBLE_MS);
    scrollbarTimers.set(target, timer);
  },
  true,
);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
