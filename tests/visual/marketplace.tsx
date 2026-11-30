// Synthetic preview: no real credentials, subprocesses, downloads or tool configuration writes.
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { mockIPC } from "@tauri-apps/api/mocks";
import UnifiedMcpPanel from "@/components/mcp/UnifiedMcpPanel";
import UnifiedSkillsPanel from "@/components/skills/UnifiedSkillsPanel";
import PromptPanel from "@/components/prompts/PromptPanel";
import { Network, Wrench, FileText } from "lucide-react";
import type { MarketplaceKind } from "@/config/marketplace";
import { Toaster } from "sonner";
import i18n from "@/i18n";
import "@/index.css";
await i18n.changeLanguage("zh");
const records: Record<string, any> = { mcp: {}, skills: [], prompts: {} };
let managedReady = false;
let runtimeAttempts = 0;
mockIPC((cmd, raw) => {
  const args = raw as any;
  if (cmd === "check_skill_environment") return args.dependencies.map((id: string) => ({
    id, available: id === "python", path: id === "python" ? "/synthetic/python3" : null,
    detail: id === "python" ? "合成检查：本机可用，目标项目仍需核对。" : "合成检查：未检测到。",
  }));
  if (cmd === "get_mcp_servers") return records.mcp;
  if (cmd === "get_installed_skills") return records.skills;
  if (cmd === "get_current_prompt_file_content") return null;
  if (cmd === "tuzi_mcp_status")
    return { phase: "not_configured", configured: false, busy: false };
  if (cmd === "get_prompts") return records.prompts[args.app] || {};
  if (cmd === "validate_mcp_command") return true;
  if (cmd === "marketplace_node_version") return "v24.14.0";
  if (cmd === "marketplace_runtime_status" || cmd === "install_marketplace_runtime") {
    if (cmd === "install_marketplace_runtime") {
      runtimeAttempts += 1;
      if (new URLSearchParams(location.search).has("runtimeFail") && runtimeAttempts === 1)
        throw new Error("Synthetic download failure");
      managedReady = true;
    }
    return { ready: managedReady, supported: true, version: "v24.22.3",
      command: managedReady ? "/synthetic/runtime/bin/node" : null,
      argsPrefix: managedReady ? ["/synthetic/runtime/lib/node_modules/npm/bin/npx-cli.js"] : [],
      envPath: managedReady ? "/synthetic/runtime/bin:/usr/bin" : null };
  }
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
      <div className="flex min-h-0 flex-1">
        <aside className="w-52 shrink-0 border-r bg-muted/30 p-3">
          <p className="px-3 pb-2 text-xs text-muted-foreground">工作区</p>
          {(["mcp", "skill", "prompt"] as const).map((k) => {
            const Icon =
              k === "mcp" ? Network : k === "skill" ? Wrench : FileText;
            return (
              <button
                key={k}
                aria-pressed={kind === k}
                className={`mb-1 flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm ${kind === k ? "bg-muted font-medium" : "text-muted-foreground hover:bg-muted/60"}`}
                onClick={() => setKind(k)}
              >
                <Icon size={17} />
                {k === "mcp"
                  ? "MCP 管理"
                  : k === "skill"
                    ? "Skills 管理"
                    : "提示词"}
              </button>
            );
          })}
        </aside>
        <section className="flex min-w-0 flex-1 flex-col overflow-hidden pt-5">
          <div className="flex items-center justify-between gap-4 px-6 pb-4">
            <div>
              <h1 className="text-xl font-semibold">
                {kind === "mcp"
                  ? "MCP 管理"
                  : kind === "skill"
                    ? "Skills 管理"
                    : "提示词"}
              </h1>
              <p className="mt-1 text-xs text-muted-foreground">
                实际管理页组件 · 演示数据 · 当前工具 Codex
              </p>
            </div>
            <div
              id="marketplace-header-tabs"
              className="shrink-0 empty:hidden"
            />
          </div>
          {kind === "mcp" ? (
            <UnifiedMcpPanel onOpenChange={() => {}} />
          ) : kind === "skill" ? (
            <UnifiedSkillsPanel currentApp="codex" onOpenDiscovery={() => {}} />
          ) : (
            <PromptPanel open appId="codex" onOpenChange={() => {}} />
          )}
        </section>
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
