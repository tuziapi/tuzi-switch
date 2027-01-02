import { EmbeddedSite } from "@/components/shell/EmbeddedSite";
import { CreativeWorkspace } from "@/features/creative/CreativeWorkspace";
import { WorkspaceModeSwitch } from "@/components/shell/WorkspaceModeSwitch";
import { useAnalyticsView } from "@/hooks/useAnalyticsView";
import { trackInteraction } from "@/lib/analytics";
import {
  Suspense,
  lazy,
  useEffect,
  useMemo,
  useState,
  useRef,
  useCallback,
} from "react";
import { useTranslation } from "react-i18next";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import { toast } from "sonner";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useQueryClient } from "@tanstack/react-query";
import {
  Plus,
  Settings,
  ArrowLeft,
  Minus,
  Maximize2,
  Minimize2,
  X,
  Book,
  Brain,
  Wrench,
  RefreshCw,
  History,
  BarChart2,
  Download,
  FolderArchive,
  Search,
  FolderOpen,
  KeyRound,
  Shield,
  Cpu,
  LayoutDashboard,
} from "lucide-react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { Provider, VisibleApps } from "@/types";
import type { EnvConflict } from "@/types/env";
import { useProvidersQuery, useSettingsQuery } from "@/lib/query";
import {
  providersApi,
  settingsApi,
  type AppId,
  type ProviderSwitchEvent,
} from "@/lib/api";
import { checkAllEnvConflicts, checkEnvConflicts } from "@/lib/api/env";
import { useProviderActions } from "@/hooks/useProviderActions";
import { openclawKeys, useOpenClawHealth } from "@/hooks/useOpenClaw";
import {
  hermesKeys,
  invalidateHermesProviderCaches,
  useOpenHermesWebUI,
} from "@/hooks/useHermes";
import { hermesApi } from "@/lib/api/hermes";
import { useProxyStatus } from "@/hooks/useProxyStatus";
import { useUsageCacheBridge } from "@/hooks/useUsageCacheBridge";
import { useLastValidValue } from "@/hooks/useLastValidValue";
import { extractErrorMessage } from "@/utils/errorUtils";
import { isTextEditableTarget } from "@/utils/domUtils";
import { cn } from "@/lib/utils";
import {
  isWindows,
  isLinux,
  isMac,
  DRAG_REGION_ATTR,
  DRAG_REGION_STYLE,
} from "@/lib/platform";
import { ConfigureTool } from "@/components/account/ConfigureTool";
import { TuziNativeToolDialog } from "@/components/providers/TuziNativeToolDialog";
import { isNativeTool, type NativeTool } from "@/lib/api/nativeTools";
import type { TuziTool, TuziProviderDraft } from "@/lib/tuziToolCompatibility";
import type { DesktopKey, DesktopPricing } from "@/lib/api/desktop";
import { AccountPage } from "@/components/account/AccountPage";
import { useAccount } from "@/lib/query/account";
import {
  TuziNavigation,
  WebsiteNavigationPanel,
} from "@/components/shell/TuziNavigation";
import type { TuziSidebarProps } from "@/components/shell/TuziSidebar";
import { TuziSidebarTransition } from "@/components/shell/TuziSidebarTransition";
import { WorkspaceScope } from "@/components/shell/WorkspaceScope";
import {
  WorkspaceAuthPage,
  WorkspaceUsagePage,
} from "@/components/shell/WorkspaceGlobalPages";
import {
  GLOBAL_WORKSPACE_VIEWS,
  WORKSPACE_SUPPORT,
  type WorkspaceTool,
} from "@/config/workspace";
import { ProviderIcon } from "@/components/ProviderIcon";
import "@/components/shell/workspace-pages.css";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { UpdateBadge } from "@/components/UpdateBadge";
import { CanvasUpdateNotice } from "@/components/CanvasUpdateNotice";
import { VersionHistory } from "@/components/version-history/VersionHistory";
import { EnvWarningBanner } from "@/components/env/EnvWarningBanner";
import { ProviderConnectionControls } from "@/components/providers/ProviderConnectionControls";
import {
  ClaudeLocalPanel,
  useClaudeLocalExitNotice,
} from "@/components/proxy/ClaudeLocalPanel";
import { ClaudeDesktopRouteToggle } from "@/components/proxy/ClaudeDesktopRouteToggle";
import { FailoverToggle } from "@/components/proxy/FailoverToggle";
import { DeepLinkImportDialog } from "@/components/DeepLinkImportDialog";
import { FirstRunNoticeDialog } from "@/components/FirstRunNoticeDialog";
import { McpIcon } from "@/components/BrandIcons";
import { Button } from "@/components/ui/button";
import {
  useDisableCurrentOmo,
  useDisableCurrentOmoSlim,
} from "@/lib/query/omo";
import OpenClawHealthBanner from "@/components/openclaw/OpenClawHealthBanner";

const TuziProviderDialog = lazy(() =>
  import("@/components/providers/TuziProviderDialog").then((m) => ({
    default: m.TuziProviderDialog,
  })),
);
const AddProviderDialog = lazy(() =>
  import("@/components/providers/AddProviderDialog").then((m) => ({
    default: m.AddProviderDialog,
  })),
);
const EditProviderDialog = lazy(() =>
  import("@/components/providers/EditProviderDialog").then((m) => ({
    default: m.EditProviderDialog,
  })),
);
const UsageScriptModal = lazy(() => import("@/components/UsageScriptModal"));
const ProviderList = lazy(() =>
  import("@/components/providers/ProviderList").then((m) => ({
    default: m.ProviderList,
  })),
);
const SettingsPage = lazy(() =>
  import("@/components/settings/SettingsPage").then((m) => ({
    default: m.SettingsPage,
  })),
);
const NativeToolPage = lazy(() =>
  import("@/components/providers/NativeToolPage").then((m) => ({
    default: m.NativeToolPage,
  })),
);
const SessionManagerPage = lazy(() =>
  import("@/components/sessions/SessionManagerPage").then((m) => ({
    default: m.SessionManagerPage,
  })),
);
const WorkspaceFilesPanel = lazy(
  () => import("@/components/workspace/WorkspaceFilesPanel"),
);
const ToolsPanel = lazy(() => import("@/components/openclaw/ToolsPanel"));
const UnifiedMcpPanel = lazy(() => import("@/components/mcp/UnifiedMcpPanel"));
const PromptPanel = lazy(() => import("@/components/prompts/PromptPanel"));
const SkillsPage = lazy(() =>
  import("@/components/skills/SkillsPage").then((m) => ({
    default: m.SkillsPage,
  })),
);
const UnifiedSkillsPanel = lazy(
  () => import("@/components/skills/UnifiedSkillsPanel"),
);
const AgentsPanel = lazy(() =>
  import("@/components/agents/AgentsPanel").then((m) => ({
    default: m.AgentsPanel,
  })),
);
const UniversalProviderPanel = lazy(() =>
  import("@/components/universal").then((m) => ({
    default: m.UniversalProviderPanel,
  })),
);
const EnvPanel = lazy(() => import("@/components/openclaw/EnvPanel"));
const AgentsDefaultsPanel = lazy(
  () => import("@/components/openclaw/AgentsDefaultsPanel"),
);
const HermesMemoryPanel = lazy(
  () => import("@/components/hermes/HermesMemoryPanel"),
);

type View =
  | "account"
  | "creative"
  | "direct"
  | "shop"
  | "providers"
  | "settings"
  | "prompts"
  | "skills"
  | "skillsDiscovery"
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

interface WebDavSyncStatusUpdatedPayload {
  source?: string;
  status?: string;
  error?: string;
}

const DEFAULT_DRAG_BAR_HEIGHT = isWindows() || isLinux() ? 0 : 28; // px
const HEADER_HEIGHT = 52; // px

const STORAGE_KEY = "tuzi-switch-last-app";
const VALID_APPS: AppId[] = [
  "claude",
  "claude-desktop",
  "codex",
  "gemini",
  "opencode",
  "openclaw",
  "hermes",
  "workbuddy",
];

const getInitialApp = (): AppId => {
  const saved = localStorage.getItem(STORAGE_KEY) as AppId | null;
  if (saved && VALID_APPS.includes(saved)) {
    return saved;
  }
  return "claude";
};

