import type {
  CustomProvider,
  Settings,
  LoginProviderInfo,
  ModelDiagnostic,
  OmpModelRow,
  OmpModelsRunResult,
  ProviderCatalog,
  ProviderHealthMap,
  Toast,
} from "../../types";

export type ToastKind = Toast["kind"];

export interface V2CommonProps {
  providers: CustomProvider[];
  onChangeProviders: (next: CustomProvider[]) => void;
  env: Record<string, string>;
  onChangeEnv: (next: Record<string, string>) => void;
  catalog: ProviderCatalog | null;
  systemEnvVars: string[];
  loginProviders: LoginProviderInfo[];
  disabledProviders: string[];
  onDisabledProvidersChange: (next: string[] | null) => void;
  modelRows: OmpModelRow[];
  health: ProviderHealthMap | null;
  workspace: string;
  defaultModel: string;
  onDefaultModelChange: (selector: string) => void;
  onToast: (kind: ToastKind, message: string, title?: string, action?: Toast["action"]) => void;
  onRunModels: (request: {
    mode: "list" | "refresh" | "validate" | "test";
    providers?: CustomProvider[];
    targetProvider?: string;
    targetCredentialMode?: "key" | "env" | "command" | "none" | "oauth";
    probeUrl?: string;
    env?: Record<string, string>;
  }) => Promise<OmpModelsRunResult>;
  onRefreshCatalog: () => void;
  catalogLoading: boolean;
  catalogError: string;
  onDiagnostics?: (diagnostics: ModelDiagnostic[]) => void;
  onRequestEnvVar?: (key: string) => void;
  topLevel: Pick<Settings, "providerIcons" | "fallbackImageCountBudget">;
  onChangeTopLevel: (patch: Pick<Settings, "providerIcons" | "fallbackImageCountBudget">) => void;
  onApplySettings: (patch: Partial<Settings>) => Promise<boolean>;
  referencesOf: (target: { provider: string; model?: string }) => import("../../lib/modelReferences").ReferenceHit[];
  onClearModelReferences: (target: { provider: string; model?: string }) => void;
  appVersion: string;
}

export function statusClass(tone: "ok" | "warn" | "err" | "muted" | "accent"): string {
  return `mdl-tag is-${tone}`;
}

export function formatTokens(value?: number): string {
  if (value === undefined) return "—";
  if (value >= 1_000_000 && value % 1_000_000 === 0) return `${value / 1_000_000}M`;
  if (value >= 1024 && value % 1024 === 0) return `${value / 1024}K`;
  return String(value);
}

export function shortTime(iso?: string): string {
  if (!iso) return "";
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleString();
}
