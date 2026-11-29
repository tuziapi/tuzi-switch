// Synthetic preview: no real credentials, subprocesses, downloads or tool configuration writes.
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { mockIPC } from "@tauri-apps/api/mocks";
import { Marketplace } from "@/components/marketplace/Marketplace";
import type { MarketplaceKind } from "@/config/marketplace";
import { Toaster } from "sonner";
import i18n from "@/i18n";
import "@/index.css";
await i18n.changeLanguage("zh");
const records: Record<string, any> = { mcp: {}, skills: [], prompts: {} };
mockIPC((cmd, raw) => {
  const args = raw as any;
  if (cmd === "get_mcp_servers") return records.mcp;
  if (cmd === "get_installed_skills") return records.skills;
  if (cmd === "get_prompts") return records.prompts[args.app] || {};
  if (cmd === "validate_mcp_command") return true;
  if (cmd === "marketplace_node_version") return "v24.14.0";
  if (cmd === "upsert_mcp_server") {
    records.mcp[args.server.id] = args.server;
    return;
  }
  if (cmd === "install_skill_unified") {
    const s = {
      ...args.skill,
      id: args.skill.key,
      directory: args.skill.directory.split("/").pop(),
      apps: { [args.currentApp]: true },
    };
    records.skills.push(s);
    return s;
  }
  if (cmd === "toggle_mcp_app") {
    records.mcp[args.serverId].apps[args.app] = args.enabled;
    return;
  }
  if (cmd === "toggle_skill_app") return true;
  if (cmd === "upsert_prompt") {
    records.prompts[args.app] ||= {};
    records.prompts[args.app][args.id] = args.prompt;
    return;
  }
  if (cmd === "open_external") return;
  throw new Error("Unsupported synthetic command: " + cmd);
});
function Preview() {
  const [kind, setKind] = useState<MarketplaceKind>(
    (new URLSearchParams(location.search).get("kind") as MarketplaceKind) ||
      "skill",
  );
  const [dark, setDark] = useState(false);
  return (
    <main className="mx-auto flex h-screen max-w-[1440px] flex-col bg-background text-foreground">
      <header className="flex flex-wrap items-center gap-3 border-b px-6 py-4">
        <strong className="mr-auto">
          兔子助手{" "}
          <span className="ml-2 text-xs font-normal text-muted-foreground">
            精选广场 · 合成交互预览
          </span>
        </strong>
        {(["mcp", "skill", "prompt"] as const).map((k) => (
          <button
            key={k}
            className={`rounded-lg px-3 py-2 text-sm ${kind === k ? "bg-primary text-primary-foreground" : "bg-muted"}`}
            onClick={() => setKind(k)}
          >
            {k === "mcp" ? "MCP" : k === "skill" ? "Skills" : "提示词"}
          </button>
        ))}
        <button
          className="rounded-lg border px-3 py-2 text-sm"
          onClick={() => {
            document.documentElement.classList.toggle("dark", !dark);
            setDark(!dark);
          }}
        >
          深浅色
        </button>
      </header>
      <div className="flex min-h-0 flex-1 flex-col px-6 pt-5">
        <Marketplace key={kind} kind={kind} currentApp="codex" />
      </div>
      <Toaster />
    </main>
  );
}
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider
    client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
  >
    <Preview />
  </QueryClientProvider>,
);
