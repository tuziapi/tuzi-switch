import { useMemo, type ReactNode } from "react";
import {
  BarChart3,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Brain,
  Cpu,
  FolderOpen,
  History,
  KeyRound,
  LayoutDashboard,
  MessageSquareText,
  Network,
  Shield,
  SlidersHorizontal,
  Wrench,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import type { VisibleApps } from "@/types";
import type { AppId } from "@/lib/api";
import { ProviderIcon } from "@/components/ProviderIcon";
import { TuziAccountIcon } from "@/components/icons/TuziAccountIcon";
import { OpentuIcon } from "@/components/icons/OpentuIcon";
import { cn } from "@/lib/utils";
import directSiteIcon from "@/assets/tuzi-direct-rabbit.png";
import shopIcon from "@/assets/tuzi-shop.png";

export type TuziView =
  | "account"
  | "creative"
  | "direct"
  | "shop"
  | "providers"
  | "settings"
  | "prompts"
  | "skills"
  | "mcp"
  | "agents"
  | "universal"
  | "sessions"
  | "workspace"
  | "openclawEnv"
  | "openclawTools"
  | "openclawAgents"
  | "hermesMemory"
  | "grokbuild"
  | "pi"
  | "mcode"
  | "auth"
  | "usage";

export interface TuziSidebarProps {
  modeSwitch?: ReactNode;
  presentation?: "sidebar" | "menu";
  activeApp: AppId;
  currentView: TuziView | string;
  visibleApps: VisibleApps;
  topOffset: number;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  onSwitchApp: (app: AppId) => void;
  onNavigate: (view: TuziView) => void;
  onOpenSettings: () => void;
}

const APP_ORDER: AppId[] = [
  "claude",
  "claude-desktop",
  "codex",
  "gemini",
  "opencode",
  "openclaw",
  "hermes",
  "workbuddy",
];

const APP_NAMES: Record<AppId, string> = {
  claude: "Claude Code",
  "claude-desktop": "Claude Desktop",
  codex: "Codex",
  gemini: "Gemini CLI",
  opencode: "OpenCode",
  openclaw: "OpenClaw",
  hermes: "Hermes",
  workbuddy: "WorkBuddy",
};

export function TuziSidebar({
  modeSwitch,
  presentation = "sidebar",
  activeApp,
  currentView,
  visibleApps,
  topOffset,
  collapsed,
  onToggleCollapsed,
  onSwitchApp,
  onNavigate,
  onOpenSettings,
}: TuziSidebarProps) {
  const { t } = useTranslation();
  const apps = useMemo(
    () => APP_ORDER.filter((app) => visibleApps[app]),
    [visibleApps],
  );
  const isNativePage = ["grokbuild", "pi", "mcode"].includes(currentView);
  const isAppPage = currentView === "providers";

  const itemClass = (selected: boolean) =>
    cn(
      "group flex h-9 w-full items-center rounded-lg text-[13px] transition-colors",
      collapsed ? "justify-center px-2" : "gap-3 px-3",
      selected
        ? "bg-foreground/[0.08] font-medium text-foreground"
        : "text-muted-foreground hover:bg-foreground/[0.05] hover:text-foreground",
    );

  const navigateApp = (app: AppId) => {
    onSwitchApp(app);
    onNavigate("providers");
  };

  return (
    <aside
      className={cn(
        "flex flex-col pt-3",
        presentation === "menu"
          ? "w-full min-h-0 flex-1 bg-popover"
          : "fixed left-0 z-30 border-r border-border bg-muted/45 transition-[width] duration-200",
        presentation === "sidebar" && (collapsed ? "w-[68px]" : "w-[228px]"),
      )}
      style={
        presentation === "sidebar" ? { top: topOffset, bottom: 0 } : undefined
      }
      aria-label="应用导航"
    >
      <div
        className={cn(
          "flex shrink-0 items-center px-3",
          collapsed ? "justify-center" : "justify-between",
        )}
      >
        {!collapsed && (
          <button
            type="button"
            aria-label="兔子助手，返回首页"
            title="返回首页"
            onClick={() => onNavigate("providers")}
            className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg px-1 py-1 text-left transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center">
              <TuziAccountIcon size={32} />
            </span>
            <div className="min-w-0">
              <div className="truncate text-[14px] font-semibold">兔子助手</div>
              <div className="truncate text-[10px] text-muted-foreground">
                Assistant workspace
              </div>
            </div>
          </button>
        )}
        <button
          type="button"
          aria-label={
            presentation === "menu"
              ? "向上收起导航"
              : collapsed
                ? "展开侧栏"
                : "收起侧栏"
          }
          title={
            presentation === "menu"
              ? "向上收起导航"
              : collapsed
                ? "展开侧栏"
                : "收起侧栏"
          }
          onClick={onToggleCollapsed}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground"
        >
          {presentation === "menu" ? (
            <ChevronUp className="h-4 w-4" />
          ) : collapsed ? (
            <ChevronRight className="h-4 w-4" />
          ) : (
            <ChevronLeft className="h-4 w-4" />
          )}
        </button>
      </div>

      {presentation === "sidebar" && modeSwitch && (
        <div
          className={cn(
            "tuzi-sidebar-mode",
            collapsed && "tuzi-sidebar-mode--collapsed",
          )}
        >
          {modeSwitch}
        </div>
      )}
      <div className="mt-5 shrink-0 px-2">
        <div className="space-y-1">
          <button
            type="button"
            onClick={() => onNavigate("account")}
            className={itemClass(currentView === "account")}
            title={t("navigation.account")}
            aria-label={t("navigation.account")}
            aria-current={currentView === "account" ? "page" : undefined}
          >
            <TuziAccountIcon size={18} aria-hidden="true" />
            {!collapsed && (
              <span className="truncate">{t("navigation.account")}</span>
            )}
          </button>
          {(!modeSwitch || presentation === "menu") && (
            <button
              type="button"
              onClick={() => onNavigate("creative")}
              className={itemClass(currentView === "creative")}
              title="opentu 创作"
              aria-label="opentu 创作"
              aria-current={currentView === "creative" ? "page" : undefined}
            >
              <OpentuIcon size={18} />
              {!collapsed && <span className="truncate">opentu 创作</span>}
            </button>
          )}
          {[
            {
              label: "直连站",
              view: "direct" as const,
              icon: directSiteIcon,
              red: true,
            },
            {
              label: "兔小店",
              view: "shop" as const,
              icon: shopIcon,
              red: false,
            },
          ].map(({ label, view, icon, red }) => (
            <button
              key={view}
              type="button"
              className={itemClass(currentView === view)}
              aria-current={currentView === view ? "page" : undefined}
              title={label}
              aria-label={label}
              onClick={() => onNavigate(view)}
            >
              <img
                src={icon}
                width={18}
                height={18}
                alt=""
                aria-hidden="true"
                draggable={false}
                className="h-[18px] w-[18px] shrink-0 object-contain"
                style={
                  red
                    ? { filter: "hue-rotate(145deg) saturate(1.1)" }
                    : undefined
                }
              />
              {!collapsed && <span className="truncate">{label}</span>}
            </button>
          ))}
        </div>
      </div>

      <div
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-2"
        aria-label="工具与工作区"
      >
        <div className="space-y-1">
          {!collapsed && (
            <div className="px-3 pb-1 pt-4 text-[10px] font-medium uppercase tracking-[0.12em] text-muted-foreground/70">
              {t("navigation.tools")}
            </div>
          )}
          {apps.map((app) => (
            <button
              key={app}
              type="button"
              onClick={() => navigateApp(app)}
              className={itemClass(isAppPage && activeApp === app)}
              title={APP_NAMES[app]}
              aria-label={APP_NAMES[app]}
              aria-current={isAppPage && activeApp === app ? "page" : undefined}
            >
              <ProviderIcon
                icon={
                  app === "codex"
                    ? "openai"
                    : app === "claude-desktop"
                      ? "claude"
                      : app
                }
                name={APP_NAMES[app]}
                size={18}
              />
              {!collapsed && <span className="truncate">{APP_NAMES[app]}</span>}
            </button>
          ))}
          {(["grokbuild", "pi", "mcode"] as const).map((tool) => {
            const name = {
              grokbuild: "Grok Build",
              pi: "Pi",
              mcode: "MiniMax Code",
            }[tool];
            return (
              <button
                key={tool}
                type="button"
                aria-label={name}
                title={name}
                aria-current={currentView === tool ? "page" : undefined}
                className={itemClass(currentView === tool)}
                onClick={() => onNavigate(tool)}
              >
                <ProviderIcon
                  icon={
                    tool === "mcode"
                      ? "minimax"
                      : tool === "grokbuild"
                        ? "grok"
                        : undefined
                  }
                  name={name}
                  size={18}
                />
                {!collapsed && <span>{name}</span>}
              </button>
            );
          })}
        </div>

        <nav
          className="mt-5 space-y-1 shrink-0"
          aria-label={t("navigation.workspace")}
        >
          {!collapsed && (
            <div className="px-3 pb-1 text-[10px] font-medium uppercase tracking-[0.12em] text-muted-foreground/70">
              {t("navigation.workspace")}
            </div>
          )}
          {[
            { view: "mcp", label: t("mcp.title"), icon: Network },
            { view: "skills", label: t("skills.title"), icon: Wrench },
            {
              view: "prompts",
              label: t("navigation.prompts"),
              icon: MessageSquareText,
            },
            {
              view: "sessions",
              label: t("sessionManager.title"),
              icon: History,
            },
            { view: "auth", label: t("navigation.auth"), icon: KeyRound },
            {
              view: "usage",
              label: t("navigation.localUsage"),
              icon: BarChart3,
            },
            { view: "agents", label: t("agents.title"), icon: Cpu },
            {
              view: "universal",
              label: t("universalProvider.title", {
                defaultValue: "统一供应商",
              }),
              icon: LayoutDashboard,
            },
          ].map(({ view, label, icon: Icon }) => {
            const selected =
              currentView === view ||
              (view === "skills" && currentView === "skillsDiscovery");
            return (
              <button
                key={view}
                type="button"
                onClick={() => onNavigate(view as TuziView)}
                className={itemClass(selected)}
                title={label}
                aria-label={label}
                aria-current={selected ? "page" : undefined}
              >
                <Icon className="h-[18px] w-[18px] shrink-0" />
                {!collapsed && (
                  <>
                    <span className="truncate">{label}</span>
                  </>
                )}
              </button>
            );
          })}
        </nav>

        {!isNativePage && activeApp === "openclaw" && (
          <div className="mt-5 space-y-1">
            {!collapsed && (
              <div className="px-3 pb-1 text-[10px] font-medium uppercase tracking-[0.12em] text-muted-foreground/70">
                OpenClaw
              </div>
            )}
            <button
              type="button"
              onClick={() => onNavigate("workspace")}
              aria-label={t("workspace.title")}
              aria-current={currentView === "workspace" ? "page" : undefined}
              className={itemClass(currentView === "workspace")}
              title={t("workspace.title")}
            >
              <FolderOpen className="h-[18px] w-[18px]" />
              {!collapsed && <span>{t("workspace.title")}</span>}
            </button>
            <button
              type="button"
              onClick={() => onNavigate("openclawEnv")}
              aria-label={t("openclaw.env.title")}
              aria-current={currentView === "openclawEnv" ? "page" : undefined}
              className={itemClass(currentView === "openclawEnv")}
              title={t("openclaw.env.title")}
            >
              <KeyRound className="h-[18px] w-[18px]" />
              {!collapsed && <span>{t("openclaw.env.title")}</span>}
            </button>
            <button
              type="button"
              onClick={() => onNavigate("openclawTools")}
              aria-label={t("openclaw.tools.title")}
              aria-current={
                currentView === "openclawTools" ? "page" : undefined
              }
              className={itemClass(currentView === "openclawTools")}
              title={t("openclaw.tools.title")}
            >
              <Shield className="h-[18px] w-[18px]" />
              {!collapsed && <span>{t("openclaw.tools.title")}</span>}
            </button>
            <button
              type="button"
              onClick={() => onNavigate("openclawAgents")}
              aria-label={t("openclaw.agents.title")}
              aria-current={
                currentView === "openclawAgents" ? "page" : undefined
              }
              className={itemClass(currentView === "openclawAgents")}
              title={t("openclaw.agents.title")}
            >
              <Cpu className="h-[18px] w-[18px]" />
              {!collapsed && <span>{t("openclaw.agents.title")}</span>}
            </button>
          </div>
        )}
        {!isNativePage && activeApp === "hermes" && (
          <div className="mt-5 space-y-1">
            {!collapsed && (
              <div className="px-3 pb-1 text-[10px] font-medium uppercase tracking-[0.12em] text-muted-foreground/70">
                Hermes
              </div>
            )}
            <button
              type="button"
              onClick={() => onNavigate("hermesMemory")}
              aria-label={t("hermes.memory.title")}
              aria-current={currentView === "hermesMemory" ? "page" : undefined}
              className={itemClass(currentView === "hermesMemory")}
              title={t("hermes.memory.title")}
            >
              <Brain className="h-[18px] w-[18px]" />
              {!collapsed && <span>{t("hermes.memory.title")}</span>}
            </button>
          </div>
        )}
      </div>

      <div className="shrink-0 space-y-1 border-t border-border p-2">
        <button
          type="button"
          onClick={onOpenSettings}
          className={itemClass(currentView === "settings")}
          title={t("common.settings")}
          aria-label={t("common.settings")}
          aria-current={currentView === "settings" ? "page" : undefined}
        >
          <SlidersHorizontal className="h-[18px] w-[18px]" />
          {!collapsed && <span>{t("common.settings")}</span>}
        </button>
      </div>
    </aside>
  );
}
