import { personalizationCatalog } from "./personalization";
import raw from "./catalog.json";
import { promptCatalog } from "./prompts";
import type { CatalogEntry } from "./types";
export * from "./types";
export const marketplaceCatalog: CatalogEntry[] = [
  ...(raw as CatalogEntry[]),
  ...personalizationCatalog,
  ...promptCatalog,
];
