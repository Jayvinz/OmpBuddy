import type { ContextUsageDetails } from "../types";

export type ContextUsageTip = "none" | "requesting" | "loading" | "unavailable" | "needMessage";

export interface ContextUsageViewState {
  detail: ContextUsageDetails | null;
  open: boolean;
  tip: ContextUsageTip;
  pendingOpen: boolean;
  requestId: number;
}

export type ContextUsageClickResult = "load" | "needMessage" | "none";

export class ContextUsageController {
  private state: ContextUsageViewState = {
    detail: null,
    open: false,
    tip: "none",
    pendingOpen: false,
    requestId: 0,
  };

  snapshot(): ContextUsageViewState {
    return this.state;
  }

  click(options: { running: boolean; hasLoader: boolean }): ContextUsageClickResult {
    if (this.state.open || this.state.tip !== "none") {
      this.dismiss();
      return "none";
    }
    if (this.state.detail) {
      this.state = { ...this.state, open: true };
      return "none";
    }
    if (options.running) {
      this.state = { ...this.state, tip: "requesting" };
      return "none";
    }
    if (!options.hasLoader) {
      this.state = { ...this.state, tip: "needMessage" };
      return "needMessage";
    }
    this.state = {
      ...this.state,
      requestId: this.state.requestId + 1,
      pendingOpen: true,
      tip: "loading",
    };
    return "load";
  }

  dismiss(): void {
    this.state = {
      ...this.state,
      requestId: this.state.requestId + 1,
      pendingOpen: false,
      open: false,
      tip: "none",
    };
  }

  finish(requestId: number, result: ContextUsageDetails | null): void {
    if (requestId !== this.state.requestId) return;
    if (result) {
      this.state = {
        ...this.state,
        detail: result,
        open: this.state.pendingOpen,
        pendingOpen: false,
        tip: "none",
      };
      return;
    }
    this.state = { ...this.state, pendingOpen: false, tip: "needMessage" };
  }

  fail(requestId: number): void {
    if (requestId !== this.state.requestId) return;
    this.state = { ...this.state, pendingOpen: false, tip: "unavailable" };
  }

  runningChanged(running: boolean): boolean {
    if (running || this.state.tip !== "requesting") return false;
    this.state = { ...this.state, tip: "none" };
    return true;
  }

  usageChanged(tokens: number | undefined, contextWindow: number | undefined): boolean {
    const { detail } = this.state;
    if (detail && detail.tokens === tokens && detail.contextWindow === contextWindow) return false;
    if (!detail && !this.state.open && this.state.tip === "none" && !this.state.pendingOpen) return false;
    this.state = {
      ...this.state,
      requestId: this.state.requestId + 1,
      pendingOpen: false,
      detail: null,
      open: false,
      tip: "none",
    };
    return true;
  }
}
