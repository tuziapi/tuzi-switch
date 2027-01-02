import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { NativeTool } from "@/lib/api/nativeTools";
import { Input } from "@/components/ui/input";
import { ModelInputWithFetch } from "./forms/shared";
import { useFetchedModels } from "./forms/hooks/useFetchedModels";
import type { ModelProtocol } from "@/lib/modelCatalog";
import {
  getMcodeApiKey,
  setMcodeApiKey,
  mcodeApiKeyIndex,
} from "@/utils/mcodeApiKeys";

const record = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const text = (value: unknown) => (typeof value === "string" ? value : "");

export function readNativeConnection(
  tool: NativeTool,
  raw: string,
  editingKeyIndex?: number,
) {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
      return null;
    const config = record(parsed),
      options = record(config.options);
    const first = Array.isArray(config.models) ? record(config.models[0]) : {};
    return {
      config,
      keyIndex: editingKeyIndex ?? mcodeApiKeyIndex(options),
      baseUrl: text(
        tool === "grokbuild"
          ? config.base_url
          : tool === "pi"
            ? config.baseUrl
            : options.baseURL,
      ),
      apiKey: text(
        tool === "grokbuild"
          ? config.api_key
          : tool === "pi"
            ? config.apiKey
            : tool === "mcode"
              ? getMcodeApiKey(options, editingKeyIndex)
              : options.apiKey,
      ),
      model:
        tool === "grokbuild"
          ? text(config.model)
          : tool === "pi"
            ? text(first.id)
            : (Object.keys(record(config.models))[0] ?? ""),
      api: text(tool === "grokbuild" ? config.api_backend : config.api),
    };
  } catch {
    return null;
  }
}

/** Patch only the native field the user edited; preserve unknown settings. */
export function patchNativeConnection(
  tool: NativeTool,
  raw: string,
  field: "baseUrl" | "apiKey" | "model",
  value: string,
  editingModel?: string,
  editingKeyIndex?: number,
): string | null {
  const state = readNativeConnection(tool, raw);
  if (!state) return null;
  const config = state.config;
  if (field !== "model") {
    if (tool === "grokbuild")
      config[field === "baseUrl" ? "base_url" : "api_key"] = value;
    else if (tool === "pi") config[field] = value;
    else if (tool === "mcode" && field === "apiKey")
      config.options = setMcodeApiKey(
        record(config.options),
        value,
        editingKeyIndex,
      );
    else
      config.options = {
        ...record(config.options),
        [field === "baseUrl" ? "baseURL" : "apiKey"]: value,
      };
  } else if (tool === "grokbuild") config.model = value;
  else if (tool === "pi") {
    const models = Array.isArray(config.models) ? [...config.models] : [];
    models[0] = { ...record(models[0]), id: value };
    config.models = models;
  } else {
    const models = record(config.models);
    const currentModel = editingModel ?? state.model;
    if (
      editingModel !== undefined &&
      Object.keys(models).length > 0 &&
      !Object.prototype.hasOwnProperty.call(models, currentModel)
    )
      return null;
    if (
      value !== currentModel &&
      Object.prototype.hasOwnProperty.call(models, value)
    )
      return null;
    config.models = Object.fromEntries(
      // An empty ID is still an existing entry while the user clears/retypes it.
      Object.keys(models).length > 0
        ? Object.entries(models).map(([id, data]) => [
            id === currentModel ? value : id,
            data,
          ])
        : [[value, {}]],
    );
  }
  return JSON.stringify(config, null, 2);
}

export function NativeProviderConnectionFields({
  tool,
  value,
  onChange,
  disabled,
}: {
  tool: NativeTool;
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
}) {
  const { t } = useTranslation();
  const [error, setError] = useState(false);
  // JSON object enumeration moves integer keys first. Keep the editing target
  // across our own changes, but re-read it when an external raw config arrives.
  const lastEdit = useRef<{
    tool: NativeTool;
    raw: string;
    model: string;
    keyIndex: number;
  }>();
  const ownUpdate =
    lastEdit.current?.tool === tool && lastEdit.current.raw === value;
  const state = readNativeConnection(
    tool,
    value,
    ownUpdate ? lastEdit.current?.keyIndex : undefined,
  );
  if (
    state &&
    lastEdit.current?.tool === tool &&
    lastEdit.current.raw === value
  )
    state.model = lastEdit.current.model;
  else lastEdit.current = undefined;
  const indirectCredential =
    !!state &&
    (/^(?:[A-Z][A-Z0-9_]+|!.*)$/.test(state.apiKey) ||
      /\$|\{env:|\{file:/.test(state.apiKey));
  const { fetchedModels, isFetchingModels, handleFetchModels } =
    useFetchedModels(
      state?.baseUrl ?? "",
      indirectCredential ? "" : (state?.apiKey ?? ""),
      false,
      undefined,
      `${tool}:${state?.api}`,
    );
  if (!state) return null;
  const protocol: ModelProtocol | undefined = /anthropic/.test(state.api)
    ? "anthropic"
    : /responses/.test(state.api)
      ? "responses"
      : /chat|completions/.test(state.api)
        ? "chat"
        : /gemini/.test(state.api)
          ? "gemini"
          : undefined;
  const update = (field: "baseUrl" | "apiKey" | "model", next: string) => {
    const patched = patchNativeConnection(
      tool,
      value,
      field,
      next,
      state.model,
      state.keyIndex,
    );
    setError(patched === null);
    if (patched !== null) {
      lastEdit.current = {
        tool,
        raw: patched,
        model: field === "model" ? next : state.model,
        keyIndex: state.keyIndex,
      };
      onChange(patched);
    }
  };
  return (
    <fieldset
      disabled={disabled}
      className="space-y-4 rounded-2xl border border-border p-4"
    >
      <legend className="px-1 text-sm font-medium">
        {t("providerWorkspace.connection")}
      </legend>
      <label className="block text-xs">
        {t("providerWorkspace.primaryEndpoint")}
        <Input
          value={state.baseUrl}
          onChange={(e) => update("baseUrl", e.target.value)}
          className="mt-1 rounded-xl"
        />
      </label>
      <label className="block text-xs">
        API Key
        <Input
          type="password"
          autoComplete="off"
          value={state.apiKey}
          onChange={(e) => update("apiKey", e.target.value)}
          className="mt-1 rounded-xl"
        />
      </label>
      <label htmlFor={`native-model-${tool}`} className="block text-xs">
        {t("providerWorkspace.currentModel")}
      </label>
      <ModelInputWithFetch
        id={`native-model-${tool}`}
        value={state.model}
        onChange={(id) => update("model", id)}
        fetchedModels={fetchedModels}
        isLoading={isFetchingModels}
        onFetch={indirectCredential ? undefined : handleFetchModels}
        protocol={protocol}
      />
      {indirectCredential && (
        <p className="text-xs text-muted-foreground">
          {t("providerWorkspace.indirectCredential")}
        </p>
      )}
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {t("providerWorkspace.modelCollision")}
        </p>
      )}
    </fieldset>
  );
}