function App() {
  useClaudeLocalExitNotice();
  const { t } = useTranslation();
  const reduceMotion = useReducedMotion();
  const queryClient = useQueryClient();
  const account = useAccount();
  const [creativeKeyId, setCreativeKeyId] = useState<string>();
  const [configureKey, setConfigureKey] = useState<{
    key: DesktopKey;
    model?: DesktopPricing;
  } | null>(null);
  const [accountProviderFocus, setAccountProviderFocus] = useState<{
    app: TuziTool;
    providerId?: string;
  } | null>(null);
  const [tuziDraft, setTuziDraft] =
    useState<TuziProviderDraft<TuziTool> | null>(null);
  const clearAccountProviderFocus = useCallback(
    () => setAccountProviderFocus(null),
    [],
  );
  useEffect(() => {
    setConfigureKey(null);
    setCreativeKeyId(undefined);
    setTuziDraft(null);
    setAccountProviderFocus(null);
  }, [account.state.generation, account.state.identity?.connectionId]);
  useEffect(() => {
    if (!["connected", "refreshing"].includes(account.state.status)) {
      setConfigureKey(null);
      setTuziDraft(null);
    }
  }, [account.state.status]);

  const [activeApp, setActiveApp] = useState<AppId>(getInitialApp);
  const [accountReturnRequest, setAccountReturnRequest] = useState(0);
  const [currentView, setCurrentView] = useState<View>("account");
  const lastWorkView = useRef<View>("account");
  useEffect(() => {
    if (currentView !== "creative") lastWorkView.current = currentView;
  }, [currentView]);
  const [accountFullWorkspace, setAccountFullWorkspace] = useState(false);
  const [websiteNavigationOpen, setWebsiteNavigationOpen] = useState(false);
  useEffect(() => setWebsiteNavigationOpen(false), [currentView]);
  const [workspaceOrigin, setWorkspaceOrigin] = useState<WorkspaceTool>(() =>
    ["grokbuild", "pi", "mcode"].includes(currentView)
      ? (currentView as WorkspaceTool)
      : activeApp,
  );
  const [workspaceTarget, setWorkspaceTarget] = useState<AppId | null>(() =>
    (GLOBAL_WORKSPACE_VIEWS as readonly string[]).includes(currentView) ||
    ["grokbuild", "pi", "mcode"].includes(currentView) ||
    activeApp === "claude-desktop"
      ? null
      : activeApp,
  );
  const skillsTarget =
    workspaceTarget && WORKSPACE_SUPPORT.skills.includes(workspaceTarget)
      ? workspaceTarget
      : null;
  const promptTarget =
    workspaceTarget && WORKSPACE_SUPPORT.prompts.includes(workspaceTarget)
      ? workspaceTarget
      : null;
  useEffect(() => {
    // Creative mode temporarily leaves the work page; keep its chosen tool
    // context so returning does not silently retarget prompts or skills.
    if (currentView === "creative") return;
    if (!(GLOBAL_WORKSPACE_VIEWS as readonly string[]).includes(currentView)) {
      const origin = ["grokbuild", "pi", "mcode"].includes(currentView)
        ? (currentView as WorkspaceTool)
        : activeApp;
      setWorkspaceOrigin(origin);
      setWorkspaceTarget(
        WORKSPACE_SUPPORT.prompts.includes(origin as AppId)
          ? (origin as AppId)
          : null,
      );
    }
  }, [activeApp, currentView]);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(
    () => localStorage.getItem("tuzi-sidebar-collapsed") === "true",
  );
  useEffect(() => {
    localStorage.setItem("tuzi-sidebar-collapsed", String(sidebarCollapsed));
  }, [sidebarCollapsed]);
  useAnalyticsView(
    currentView,
    currentView === "providers"
      ? activeApp
      : ["grokbuild", "pi", "mcode"].includes(currentView)
        ? currentView
        : (GLOBAL_WORKSPACE_VIEWS as readonly string[]).includes(currentView)
          ? (workspaceTarget ?? undefined)
          : undefined,
  );
  useEffect(() => {
    if (
      accountProviderFocus &&
      (isNativeTool(accountProviderFocus.app)
        ? currentView !== accountProviderFocus.app
        : currentView !== "providers" || activeApp !== accountProviderFocus.app)
    )
      setAccountProviderFocus(null);
  }, [activeApp, currentView, accountProviderFocus]);
  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    const receive = async () => {
      const pending = await invoke<boolean>("account_take_open_request");
      if (pending && !disposed) {
        setConfigureKey(null);
        setTuziDraft(null);
        setCurrentView("account");
        setAccountReturnRequest((value) => value + 1);
        requestAnimationFrame(() =>
          document.getElementById("account-system-token")?.focus(),
        );
      }
    };
    void listen("account-open-requested", () => {
      void receive().catch(() => {});
    })
      .then((stop) => {
        if (disposed) {
          stop();
          return;
        }
        unlisten = stop;
        void receive().catch(() => {});
      })
      .catch(() => {});
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);
  const [settingsDefaultTab, setSettingsDefaultTab] = useState("general");
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [isWindowMaximized, setIsWindowMaximized] = useState(false);

  const { data: settingsData } = useSettingsQuery();
  const useAppWindowControls =
    isLinux() && (settingsData?.useAppWindowControls ?? false);
  const dragBarHeight = useAppWindowControls ? 32 : DEFAULT_DRAG_BAR_HEIGHT;
  const fullWorkspace =
    ["creative", "direct", "shop"].includes(currentView) ||
    (currentView === "account" && accountFullWorkspace);
  const primaryWorkspace = fullWorkspace;
  const websiteView = currentView === "direct" || currentView === "shop";
  const contentTopOffset =
    currentView === "creative"
      ? 0
      : primaryWorkspace
        ? 44
        : dragBarHeight + HEADER_HEIGHT;
  const visibleApps: VisibleApps = settingsData?.visibleApps ?? {
    claude: true,
    "claude-desktop": true,
    codex: true,
    gemini: true,
    opencode: true,
    openclaw: true,
    hermes: true,
    workbuddy: true,
  };

  const getFirstVisibleApp = (): AppId => {
    if (visibleApps.claude) return "claude";
    if (visibleApps["claude-desktop"]) return "claude-desktop";
    if (visibleApps.codex) return "codex";
    if (visibleApps.gemini) return "gemini";
    if (visibleApps.opencode) return "opencode";
    if (visibleApps.openclaw) return "openclaw";
    if (visibleApps.hermes) return "hermes";
    if (visibleApps.workbuddy) return "workbuddy";
    return "claude"; // fallback
  };

  useEffect(() => {
    if (!visibleApps[activeApp]) {
      setActiveApp(getFirstVisibleApp());
    }
  }, [visibleApps, activeApp]);

  // Remove copied Codex login keys without importing legacy auth into providers.
  useEffect(() => {
    if (activeApp !== "codex") return;
    invoke("sanitize_codex_provider_credentials")
      .then(() => {
        queryClient.invalidateQueries({ queryKey: ["providers", "codex"] });
      })
      .catch(() => {
        /* 静默失败，不影响正常使用 */
      });
  }, [activeApp]);

  // 切换到 Claude 时，自动把 ~/.claude/settings.json 里的 API key 回填到对应的预设卡片
  useEffect(() => {
    if (activeApp !== "claude") return;
    invoke("sync_claude_live_api_key")
      .then(() => {
        queryClient.invalidateQueries({ queryKey: ["providers", "claude"] });
      })
      .catch(() => {});
  }, [activeApp]);

  // 切换到 Gemini 时，自动把 ~/.gemini/.env 里的 API key 回填到对应的预设卡片
  useEffect(() => {
    if (activeApp !== "gemini") return;
    invoke("sync_gemini_live_api_key")
      .then(() => {
        queryClient.invalidateQueries({ queryKey: ["providers", "gemini"] });
      })
      .catch(() => {});
  }, [activeApp]);

  const [editingProvider, setEditingProvider] = useState<Provider | null>(null);
  const [usageProvider, setUsageProvider] = useState<Provider | null>(null);
  const [confirmAction, setConfirmAction] = useState<{
    appId: AppId;
    provider: Provider;
    action: "remove" | "clearConfig" | "delete";
  } | null>(null);
  const [envConflicts, setEnvConflicts] = useState<EnvConflict[]>([]);
  const [showEnvBanner, setShowEnvBanner] = useState(false);

  const effectiveEditingProvider = useLastValidValue(editingProvider);
  const effectiveUsageProvider = useLastValidValue(usageProvider);

  useUsageCacheBridge();

  const promptPanelRef = useRef<any>(null);
  const mcpPanelRef = useRef<any>(null);
  const skillsPageRef = useRef<any>(null);
  const unifiedSkillsPanelRef = useRef<any>(null);
  const addActionButtonClass =
    "bg-orange-500 hover:bg-orange-600 dark:bg-orange-500 dark:hover:bg-orange-600 text-white shadow-lg shadow-orange-500/30 dark:shadow-orange-500/40 rounded-full w-8 h-8";

  const {
    isRunning: isProxyRunning,
    takeoverStatus,
    status: proxyStatus,
  } = useProxyStatus();
  const isCurrentAppTakeoverActive = takeoverStatus?.[activeApp] || false;
  const activeProviderId = useMemo(() => {
    const target = proxyStatus?.active_targets?.find(
      (t) => t.app_type === activeApp,
    );
    return target?.provider_id;
  }, [proxyStatus?.active_targets, activeApp]);

  const { data, isLoading, refetch } = useProvidersQuery(activeApp, {
    isProxyRunning,
  });
  const providers = useMemo(() => data?.providers ?? {}, [data]);
  const currentProviderId = data?.currentProviderId ?? "";
  const isOpenClawView =
    activeApp === "openclaw" &&
    (currentView === "providers" ||
      currentView === "workspace" ||
      currentView === "sessions" ||
      currentView === "openclawEnv" ||
      currentView === "openclawTools" ||
      currentView === "openclawAgents");
  const { data: openclawHealthWarnings = [] } =
    useOpenClawHealth(isOpenClawView);
  const hasSkillsSupport = activeApp !== "claude-desktop";
  const hasSessionSupport =
    activeApp === "claude" ||
    activeApp === "codex" ||
    activeApp === "opencode" ||
    activeApp === "openclaw" ||
    activeApp === "gemini" ||
    activeApp === "hermes" ||
    activeApp === "workbuddy";

  const {
    addProvider,
    updateProvider,
    switchProvider,
    saveUsageScript,
    setAsDefaultModel,
    switchingProviderId,
  } = useProviderActions(
    activeApp,
    isProxyRunning,
    isProxyRunning && isCurrentAppTakeoverActive,
  );

  const disableOmoMutation = useDisableCurrentOmo();
  const handleDisableOmo = () => {
    disableOmoMutation.mutate(undefined, {
      onSuccess: () => {
        toast.success(t("omo.disabled", { defaultValue: "OMO 已停用" }));
      },
      onError: (error: Error) => {
        toast.error(
          t("omo.disableFailed", {
            defaultValue: "停用 OMO 失败: {{error}}",
            error: extractErrorMessage(error),
          }),
        );
      },
    });
  };

  const disableOmoSlimMutation = useDisableCurrentOmoSlim();
  const handleDisableOmoSlim = () => {
    disableOmoSlimMutation.mutate(undefined, {
      onSuccess: () => {
        toast.success(t("omo.disabled", { defaultValue: "OMO 已停用" }));
      },
      onError: (error: Error) => {
        toast.error(
          t("omo.disableFailed", {
            defaultValue: "停用 OMO 失败: {{error}}",
            error: extractErrorMessage(error),
          }),
        );
      },
    });
  };

  useEffect(() => {
    let unsubscribe: (() => void) | undefined;

    const setupListener = async () => {
      try {
        unsubscribe = await providersApi.onSwitched(
          async (event: ProviderSwitchEvent) => {
            if (event.appType === activeApp) {
              await refetch();
            }
          },
        );
      } catch (error) {
        console.error("[App] Failed to subscribe provider switch event", error);
      }
    };

    setupListener();
    return () => {
      unsubscribe?.();
    };
  }, [activeApp, refetch]);

  useEffect(() => {
    let unsubscribe: (() => void) | undefined;

    const setupListener = async () => {
      try {
        const { listen } = await import("@tauri-apps/api/event");
        unsubscribe = await listen("universal-provider-synced", async () => {
          await queryClient.invalidateQueries({ queryKey: ["providers"] });
          try {
            await providersApi.updateTrayMenu();
          } catch (error) {
            console.error("[App] Failed to update tray menu", error);
          }
        });
      } catch (error) {
        console.error(
          "[App] Failed to subscribe universal-provider-synced event",
          error,
        );
      }
    };

    setupListener();
    return () => {
      unsubscribe?.();
    };
  }, [queryClient]);

  useEffect(() => {
    let unsubscribe: (() => void) | undefined;
    let active = true;

    const setupListener = async () => {
      try {
        const off = await listen(
          "webdav-sync-status-updated",
          async (event) => {
            const payload = (event.payload ??
              {}) as WebDavSyncStatusUpdatedPayload;
            await queryClient.invalidateQueries({ queryKey: ["settings"] });

            if (payload.source !== "auto" || payload.status !== "error") {
              return;
            }

            toast.error(
              t("settings.webdavSync.autoSyncFailedToast", {
                error: payload.error || t("common.unknown"),
              }),
            );
          },
        );
        if (!active) {
          off();
          return;
        }
        unsubscribe = off;
      } catch (error) {
        console.error(
          "[App] Failed to subscribe webdav-sync-status-updated event",
          error,
        );
      }
    };

    void setupListener();
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [queryClient, t]);

  // Listen for proxy-official-warning: warn when takeover is enabled with an official provider
  useEffect(() => {
    let unsubscribe: (() => void) | undefined;

    const setup = async () => {
      unsubscribe = await listen("proxy-official-warning", (event) => {
        const { providerName } = event.payload as {
          appType: string;
          providerName: string;
        };
        toast.warning(
          t("notifications.proxyOfficialWarning", {
            name: providerName,
            defaultValue: `当前供应商 ${providerName} 是官方供应商，建议切换到第三方供应商后再使用代理接管`,
          }),
          { duration: 8000 },
        );
      });
    };

    void setup();
    return () => {
      unsubscribe?.();
    };
  }, [t]);

  useEffect(() => {
    let active = true;
    let unlistenResize: (() => void) | undefined;

    const setupWindowStateSync = async () => {
      try {
        const currentWindow = getCurrentWindow();
        const syncWindowMaximizedState = async () => {
          const maximized = await currentWindow.isMaximized();
          if (active) {
            setIsWindowMaximized(maximized);
          }
        };

        await syncWindowMaximizedState();
        unlistenResize = await currentWindow.onResized(() => {
          void syncWindowMaximizedState();
        });
      } catch (error) {
        console.error("[App] Failed to sync window maximized state", error);
      }
    };

    void setupWindowStateSync();
    return () => {
      active = false;
      unlistenResize?.();
    };
  }, []);

  useEffect(() => {
    // settingsData 未加载时跳过，避免用 fallback false 覆盖 Rust 侧已设好的装饰状态
    if (!settingsData) return;

    const syncWindowDecorations = async () => {
      try {
        await getCurrentWindow().setDecorations(!useAppWindowControls);
      } catch (error) {
        console.error("[App] Failed to update window decorations", error);
      }
    };

    void syncWindowDecorations();
  }, [useAppWindowControls, settingsData]);

  useEffect(() => {
    const checkEnvOnStartup = async () => {
      try {
        const allConflicts = await checkAllEnvConflicts();
        const flatConflicts = Object.values(allConflicts).flat();

        if (flatConflicts.length > 0) {
          setEnvConflicts(flatConflicts);
          const dismissed = sessionStorage.getItem("env_banner_dismissed");
          if (!dismissed) {
            setShowEnvBanner(true);
          }
        }
      } catch (error) {
        console.error(
          "[App] Failed to check environment conflicts on startup:",
          error,
        );
      }
    };

    checkEnvOnStartup();
  }, []);

  useEffect(() => {
    const checkMigration = async () => {
      try {
        const migrated = await invoke<boolean>("get_migration_result");
        if (migrated) {
          toast.success(
            t("migration.success", { defaultValue: "配置迁移成功" }),
            { closeButton: true },
          );
        }
      } catch (error) {
        console.error("[App] Failed to check migration result:", error);
      }
    };

    checkMigration();
  }, [t]);

  useEffect(() => {
    const checkSkillsMigration = async () => {
      try {
        const result = await invoke<{ count: number; error?: string } | null>(
          "get_skills_migration_result",
        );
        if (result?.error) {
          toast.error(t("migration.skillsFailed"), {
            description: t("migration.skillsFailedDescription"),
            closeButton: true,
          });
          console.error("[App] Skills SSOT migration failed:", result.error);
          return;
        }
        if (result && result.count > 0) {
          toast.success(t("migration.skillsSuccess", { count: result.count }), {
            closeButton: true,
          });
          await queryClient.invalidateQueries({ queryKey: ["skills"] });
        }
      } catch (error) {
        console.error("[App] Failed to check skills migration result:", error);
      }
    };

    checkSkillsMigration();
  }, [t, queryClient]);

  useEffect(() => {
    const checkEnvOnSwitch = async () => {
      try {
        const conflicts = await checkEnvConflicts(activeApp);

        if (conflicts.length > 0) {
          setEnvConflicts((prev) => {
            const existingKeys = new Set(
              prev.map((c) => `${c.varName}:${c.sourcePath}`),
            );
            const newConflicts = conflicts.filter(
              (c) => !existingKeys.has(`${c.varName}:${c.sourcePath}`),
            );
            return [...prev, ...newConflicts];
          });
          const dismissed = sessionStorage.getItem("env_banner_dismissed");
          if (!dismissed) {
            setShowEnvBanner(true);
          }
        }
      } catch (error) {
        console.error(
          "[App] Failed to check environment conflicts on app switch:",
          error,
        );
      }
    };

    checkEnvOnSwitch();
  }, [activeApp]);

  const currentViewRef = useRef(currentView);

  useEffect(() => {
    currentViewRef.current = currentView;
  }, [currentView]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "," && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        setCurrentView("settings");
        return;
      }

      if (event.key !== "Escape" || event.defaultPrevented) return;

      if (document.body.style.overflow === "hidden") return;

      const view = currentViewRef.current;
      if (view === "providers") return;
      // The embedded workspace owns Escape (viewer, dialogs, chat, canvas).
      // Its window listeners run after this host listener; do not navigate away
      // before the active inner surface has a chance to consume the key.
      if (view === "creative") return;

      if (isTextEditableTarget(event.target)) return;

      event.preventDefault();
      setCurrentView(view === "skillsDiscovery" ? "skills" : "providers");
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  const [launchDashboardOpen, setLaunchDashboardOpen] = useState(false);
  const openHermesWebUI = useOpenHermesWebUI(() =>
    setLaunchDashboardOpen(true),
  );

  const handleOpenWebsite = async (url: string) => {
    try {
      await settingsApi.openExternal(url);
    } catch (error) {
      const detail =
        extractErrorMessage(error) ||
        t("notifications.openLinkFailed", {
          defaultValue: "链接打开失败",
        });
      toast.error(detail);
    }
  };

  const handleEditProvider = async ({
    provider,
    originalId,
  }: {
    provider: Provider;
    originalId?: string;
  }) => {
    await updateProvider(provider, originalId);
    setEditingProvider(null);
  };

  const invalidateProviderCachesForApp = async (appId: AppId) => {
    await queryClient.invalidateQueries({
      queryKey: ["providers", appId],
    });

    if (appId === "workbuddy") {
      await queryClient.invalidateQueries({
        queryKey: ["workbuddy", "modelOwners"],
      });
    } else if (appId === "opencode") {
      await queryClient.invalidateQueries({
        queryKey: ["opencodeLiveProviderIds"],
      });
      await queryClient.invalidateQueries({
        queryKey: ["omo", "current-provider-id"],
      });
      await queryClient.invalidateQueries({
        queryKey: ["omo", "provider-count"],
      });
      await queryClient.invalidateQueries({
        queryKey: ["omo-slim", "current-provider-id"],
      });
      await queryClient.invalidateQueries({
        queryKey: ["omo-slim", "provider-count"],
      });
    } else if (appId === "openclaw") {
      await queryClient.invalidateQueries({
        queryKey: openclawKeys.liveProviderIds,
      });
      await queryClient.invalidateQueries({
        queryKey: openclawKeys.health,
      });
    } else if (appId === "hermes") {
      await queryClient.invalidateQueries({
        queryKey: hermesKeys.liveProviderIds,
      });
      await invalidateHermesProviderCaches(queryClient);
    }
  };

  const handleConfirmAction = async () => {
    if (!confirmAction) return;
    const { provider, action, appId } = confirmAction;

    try {
      if (action === "remove") {
        // Remove from live config only (for additive mode apps like OpenCode/OpenClaw)
        // Does NOT delete from database - provider remains in the list
        await providersApi.removeFromLiveConfig(provider.id, appId);
        await invalidateProviderCachesForApp(appId);
        toast.success(
          t("notifications.removeFromConfigSuccess", {
            defaultValue: "已从配置移除",
          }),
          { closeButton: true },
        );
      } else if (action === "clearConfig") {
        await providersApi.clearLiveConfig(provider.id, appId);
        await invalidateProviderCachesForApp(appId);
        toast.success(
          t("notifications.clearConfigSuccess", {
            defaultValue: "已清除当前供应商配置",
          }),
          { closeButton: true },
        );
      } else {
        await providersApi.delete(provider.id, appId);
        await invalidateProviderCachesForApp(appId);
        try {
          await providersApi.updateTrayMenu();
        } catch (trayError) {
          console.error(
            "Failed to update tray menu after deleting provider",
            trayError,
          );
        }
        toast.success(
          t("notifications.deleteSuccess", {
            defaultValue: "供应商已删除",
          }),
          { closeButton: true },
        );
      }

      setConfirmAction(null);
    } catch (error) {
      const detail = extractErrorMessage(error) || String(error);
      const message =
        action === "remove"
          ? t("notifications.removeFromConfigFailed", {
              error: detail,
              defaultValue: "从配置移除失败：{{error}}",
            })
          : action === "clearConfig"
            ? t("notifications.clearConfigFailed", {
                error: detail,
                defaultValue: "清除供应商配置失败：{{error}}",
              })
            : t("notifications.deleteFailed", {
                error: detail,
                defaultValue: "删除供应商失败：{{error}}",
              });
      toast.error(message, { closeButton: true });
    }
  };

  const generateUniqueProviderCopyKey = (
    originalKey: string,
    existingKeys: string[],
  ): string => {
    const baseKey = `${originalKey}-copy`;

    if (!existingKeys.includes(baseKey)) {
      return baseKey;
    }

    let counter = 2;
    while (existingKeys.includes(`${baseKey}-${counter}`)) {
      counter++;
    }
    return `${baseKey}-${counter}`;
  };

  const handleDuplicateProvider = async (provider: Provider) => {
    const newSortIndex =
      provider.sortIndex !== undefined ? provider.sortIndex + 1 : undefined;

    const duplicatedProvider: Omit<Provider, "id" | "createdAt"> & {
      providerKey?: string;
      addToLive?: boolean;
    } = {
      name: `${provider.name} copy`,
      settingsConfig: JSON.parse(JSON.stringify(provider.settingsConfig)), // 深拷贝
      websiteUrl: provider.websiteUrl,
      category: provider.category,
      sortIndex: newSortIndex, // 复制原 sortIndex + 1
      meta: provider.meta
        ? JSON.parse(JSON.stringify(provider.meta))
        : undefined, // 深拷贝
      icon: provider.icon,
      iconColor: provider.iconColor,
    };

    if (
      activeApp === "opencode" ||
      activeApp === "openclaw" ||
      activeApp === "hermes"
    ) {
      let liveProviderIds: string[] = [];
      try {
        liveProviderIds =
          activeApp === "opencode"
            ? await queryClient.ensureQueryData({
                queryKey: ["opencodeLiveProviderIds"],
                queryFn: () => providersApi.getOpenCodeLiveProviderIds(),
              })
            : activeApp === "openclaw"
              ? await queryClient.ensureQueryData({
                  queryKey: openclawKeys.liveProviderIds,
                  queryFn: () => providersApi.getOpenClawLiveProviderIds(),
                })
              : await queryClient.ensureQueryData({
                  queryKey: hermesKeys.liveProviderIds,
                  queryFn: () => providersApi.getHermesLiveProviderIds(),
                });
      } catch (error) {
        console.error(
          "[App] Failed to load live provider IDs for duplication",
          error,
        );
        const errorMessage = extractErrorMessage(error);
        toast.error(
          t("provider.duplicateLiveIdsLoadFailed", {
            defaultValue: "读取配置中的供应商标识失败，请先修复配置后再试",
          }) + (errorMessage ? `: ${errorMessage}` : ""),
        );
        return;
      }
      const existingKeys = Array.from(
        new Set([...Object.keys(providers), ...liveProviderIds]),
      );
      duplicatedProvider.providerKey = generateUniqueProviderCopyKey(
        provider.id,
        existingKeys,
      );
      duplicatedProvider.addToLive = false;
    }

    if (provider.sortIndex !== undefined) {
      const updates = Object.values(providers)
        .filter(
          (p) =>
            p.sortIndex !== undefined &&
            p.sortIndex >= newSortIndex! &&
            p.id !== provider.id,
        )
        .map((p) => ({
          id: p.id,
          sortIndex: p.sortIndex! + 1,
        }));

      if (updates.length > 0) {
        try {
          await providersApi.updateSortOrder(updates, activeApp);
        } catch (error) {
          console.error("[App] Failed to update sort order", error);
          toast.error(
            t("provider.sortUpdateFailed", {
              defaultValue: "排序更新失败",
            }),
          );
          return; // 如果排序更新失败，不继续添加
        }
      }
    }

    await addProvider(duplicatedProvider, "duplicate");
  };

  const handleOpenTerminal = async (provider: Provider) => {
    try {
      const selectedDir = await settingsApi.pickDirectory();
      if (!selectedDir) {
        return;
      }

      await providersApi.openTerminal(provider.id, activeApp, {
        cwd: selectedDir,
      });
      toast.success(
        t("provider.terminalOpened", {
          defaultValue: "终端已打开",
        }),
      );
    } catch (error) {
      console.error("[App] Failed to open terminal", error);
      const errorMessage = extractErrorMessage(error);
      toast.error(
        t("provider.terminalOpenFailed", {
          defaultValue: "打开终端失败",
        }) + (errorMessage ? `: ${errorMessage}` : ""),
      );
    }
  };

  const handleImportSuccess = async () => {
    try {
      // SQL restore replaces the whole database, including inactive and
      // infinitely cached queries such as the installed Skills list. Cancel
      // pre-restore requests first so late responses cannot make old data fresh.
      await queryClient.cancelQueries();
      await queryClient.invalidateQueries();
    } catch (error) {
      console.error("[App] Failed to refresh providers after import", error);
      await refetch();
    }
    try {
      await providersApi.updateTrayMenu();
    } catch (error) {
      console.error("[App] Failed to refresh tray menu", error);
    }
  };

  const notifyWindowControlError = (error: unknown) => {
    toast.error(
      t("notifications.windowControlFailed", {
        defaultValue: "窗口控制失败：{{error}}",
        error: extractErrorMessage(error),
      }),
    );
  };

  const handleWindowMinimize = async () => {
    try {
      await getCurrentWindow().minimize();
    } catch (error) {
      console.error("[App] Failed to minimize window", error);
      notifyWindowControlError(error);
    }
  };

  const handleWindowToggleMaximize = async () => {
    try {
      const currentWindow = getCurrentWindow();
      await currentWindow.toggleMaximize();
      setIsWindowMaximized(await currentWindow.isMaximized());
    } catch (error) {
      console.error("[App] Failed to toggle maximize", error);
      notifyWindowControlError(error);
    }
  };

  const handleWindowClose = async () => {
    try {
      await getCurrentWindow().close();
    } catch (error) {
      console.error("[App] Failed to close window", error);
      notifyWindowControlError(error);
    }
  };

  const renderContent = () => {
    const content = (() => {
      switch (currentView) {
        case "auth":
          return <WorkspaceAuthPage />;
        case "usage":
          return <WorkspaceUsagePage />;
        case "creative":
        case "direct":
        case "shop":
          return null;
        case "account":
          return (
            <AccountPage
              tokenReturnRequest={accountReturnRequest}
              account={account}
              localStatus={t(
                isProxyRunning
                  ? "account.business.proxyRunning"
                  : "account.business.proxyStopped",
              )}
              onConfigureKey={(key, model) => {
                trackInteraction("configure_tool", "open");
                setConfigureKey({ key, model });
              }}
            />
          );
        case "grokbuild":
        case "pi":
        case "mcode":
          return (
            <NativeToolPage
              key={currentView}
              tool={currentView}
              focusRequest={
                accountProviderFocus?.app === currentView
                  ? accountProviderFocus
                  : undefined
              }
              onFocusComplete={clearAccountProviderFocus}
            />
          );
        case "settings":
          return (
            <SettingsPage
              open={true}
              onOpenChange={() => setCurrentView("providers")}
              onImportSuccess={handleImportSuccess}
              defaultTab={settingsDefaultTab}
            />
          );
        case "prompts":
          return (
            <>
              <WorkspaceScope
                feature="prompts"
                origin={workspaceOrigin}
                target={promptTarget}
                onTargetChange={setWorkspaceTarget}
              />
              {promptTarget ? (
                <PromptPanel
                  key={promptTarget}
                  ref={promptPanelRef}
                  open={true}
                  onOpenChange={() => setCurrentView("providers")}
                  appId={promptTarget}
                />
              ) : (
                <p className="px-6 text-sm text-muted-foreground">
                  {t("navigation.chooseTarget")}
                </p>
              )}
            </>
          );
        case "hermesMemory":
          return <HermesMemoryPanel />;
        case "skills":
          return (
            <>
              <WorkspaceScope
                feature="skills"
                origin={workspaceOrigin}
                target={skillsTarget}
                onTargetChange={setWorkspaceTarget}
              />
              {skillsTarget ? (
                <UnifiedSkillsPanel
                  key={skillsTarget}
                  ref={unifiedSkillsPanelRef}
                  onOpenDiscovery={() => setCurrentView("skillsDiscovery")}
                  currentApp={skillsTarget}
                />
              ) : (
                <p className="px-6 text-sm text-muted-foreground">
                  {t("navigation.chooseTarget")}
                </p>
              )}
            </>
          );
        case "skillsDiscovery":
          return (
            <>
              <WorkspaceScope
                feature="skills"
                origin={workspaceOrigin}
                target={skillsTarget}
                onTargetChange={setWorkspaceTarget}
              />
              {skillsTarget ? (
                <SkillsPage
                  key={skillsTarget}
                  ref={skillsPageRef}
                  initialApp={skillsTarget}
                />
              ) : (
                <p className="px-6 text-sm text-muted-foreground">
                  {t("navigation.chooseTarget")}
                </p>
              )}
            </>
          );
        case "mcp":
          return (
            <>
              <WorkspaceScope feature="mcp" origin={workspaceOrigin} />
              <UnifiedMcpPanel
                ref={mcpPanelRef}
                onOpenChange={() => setCurrentView("providers")}
              />
            </>
          );
        case "agents":
          return (
            <AgentsPanel
              origin={workspaceOrigin}
              target={workspaceTarget}
              onTargetChange={setWorkspaceTarget}
            />
          );
        case "universal":
          return (
            <div className="px-6 pt-4">
              <UniversalProviderPanel />
            </div>
          );

        case "sessions":
          return (
            <>
              <WorkspaceScope feature="sessions" origin={workspaceOrigin} />
              <SessionManagerPage appId="all" />
            </>
          );
        case "workspace":
          return <WorkspaceFilesPanel />;
        case "openclawEnv":
          return <EnvPanel />;
        case "openclawTools":
          return <ToolsPanel />;
        case "openclawAgents":
          return <AgentsDefaultsPanel />;
        default: {
          const providerList = (
            <ProviderList
              focusRequest={
                accountProviderFocus?.app === activeApp
                  ? accountProviderFocus
                  : undefined
              }
              onFocusComplete={clearAccountProviderFocus}
              providers={providers}
              currentProviderId={currentProviderId}
              appId={activeApp}
              isLoading={isLoading}
              isProxyRunning={isProxyRunning}
              isProxyTakeover={isProxyRunning && isCurrentAppTakeoverActive}
              activeProviderId={activeProviderId}
              switchingProviderId={switchingProviderId}
              onSwitch={switchProvider}
              onEdit={(provider) => {
                setEditingProvider(provider);
              }}
              onDelete={(provider) =>
                setConfirmAction({
                  appId: activeApp,
                  provider,
                  action: "delete",
                })
              }
              onRemoveFromConfig={
                activeApp === "opencode" ||
                activeApp === "workbuddy" ||
                activeApp === "openclaw" ||
                activeApp === "hermes"
                  ? (provider) =>
                      setConfirmAction({
                        appId: activeApp,
                        provider,
                        action: "remove",
                      })
                  : undefined
              }
              onClearConfig={
                activeApp === "claude" ||
                activeApp === "codex" ||
                activeApp === "gemini"
                  ? (provider) =>
                      setConfirmAction({
                        appId: activeApp,
                        provider,
                        action: "clearConfig",
                      })
                  : undefined
              }
              onDisableOmo={
                activeApp === "opencode" ? handleDisableOmo : undefined
              }
              onDisableOmoSlim={
                activeApp === "opencode" ? handleDisableOmoSlim : undefined
              }
              onDuplicate={handleDuplicateProvider}
              onConfigureUsage={setUsageProvider}
              onOpenWebsite={handleOpenWebsite}
              onOpenTerminal={
                activeApp === "claude" ? handleOpenTerminal : undefined
              }
              onCreate={() => setIsAddOpen(true)}
              onSetAsDefault={
                activeApp === "openclaw"
                  ? setAsDefaultModel
                  : activeApp === "hermes"
                    ? switchProvider
                    : undefined
              }
            />
          );
          return (
            <div className="px-6 flex flex-col flex-1 min-h-0 overflow-hidden">
              {["claude", "codex", "gemini"].includes(activeApp) && (
                <ProviderConnectionControls
                  key={activeApp}
                  appId={activeApp}
                  providers={providers}
                  currentProviderId={currentProviderId}
                  routeEnabled={!!settingsData?.enableLocalProxy}
                  onOpenSettings={() => {
                    setSettingsDefaultTab("proxy");
                    setCurrentView("settings");
                  }}
                />
              )}
              <div className="flex-1 overflow-y-auto overflow-x-hidden pb-12 px-1">
                <AnimatePresence mode="wait">
                  <motion.div
                    key={activeApp}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.15 }}
                    className="space-y-4"
                  >
                    {activeApp === "claude-desktop" ? (
                      <ClaudeLocalPanel
                        providerId={currentProviderId || undefined}
                        providers={Object.values(providers)}
                        providersLoading={isLoading}
                        expandProviders={
                          accountProviderFocus?.app === "claude-desktop"
                        }
                        switchingProviderId={switchingProviderId}
                        onSelectProvider={(id) => {
                          if (providers[id]) void switchProvider(providers[id]);
                        }}
                        onAddProvider={() => setIsAddOpen(true)}
                        onEditProvider={(id) => {
                          if (providers[id]) setEditingProvider(providers[id]);
                        }}
                      >
                        {providerList}
                      </ClaudeLocalPanel>
                    ) : (
                      providerList
                    )}
                  </motion.div>
                </AnimatePresence>
              </div>
            </div>
          );
        }
      }
    })();

    return (
      <AnimatePresence mode="wait">
        <motion.div
          key={currentView}
          className="workspace-view flex flex-col flex-1 min-h-0 min-w-0"
          data-view={currentView}
          initial={{ opacity: reduceMotion ? 1 : 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: reduceMotion ? 1 : 0 }}
          transition={{ duration: reduceMotion ? 0 : 0.2 }}
        >
          {content}
        </motion.div>
      </AnimatePresence>
    );
  };

  const sidebarWidth = fullWorkspace ? 0 : sidebarCollapsed ? 68 : 228;
  const modeSwitch = (
    <WorkspaceModeSwitch
      mode={currentView === "creative" ? "creative" : "work"}
      onChange={(mode) =>
        setCurrentView(mode === "creative" ? "creative" : lastWorkView.current)
      }
    />
  );
  const navigationProps: TuziSidebarProps = {
    modeSwitch,
    activeApp,
    currentView,
    visibleApps,
    topOffset: dragBarHeight,
    collapsed: sidebarCollapsed,
    onToggleCollapsed: () => setSidebarCollapsed((value) => !value),
    onSwitchApp: (app) => {
      localStorage.setItem(STORAGE_KEY, app);
      setActiveApp(app);
    },
    onNavigate: (view) => {
      if (view === "account") setAccountFullWorkspace(fullWorkspace);
      if (
        (GLOBAL_WORKSPACE_VIEWS as readonly string[]).includes(view) &&
        !(GLOBAL_WORKSPACE_VIEWS as readonly string[]).includes(currentView)
      ) {
        const origin = ["grokbuild", "pi", "mcode"].includes(currentView)
          ? (currentView as WorkspaceTool)
          : activeApp;
        setWorkspaceOrigin(origin);
        setWorkspaceTarget(
          WORKSPACE_SUPPORT.prompts.includes(origin as AppId)
            ? (origin as AppId)
            : null,
        );
      }
      setCurrentView(view as View);
    },
    onOpenSettings: () => {
      setSettingsDefaultTab("general");
      setCurrentView("settings");
    },
  };
  const assistantNavigation = (
    <TuziNavigation
      {...navigationProps}
      accountFullWorkspace={accountFullWorkspace}
      websiteNavigation={
        websiteView
          ? {
              open: websiteNavigationOpen,
              onOpenChange: setWebsiteNavigationOpen,
            }
          : undefined
      }
    />
  );

  return (
    <div
      className="tuzi-shell flex flex-col h-screen overflow-hidden bg-background text-foreground selection:bg-primary/30"
      style={{ overflowX: "hidden", paddingTop: contentTopOffset }}
    >
      <TuziSidebarTransition visible={!fullWorkspace}>
        {assistantNavigation}
      </TuziSidebarTransition>
      {((!fullWorkspace && dragBarHeight > 0) || useAppWindowControls) && (
        <div
          className="fixed top-0 left-0 right-0 z-[35] flex items-center justify-end px-2"
          {...(primaryWorkspace ? {} : DRAG_REGION_ATTR)}
          style={
            {
              ...(primaryWorkspace
                ? { pointerEvents: "none" }
                : DRAG_REGION_STYLE),
              height: primaryWorkspace ? 44 : dragBarHeight,
            } as any
          }
        >
          {useAppWindowControls && (
            <div
              className="flex items-center gap-1"
              style={
                { WebkitAppRegion: "no-drag", pointerEvents: "auto" } as any
              }
            >
              <Button
                variant="ghost"
                size="icon"
                onClick={() => void handleWindowMinimize()}
                title={t("header.windowMinimize")}
                className="h-7 w-7"
              >
                <Minus className="w-4 h-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => void handleWindowToggleMaximize()}
                title={
                  isWindowMaximized
                    ? t("header.windowRestore")
                    : t("header.windowMaximize")
                }
                className="h-7 w-7"
              >
                {isWindowMaximized ? (
                  <Minimize2 className="w-4 h-4" />
                ) : (
                  <Maximize2 className="w-4 h-4" />
                )}
              </Button>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => void handleWindowClose()}
                title={t("header.windowClose")}
                className="h-7 w-7 hover:bg-red-500/15 hover:text-red-500"
              >
                <X className="w-4 h-4" />
              </Button>
            </div>
          )}
        </div>
      )}
      {showEnvBanner && envConflicts.length > 0 && (
        <EnvWarningBanner
          conflicts={envConflicts}
          onDismiss={() => {
            setShowEnvBanner(false);
            sessionStorage.setItem("env_banner_dismissed", "true");
          }}
          onDeleted={async () => {
            try {
              const allConflicts = await checkAllEnvConflicts(true);
              const flatConflicts = Object.values(allConflicts).flat();
              setEnvConflicts(flatConflicts);
              if (flatConflicts.length === 0) {
                setShowEnvBanner(false);
              }
            } catch (error) {
              console.error(
                "[App] Failed to re-check conflicts after deletion:",
                error,
              );
              throw error;
            }
          }}
        />
      )}

      {currentView !== "creative" && (
        <header
          className="workspace-header tuzi-workspace-layout fixed z-30 border-b border-border bg-background/90 backdrop-blur-md"
          {...DRAG_REGION_ATTR}
          style={
            {
              ...DRAG_REGION_STYLE,
              top: primaryWorkspace ? 0 : dragBarHeight,
              height: primaryWorkspace ? 44 : HEADER_HEIGHT,
              left: sidebarWidth,
              width: `calc(100% - ${sidebarWidth}px)`,
            } as any
          }
        >
          <div
            className={`flex h-full items-center justify-between gap-2 ${fullWorkspace && isMac() ? "pl-24 pr-5" : "px-6"} ${primaryWorkspace && useAppWindowControls ? "pr-28" : ""}`}
            {...DRAG_REGION_ATTR}
            style={
              {
                ...DRAG_REGION_STYLE,
                // Native controls must retain their space at narrow breakpoints.
                paddingInlineStart: fullWorkspace && isMac() ? 96 : undefined,
                paddingInlineEnd:
                  primaryWorkspace && useAppWindowControls ? 112 : undefined,
              } as any
            }
          >
            <div
              className="workspace-header-title flex min-w-0 items-center gap-1"
              style={{ WebkitAppRegion: "no-drag" } as any}
            >
              {fullWorkspace && assistantNavigation}
              {fullWorkspace && modeSwitch}
              {websiteView ? (
                <h1 className="text-sm font-medium">
                  {currentView === "direct" ? "直连站" : "兔小店"}
                </h1>
              ) : currentView !== "providers" && currentView !== "account" ? (
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="icon"
                    onClick={() =>
                      setCurrentView(
                        currentView === "skillsDiscovery"
                          ? "skills"
                          : "providers",
                      )
                    }
                    className="mr-2 rounded-lg"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </Button>
                  <h1 className="text-lg font-semibold">
                    {currentView === "settings" && t("settings.title")}
                    {currentView === "auth" && t("navigation.auth")}
                    {currentView === "usage" && t("navigation.localUsage")}
                    {currentView === "grokbuild" && "Grok Build"}
                    {currentView === "pi" && "Pi"}
                    {currentView === "mcode" && "MiniMax Code"}
                    {currentView === "prompts" && t("navigation.prompts")}
                    {currentView === "skills" && t("skills.title")}
                    {currentView === "skillsDiscovery" && t("skills.title")}
                    {currentView === "mcp" && t("mcp.unifiedPanel.title")}
                    {currentView === "agents" && t("agents.title")}
                    {currentView === "universal" &&
                      t("universalProvider.title", {
                        defaultValue: "统一供应商",
                      })}
                    {currentView === "sessions" && t("sessionManager.title")}
                    {currentView === "workspace" && t("workspace.title")}
                    {currentView === "openclawEnv" && t("openclaw.env.title")}
                    {currentView === "openclawTools" &&
                      t("openclaw.tools.title")}
                    {currentView === "openclawAgents" &&
                      t("openclaw.agents.title")}
                    {currentView === "hermesMemory" && t("hermes.memory.title")}
                  </h1>
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  {currentView === "providers" && (
                    <ProviderIcon
                      icon={
                        activeApp === "codex"
                          ? "openai"
                          : activeApp === "claude-desktop"
                            ? "claude"
                            : activeApp
                      }
                      name={t(`apps.${activeApp}`)}
                      size={18}
                    />
                  )}
                  <div className="flex items-center gap-2">
                    <span className="text-base font-semibold">
                      {currentView === "account"
                        ? t("account.title")
                        : t(`apps.${activeApp}`)}
                    </span>
                    {currentView === "providers" && (
                      <span className="text-xs text-muted-foreground">
                        {t("connectionMode.providers")}
                      </span>
                    )}
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => {
                      setSettingsDefaultTab("general");
                      setCurrentView("settings");
                    }}
                    title={t("common.settings")}
                    className="hover:bg-black/5 dark:hover:bg-white/5"
                  >
                    <Settings className="w-4 h-4" />
                  </Button>
                  <VersionHistory />
                  <UpdateBadge
                    onOpenAbout={() => {
                      setSettingsDefaultTab("about");
                      setCurrentView("settings");
                    }}
                  />
                  {isCurrentAppTakeoverActive && (
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => {
                        setCurrentView("usage");
                      }}
                      title={t("usage.title", {
                        defaultValue: "使用统计",
                      })}
                      className="hover:bg-black/5 dark:hover:bg-white/5"
                    >
                      <BarChart2 className="w-4 h-4" />
                    </Button>
                  )}
                </div>
              )}
            </div>

            <div className="flex flex-1 min-w-0 items-center justify-end gap-1.5">
              {currentView === "providers" &&
                activeApp !== "opencode" &&
                activeApp !== "openclaw" &&
                activeApp !== "hermes" && (
                  <div
                    className="flex shrink-0 items-center gap-1.5"
                    style={{ WebkitAppRegion: "no-drag" } as any}
                  >
                    {activeApp === "claude-desktop" ? (
                      <ClaudeDesktopRouteToggle />
                    ) : null}
                    {activeApp !== "claude-desktop" &&
                      settingsData?.enableFailoverToggle && (
                        <FailoverToggle activeApp={activeApp} />
                      )}
                  </div>
                )}
              <div
                id="marketplace-header-tabs"
                className="shrink-0 empty:hidden"
              />
              <div className="workspace-header-actions flex min-w-0 overflow-x-auto items-center py-1 pr-2">
                <div
                  className="flex shrink-0 items-center gap-1.5 ml-auto"
                  style={{ WebkitAppRegion: "no-drag" } as any}
                >
                  {currentView === "prompts" && promptTarget && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => promptPanelRef.current?.openAdd()}
                      className="hover:bg-black/5 dark:hover:bg-white/5"
                    >
                      <Plus className="w-4 h-4 mr-2" />
                      {t("prompts.add")}
                    </Button>
                  )}
                  {currentView === "mcp" && (
                    <>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => mcpPanelRef.current?.openImport()}
                        className="hover:bg-black/5 dark:hover:bg-white/5"
                      >
                        <Download className="w-4 h-4 mr-2" />
                        {t("mcp.importExisting")}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => mcpPanelRef.current?.openAdd()}
                        className="hover:bg-black/5 dark:hover:bg-white/5"
                      >
                        <Plus className="w-4 h-4 mr-2" />
                        {t("mcp.addMcp")}
                      </Button>
                    </>
                  )}
                  {currentView === "skills" && skillsTarget && (
                    <>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          unifiedSkillsPanelRef.current?.openRestoreFromBackup()
                        }
                        className="hover:bg-black/5 dark:hover:bg-white/5"
                      >
                        <History className="w-4 h-4 mr-2" />
                        {t("skills.restoreFromBackup.button")}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          unifiedSkillsPanelRef.current?.openInstallFromZip()
                        }
                        className="hover:bg-black/5 dark:hover:bg-white/5"
                      >
                        <FolderArchive className="w-4 h-4 mr-2" />
                        {t("skills.installFromZip.button")}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          unifiedSkillsPanelRef.current?.openImport()
                        }
                        className="hover:bg-black/5 dark:hover:bg-white/5"
                      >
                        <Download className="w-4 h-4 mr-2" />
                        {t("skills.import")}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setCurrentView("skillsDiscovery")}
                        className="hover:bg-black/5 dark:hover:bg-white/5"
                      >
                        <Search className="w-4 h-4 mr-2" />
                        {t("skills.discover")}
                      </Button>
                    </>
                  )}
                  {currentView === "skillsDiscovery" && skillsTarget && (
                    <>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => skillsPageRef.current?.refresh()}
                        className="hover:bg-black/5 dark:hover:bg-white/5"
                      >
                        <RefreshCw className="w-4 h-4 mr-2" />
                        {t("skills.refresh")}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => skillsPageRef.current?.openRepoManager()}
                        className="hover:bg-black/5 dark:hover:bg-white/5"
                      >
                        <Settings className="w-4 h-4 mr-2" />
                        {t("skills.repoManager")}
                      </Button>
                    </>
                  )}
                  {currentView === "providers" && (
                    <>
                      <div className="flex items-center gap-1 p-1 bg-muted rounded-xl">
                        <AnimatePresence mode="wait">
                          <motion.div
                            key={
                              activeApp === "openclaw"
                                ? "openclaw"
                                : activeApp === "hermes"
                                  ? "hermes"
                                  : "default"
                            }
                            className="flex items-center gap-1"
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            transition={{ duration: 0.15 }}
                          >
                            {activeApp === "hermes" ? (
                              <>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => setCurrentView("skills")}
                                  className="text-muted-foreground hover:text-foreground hover:bg-black/5 dark:hover:bg-white/5 w-8 px-2"
                                  title={t("skills.manage")}
                                >
                                  <Wrench className="w-4 h-4" />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => setCurrentView("hermesMemory")}
                                  className="text-muted-foreground hover:text-foreground hover:bg-black/5 dark:hover:bg-white/5 w-8 px-2"
                                  title={t("hermes.memory.title")}
                                >
                                  <Brain className="w-4 h-4" />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => void openHermesWebUI()}
                                  className="text-muted-foreground hover:text-foreground hover:bg-black/5 dark:hover:bg-white/5 w-8 px-2"
                                  title={t("hermes.webui.open")}
                                >
                                  <LayoutDashboard className="w-4 h-4" />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => setCurrentView("mcp")}
                                  className="text-muted-foreground hover:text-foreground hover:bg-black/5 dark:hover:bg-white/5 w-8 px-2"
                                  title={t("mcp.title")}
                                >
                                  <McpIcon size={16} />
                                </Button>
                              </>
                            ) : activeApp === "openclaw" ? (
                              <>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => setCurrentView("workspace")}
                                  className="text-muted-foreground hover:text-foreground hover:bg-black/5 dark:hover:bg-white/5 w-8 px-2"
                                  title={t("workspace.manage")}
                                >
                                  <FolderOpen className="w-4 h-4" />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => setCurrentView("openclawEnv")}
                                  className="text-muted-foreground hover:text-foreground hover:bg-black/5 dark:hover:bg-white/5 w-8 px-2"
                                  title={t("openclaw.env.title")}
                                >
                                  <KeyRound className="w-4 h-4" />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() =>
                                    setCurrentView("openclawTools")
                                  }
                                  className="text-muted-foreground hover:text-foreground hover:bg-black/5 dark:hover:bg-white/5 w-8 px-2"
                                  title={t("openclaw.tools.title")}
                                >
                                  <Shield className="w-4 h-4" />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() =>
                                    setCurrentView("openclawAgents")
                                  }
                                  className="text-muted-foreground hover:text-foreground hover:bg-black/5 dark:hover:bg-white/5 w-8 px-2"
                                  title={t("openclaw.agents.title")}
                                >
                                  <Cpu className="w-4 h-4" />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => setCurrentView("sessions")}
                                  className="text-muted-foreground hover:text-foreground hover:bg-black/5 dark:hover:bg-white/5 w-8 px-2"
                                  title={t("sessionManager.title")}
                                >
                                  <History className="w-4 h-4" />
                                </Button>
                              </>
                            ) : (
                              <>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => setCurrentView("skills")}
                                  className={cn(
                                    "text-muted-foreground hover:text-foreground hover:bg-black/5 dark:hover:bg-white/5",
                                    "transition-all duration-200 ease-in-out overflow-hidden",
                                    hasSkillsSupport
                                      ? "opacity-100 w-8 scale-100 px-2"
                                      : "opacity-0 w-0 scale-75 pointer-events-none px-0 -ml-1",
                                  )}
                                  title={t("skills.manage")}
                                >
                                  <Wrench className="flex-shrink-0 w-4 h-4" />
                                </Button>
                                {activeApp !== "claude-desktop" && (
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => setCurrentView("prompts")}
                                    className="text-muted-foreground hover:text-foreground hover:bg-black/5 dark:hover:bg-white/5 w-8 px-2"
                                    title={t("prompts.manage")}
                                  >
                                    <Book className="w-4 h-4" />
                                  </Button>
                                )}
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => setCurrentView("sessions")}
                                  className={cn(
                                    "text-muted-foreground hover:text-foreground hover:bg-black/5 dark:hover:bg-white/5",
                                    "transition-all duration-200 ease-in-out overflow-hidden",
                                    hasSessionSupport
                                      ? "opacity-100 w-8 scale-100 px-2"
                                      : "opacity-0 w-0 scale-75 pointer-events-none px-0 -ml-1",
                                  )}
                                  title={t("sessionManager.title")}
                                >
                                  <History className="flex-shrink-0 w-4 h-4" />
                                </Button>
                                {activeApp !== "claude-desktop" && (
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => setCurrentView("mcp")}
                                    className="text-muted-foreground hover:text-foreground hover:bg-black/5 dark:hover:bg-white/5 w-8 px-2"
                                    title={t("mcp.title")}
                                  >
                                    <McpIcon size={16} />
                                  </Button>
                                )}
                              </>
                            )}
                          </motion.div>
                        </AnimatePresence>
                      </div>

                      <Button
                        onClick={() => setIsAddOpen(true)}
                        size="icon"
                        className={`ml-2 ${addActionButtonClass}`}
                      >
                        <Plus className="w-5 h-5" />
                      </Button>
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
        </header>
      )}

      <main
        className="tuzi-workspace-layout flex-1 min-h-0 flex flex-col overflow-y-auto"
        style={{ marginLeft: sidebarWidth }}
      >
        {isOpenClawView && openclawHealthWarnings.length > 0 && (
          <OpenClawHealthBanner warnings={openclawHealthWarnings} />
        )}
        <CreativeWorkspace
          modeSwitch={modeSwitch}
          updateNotice={<CanvasUpdateNotice />}
          active={currentView === "creative"}
          accountState={account.state}
          selectedKeyId={creativeKeyId}
          onManageAccount={() => {
            setAccountFullWorkspace(true);
            setCurrentView("account");
          }}
          navigation={
            currentView === "creative" ? assistantNavigation : undefined
          }
          reserveMacControls={isMac()}
          reserveWindowControls={useAppWindowControls}
        />
        <EmbeddedSite
          site={websiteView ? (currentView as "direct" | "shop") : null}
          navigation={
            websiteView && websiteNavigationOpen ? (
              <WebsiteNavigationPanel
                {...navigationProps}
                onClose={() => setWebsiteNavigationOpen(false)}
              />
            ) : undefined
          }
        />
        {currentView !== "creative" && !websiteView && (
          <Suspense
            fallback={
              <div
                role="status"
                className="m-auto text-sm text-muted-foreground"
              >
                {t("common.loading")}
              </div>
            }
          >
            {renderContent()}
          </Suspense>
        )}
      </main>

      {configureKey && account.state.identity && (
        <ConfigureTool
          key={`${account.state.generation}:${configureKey.key.id}`}
          state={account.state}
          keyDto={configureKey.key}
          onCreative={(key) => {
            setCreativeKeyId(key.id);
            setConfigureKey(null);
            setCurrentView("creative");
          }}
          model={configureKey.model}
          onClose={() => setConfigureKey(null)}
          onExisting={(app, providerId) => {
            setConfigureKey(null);
            if (isNativeTool(app)) setCurrentView(app);
            else {
              setActiveApp(app);
              setCurrentView("providers");
            }
            setAccountProviderFocus({ app, providerId });
          }}
          onReady={(draft) => {
            setConfigureKey(null);
            if (isNativeTool(draft.appId)) setCurrentView(draft.appId);
            else {
              setActiveApp(draft.appId);
              setCurrentView("providers");
            }
            setAccountProviderFocus({ app: draft.appId });
            setTuziDraft(draft);
          }}
        />
      )}
      <Suspense
        fallback={
          <div
            role="status"
            className="fixed inset-x-0 top-16 text-center text-sm"
          >
            {t("common.loading")}
          </div>
        }
      >
        {tuziDraft &&
          tuziDraft.generation === account.state.generation &&
          (isNativeTool(tuziDraft.appId) ? (
            <TuziNativeToolDialog
              draft={tuziDraft as TuziProviderDraft<NativeTool>}
              onClose={() => setTuziDraft(null)}
              onSaved={(providerId) => {
                setAccountProviderFocus({ app: tuziDraft.appId, providerId });
                setTuziDraft(null);
              }}
            />
          ) : (
            <TuziProviderDialog
              draft={tuziDraft as TuziProviderDraft<AppId>}
              onClose={() => setTuziDraft(null)}
              onSaved={(providerId) => {
                setAccountProviderFocus({ app: tuziDraft.appId, providerId });
                setTuziDraft(null);
              }}
            />
          ))}
        {isAddOpen && (
          <AddProviderDialog
            open={isAddOpen}
            onOpenChange={setIsAddOpen}
            appId={activeApp}
            onSubmit={addProvider}
          />
        )}

        {effectiveEditingProvider && (
          <EditProviderDialog
            open={Boolean(editingProvider)}
            provider={effectiveEditingProvider}
            onOpenChange={(open) => {
              if (!open) {
                setEditingProvider(null);
              }
            }}
            onSubmit={handleEditProvider}
            appId={activeApp}
            isProxyTakeover={isProxyRunning && isCurrentAppTakeoverActive}
          />
        )}

        {effectiveUsageProvider && (
          <UsageScriptModal
            key={effectiveUsageProvider.id}
            provider={effectiveUsageProvider}
            appId={activeApp}
            isOpen={Boolean(usageProvider)}
            onClose={() => setUsageProvider(null)}
            onSave={(script) => {
              if (usageProvider) {
                void saveUsageScript(usageProvider, script);
              }
            }}
          />
        )}
      </Suspense>
      <ConfirmDialog
        isOpen={Boolean(confirmAction)}
        title={
          confirmAction?.action === "remove"
            ? t("confirm.removeProvider")
            : confirmAction?.action === "clearConfig"
              ? t("confirm.clearProviderConfig", {
                  defaultValue: "清除供应商配置",
                })
              : t("confirm.deleteProvider")
        }
        message={
          confirmAction
            ? confirmAction.action === "remove"
              ? t("confirm.removeProviderMessage", {
                  name: confirmAction.provider.name,
                })
              : confirmAction.action === "clearConfig"
                ? confirmAction.appId === "codex"
                  ? t("confirm.clearCodexProviderConfigMessage", {
                      name: confirmAction.provider.name,
                      defaultValue:
                        '是否清除“{{name}}”的当前 Codex 配置？\n\n将清除：\n- ~/.codex/config.toml 中该供应商对应的 model_provider/profile 配置段；\n- 如果当前 model_provider 指向该供应商，会改为 model_provider = ""；\n- tuzi-switch 为该供应商创建的 Codex profile 文件；\n- env_key 对应的环境变量；\n- 卡片中保存的 API Key / env_key / 写入状态。\n\n不会删除：\n- 供应商卡片；\n- ~/.codex/auth.json；\n- 其他供应商配置。\n\n清除后如需继续使用，需要重新填写 Key 并保存/启用。',
                    })
                  : confirmAction.appId === "claude" ||
                      confirmAction.appId === "gemini"
                    ? t("confirm.clearEnvProviderConfigMessage", {
                        name: confirmAction.provider.name,
                        defaultValue:
                          "是否清除“{{name}}”写入客户端的环境变量配置？\n\n将清除：\n- 该供应商写入客户端配置文件中的 API Key / Base URL 等环境变量；\n- 卡片中保存的 API Key / 环境变量配置；\n- 如果它是当前供应商，会清空当前使用状态。\n\n不会删除：\n- 供应商卡片；\n- 其他供应商配置。\n\n清除后如需继续使用，需要重新填写 Key 并保存/启用。",
                      })
                    : t("confirm.clearProviderConfigMessage", {
                        name: confirmAction.provider.name,
                        defaultValue:
                          "是否清除“{{name}}”写入真实客户端的相关配置？\n\n将从客户端配置中移除该供应商，并清空卡片的写入状态；不会删除供应商卡片。清除后如需继续使用，需要重新保存/启用。",
                      })
                : t("confirm.deleteProviderMessage", {
                    name: confirmAction.provider.name,
                  })
            : ""
        }
        onConfirm={() => void handleConfirmAction()}
        onCancel={() => setConfirmAction(null)}
      />

      <ConfirmDialog
        isOpen={launchDashboardOpen}
        title={t("hermes.webui.launchConfirmTitle")}
        message={t("hermes.webui.launchConfirmMessage")}
        confirmText={t("hermes.webui.launchConfirmAction")}
        variant="info"
        onConfirm={() => {
          setLaunchDashboardOpen(false);
          void (async () => {
            try {
              await hermesApi.launchDashboard();
              toast.success(t("hermes.webui.launching"));
            } catch (error) {
              toast.error(t("hermes.webui.launchFailed"), {
                description: extractErrorMessage(error) || undefined,
              });
            }
          })();
        }}
        onCancel={() => setLaunchDashboardOpen(false)}
      />

      <DeepLinkImportDialog />
      <FirstRunNoticeDialog />
    </div>
  );
}

export default App;
