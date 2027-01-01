/**
 * Runs under Bun next to the embedded omp sources (compiled to out/<variant>/electron/omp/probe-helper.js).
 * Reuses omp's proxy / CA fetch wrapping so connection probes follow the same network path as the kernel.
 */
import * as path from "node:path";
import { pathToFileURL } from "node:url";
import { probeChatModel, probeProviderEndpoint } from "./models";
import type { CustomModelConfig, CustomProvider } from "../store";

interface ProbeRequest {
  kind: "endpoint" | "chat";
  provider: CustomProvider;
  model?: CustomModelConfig;
  modelId?: string;
  env: Record<string, string | undefined>;
  timeoutMs: number;
  credentialMode?: string;
  probeUrl?: string;
}

async function main(): Promise<void> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk));
  const cliPath = process.argv[2];
  if (!cliPath) throw new Error("missing omp cli path");
  const req = JSON.parse(Buffer.concat(chunks).toString("utf8")) as ProbeRequest;
  const srcDir = path.dirname(path.resolve(cliPath));
  const vendorRoot = path.resolve(srcDir, "../../..");
  const proxyModule = (await import(pathToFileURL(path.join(vendorRoot, "packages/ai/src/utils/proxy.ts")).href)) as {
    installGlobalProxyFetch: () => void;
    wrapFetchForProxy: (fetchImpl: typeof fetch, provider: string) => typeof fetch;
  };
  proxyModule.installGlobalProxyFetch();
  const fetchImpl = proxyModule.wrapFetchForProxy(fetch, req.provider.id || "default");
  const result = req.kind === "chat"
    ? await probeChatModel(
        req.provider,
        req.model ?? { id: req.modelId ?? "" },
        req.modelId ?? req.model?.id ?? "",
        req.env,
        req.timeoutMs,
        fetchImpl,
      )
    : await probeProviderEndpoint(
        req.provider,
        req.env,
        req.timeoutMs,
        fetchImpl,
        req.credentialMode,
        req.probeUrl,
      );
  process.stdout.write(`${JSON.stringify(result)}\n`);
}

main().catch((err) => {
  const message = err instanceof Error ? err.message : String(err);
  process.stdout.write(`${JSON.stringify({ ok: false, status: "failed", latencyMs: 0, code: "HELPER_ERROR", message })}\n`);
  process.exitCode = 1;
});
