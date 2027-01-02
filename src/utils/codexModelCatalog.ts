import { parse } from "smol-toml";
import type { CodexCatalogModel } from "@/types";

export function hasManualCodexCatalog(config: string): boolean {
  try {
    const doc = parse(config);
    const providers = doc.model_providers as
      | Record<string, Record<string, unknown>>
      | undefined;
    const provider = providers?.[String(doc.model_provider)];
    // Invalid drafts are not a safe basis for probing with a credential.
    if (!provider) return true;
    const local = doc.model_catalog_json;
    const generated =
      typeof local === "string" &&
      local.split(/[\\/]/).pop() === "tuzi-switch-model-catalog.json";
    return (
      provider.model_catalog_url !== undefined ||
      (local !== undefined && !generated)
    );
  } catch {
    return true;
  }
}

/** Additive JSON metadata: absent flag stays off; preserve forward-compatible fields. */
export function buildCodexModelCatalog(
  previous: unknown,
  models: CodexCatalogModel[],
  remote: boolean,
): Record<string, unknown> | undefined {
  const catalog =
    previous && typeof previous === "object" && !Array.isArray(previous)
      ? ({ ...previous } as Record<string, unknown>)
      : {};
  if (models.length) catalog.models = models;
  else delete catalog.models;
  if (remote) catalog.useRemoteCatalogUrl = true;
  else delete catalog.useRemoteCatalogUrl;
  return Object.keys(catalog).length ? catalog : undefined;
}
