/**
 * Runs under Bun next to the embedded omp sources (compiled to out/<variant>/electron/omp/models-io-helper.js).
 * Parses user-provided models.yml with the vendored YAML parser + omp schema and returns
 * OmpBuddy's provider draft shape plus any fields omp would reject.
 */
import * as path from "node:path";
import { pathToFileURL } from "node:url";

interface ParsedResult {
  ok: boolean;
  error?: string;
  providers?: Array<Record<string, unknown>>;
  providerIcons?: Record<string, string>;
  fallbackImageCountBudget?: number | "off";
  unknownKeys: string[];
}

async function main(): Promise<void> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk));
  const text = Buffer.concat(chunks).toString("utf8");
  const cliPath = process.argv[2];
  if (!cliPath) throw new Error("missing omp cli path");
  const srcDir = path.dirname(path.resolve(cliPath));
  const vendorRoot = path.resolve(srcDir, "../../..");
  const load = async (relative: string): Promise<unknown> =>
    import(pathToFileURL(path.join(vendorRoot, relative)).href);

  const yaml = (await load("node_modules/yaml/dist/index.js")) as {
    parse: (input: string) => unknown;
  };
  const bundle = (await load("packages/coding-agent/src/config/models-config-schema-bundle.ts")) as {
    getModelsConfigSchema: () => (value: unknown) => unknown;
    getModelsConfigSchemaBundle: () => {
      ModelsConfigSchema: {
        props: Array<{ key: string; value: { ir: { index: { schema: { props: Array<{ key: string }> } } } } }>;
      };
    };
  };
  const config = (await load("packages/coding-agent/src/config/models-config.ts")) as {
    getUnknownCompatKeys: (value: unknown) => string[];
  };

  const parsed = yaml.parse(text);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("__MODELS_YML_NOT_MAPPING__");
  }
  const raw = parsed as Record<string, unknown>;
  const unknownKeys: string[] = [];
  for (const key of Object.keys(raw)) {
    if (!["providers", "providerIcons", "fallbackImageCountBudget"].includes(key)) unknownKeys.push(key);
  }
  const validated = bundle.getModelsConfigSchema()(raw);
  if (validated instanceof Error) {
    const out: ParsedResult = { ok: false, error: validated.message, unknownKeys };
    process.stdout.write(`${JSON.stringify(out)}\n`);
    return;
  }
  const value = validated as Record<string, unknown>;
  unknownKeys.push(...config.getUnknownCompatKeys(value));
  const providerSchema = bundle.getModelsConfigSchemaBundle().ModelsConfigSchema.props.find((p) => p.key === "providers");
  const knownProviderKeys = new Set(providerSchema?.value.ir.index.schema.props.map((p) => p.key) ?? []);
  const providers: Array<Record<string, unknown>> = [];
  for (const [id, entry] of Object.entries((value.providers ?? {}) as Record<string, unknown>)) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      unknownKeys.push(`providers.${id}`);
      continue;
    }
    for (const key of Object.keys(entry)) {
      if (!knownProviderKeys.has(key)) unknownKeys.push(`providers.${id}.${key}`);
    }
    providers.push({ id, ...(entry as Record<string, unknown>) });
  }
  const out: ParsedResult = {
    ok: true,
    providers,
    ...(value.providerIcons ? { providerIcons: value.providerIcons as Record<string, string> } : {}),
    ...(value.fallbackImageCountBudget !== undefined
      ? { fallbackImageCountBudget: value.fallbackImageCountBudget as number | "off" }
      : {}),
    unknownKeys: [...new Set(unknownKeys)],
  };
  process.stdout.write(`${JSON.stringify(out)}\n`);
}

main().catch((err) => {
  const out: ParsedResult = { ok: false, error: err instanceof Error ? err.message : String(err), unknownKeys: [] };
  process.stdout.write(`${JSON.stringify(out)}\n`);
  process.exitCode = 1;
});
