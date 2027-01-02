// Actual application components with synthetic IPC. No real credentials or writes.
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { ProviderList } from "@/components/providers/ProviderList";
import {
  ProviderForm,
  type ProviderFormValues,
} from "@/components/providers/forms/ProviderForm";
import { ProviderConnectionBar } from "@/components/providers/ProviderConnectionBar";
import { Button } from "@/components/ui/button";
import { Toaster } from "sonner";
import type { Provider } from "@/types";
import type { AppId } from "@/lib/api";
import i18n from "@/i18n";
import "@/index.css";
import "@/components/shell/workspace-pages.css";

const params = new URLSearchParams(location.search);
await i18n.changeLanguage(params.get("lang") || "zh");
if (params.has("dark")) document.documentElement.classList.add("dark");
const appId = (params.get("tool") || "codex") as AppId;
const settings =
  appId === "codex"
    ? {
        auth: { OPENAI_API_KEY: "synthetic-preview-only" },
        config:
          'model = "gpt-6-astra"\nmodel_provider = "synthetic"\n[model_providers.synthetic]\nname = "Synthetic"\nbase_url = "https://synthetic.example/v1"\nenv_key = "SYNTHETIC_PREVIEW_ENV"\nwire_api = "responses"',
      }
    : appId === "gemini"
      ? {
          env: {
            GEMINI_API_KEY: "synthetic-preview-only",
            GOOGLE_GEMINI_BASE_URL: "https://synthetic.example",
            GEMINI_MODEL: "gemini-3-pro",
          },
        }
      : {
          env: {
            ANTHROPIC_AUTH_TOKEN: "synthetic-preview-only",
            ANTHROPIC_BASE_URL: "https://synthetic.example",
            ANTHROPIC_MODEL: "claude-sonnet-4-5",
          },
        };
const primary: Provider = {
  id: "demo",
  name: "兔子线路 · 开发",
  category: "custom",
  settingsConfig: settings,
  icon: "openai",
  meta: {
    custom_endpoints: Object.fromEntries(
      [
        "https://synthetic.example/v1",
        "https://backup-a.example/v1",
        "https://backup-b.example/v1",
      ].map((url) => [url, { url, addedAt: 0 }]),
    ),
  },
};
const providers: Record<string, Provider> = {
  demo: primary,
  backup: {
    ...primary,
    id: "backup",
    name: "备用线路 · 团队",
    meta: undefined,
  },
  coding: {
    id: "coding",
    name: "Codex 订阅",
    settingsConfig: { ...settings, auth: { OPENAI_API_KEY: "" } },
  },
};
mockWindows("main");
mockIPC((command, args) => {
  if (command === "probe_codex_remote_model_catalog") return "supported";
  if (command === "read_codex_provider_credential") return { apiKey: "synthetic-preview-only", migratedFrom: null };
  if (
    command === "fetch_models_for_config" ||
    command === "fetch_claude_desktop_models"
  )
    return [
      "gpt-6-astra",
      "gpt-6.2-astra",
      "gpt-6.3-astra",
      "claude-sonnet-4-5",
      "claude-sonnet-4-6",
      "gemini-3-pro",
      "gemini-3.1-pro",
    ].map((id) => ({
      id,
      ownedBy: "Synthetic catalog",
      supportedEndpointTypes: ["responses", "chat", "anthropic", "gemini"],
    }));
  if (command === "get_settings")
    return { commonConfigConfirmed: true, streamCheckConfirmed: false };
  if (command.includes("common_config")) return "";
  if (command === "get_custom_endpoints")
    return Object.values(primary.meta!.custom_endpoints!);
  if (command === "read_codex_env_key") return "synthetic-preview-only";
  if (command === "read_all_codex_env_keys") return {};
  if (command === "get_providers") return providers;
  if (command === "get_current_provider") return "demo";
  if (command.includes("failover_enabled")) return false;
  if (command === "get_provider_health") return null;
  if (command === "test_api_endpoints")
    return ((args as { urls: string[] }).urls ?? []).map((url, i) => ({
      url,
      latency: 32 + i * 25,
      status: 200,
    }));
  if (
    command.includes("endpoints") ||
    command.includes("queue") ||
    command.includes("catalog") ||
    command.includes("models") ||
    command.includes("accounts")
  )
    return [];
  if (command.includes("codex_subagent")) return { maxThreads: 6 };
  if (command === "plugin:event|listen") return 1;
  if (command === "plugin:event|unlisten") return;
  return null;
});
function Fixture() {
  const [editing, setEditing] = useState<Provider | null>(
    params.has("edit") ? primary : null,
  );
  const [creating, setCreating] = useState(params.has("new"));
  const [current, setCurrent] = useState("demo");
  const [mode, setMode] = useState<"direct" | "route">("direct");
  const [saved, setSaved] = useState<ProviderFormValues>();
  return (
    <main className="min-h-screen bg-muted/20 px-5 py-6 sm:px-10">
      <div className="mx-auto max-w-6xl space-y-5">
        <header className="flex items-center justify-between gap-4">
          <div>
            <p className="text-xs text-muted-foreground">兔子助手 · 合成预览</p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight">
              {appId === "codex" ? "Codex" : appId} 供应商
            </h1>
          </div>
          <Button
            className="rounded-xl"
            onClick={() => {
              if (editing || creating) {
                setEditing(null);
                setCreating(false);
              } else setCreating(true);
            }}
          >
            {editing || creating ? "返回列表" : "添加供应商"}
          </Button>
        </header>
        {editing || creating ? (
          <ProviderForm
            key={editing?.id ?? "new"}
            appId={appId}
            providerId={editing?.id}
            initialData={editing ? { ...editing } : undefined}
            onSubmit={(values) => {
              setSaved(values);
              if (editing)
                setEditing({
                  ...editing,
                  name: values.name,
                  settingsConfig: JSON.parse(values.settingsConfig),
                });
            }}
            onCancel={() => {
              setEditing(null);
              setCreating(false);
            }}
            submitLabel="保存配置"
          />
        ) : (
          <>
            <ProviderConnectionBar
              mode={mode}
              status={`当前连接 · ${providers[current]?.name}`}
              onChange={setMode}
              onOpenSettings={() => {}}
            />
            <ProviderList
              providers={providers}
              appId={appId}
              currentProviderId={current}
              onSwitch={(p) => setCurrent(p.id)}
              onEdit={setEditing}
              onDelete={() => {}}
              onDuplicate={() => {}}
              onOpenWebsite={() => {}}
            />
          </>
        )}
        {saved && (
          <p
            role="status"
            data-saved-model={JSON.parse(saved.settingsConfig).config ?? ""}
          >
            合成配置已保存
          </p>
        )}
      </div>
      <Toaster />
    </main>
  );
}
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider
    client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
  >
    <Fixture />
  </QueryClientProvider>,
);
