type McodeApiKeyEntry = {
  id?: string;
  key: string;
  enabled?: boolean;
  [field: string]: unknown;
};

type Options = Record<string, unknown>;

const isEntry = (value: unknown): value is McodeApiKeyEntry =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as McodeApiKeyEntry).key === "string";

export function mcodeApiKeyIndex(options: Options | undefined): number {
  const list = options?.apiKeys;
  if (!Array.isArray(list)) return -1;
  const enabled = list.findIndex(
    (entry) =>
      isEntry(entry) && entry.key.trim().length > 0 && entry.enabled !== false,
  );
  return enabled >= 0
    ? enabled
    : list.findIndex((entry) => isEntry(entry) && entry.key.trim().length > 0);
}

export function getMcodeApiKey(
  options: Options | undefined,
  editingIndex?: number,
): string {
  const index = editingIndex ?? mcodeApiKeyIndex(options);
  const key =
    index >= 0
      ? (options!.apiKeys as McodeApiKeyEntry[])[index].key
      : options?.apiKey;
  return typeof key === "string" ? key : "";
}

/** Replace the active key while preserving all other entries and metadata. */
export function setMcodeApiKey<T extends Options>(
  options: T,
  apiKey: string,
  editingIndex?: number,
): T {
  const index = editingIndex ?? mcodeApiKeyIndex(options);
  if (index < 0) return { ...options, apiKey };
  const apiKeys = (options.apiKeys as unknown[]).map((entry, i) => {
    if (i !== index || !isEntry(entry)) return entry;
    const { id: _id, ...rest } = entry;
    return { ...rest, key: apiKey, enabled: true };
  });
  return { ...options, apiKey, apiKeys };
}
