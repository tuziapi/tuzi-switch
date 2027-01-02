import { UpdateProvider } from "@/contexts/UpdateContext";
import { Suspense, type ComponentType, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, fireEvent, within } from "@testing-library/react";
import { describe, it, expect, beforeEach, vi } from "vitest";
import { http, HttpResponse } from "msw";
import { server } from "../msw/server";
import { disconnectedAccount } from "@/lib/api/account";
import { providersApi } from "@/lib/api/providers";
import {
  deleteProvider as deleteProviderState,
  resetProviderState,
  setCurrentProviderId,
  setLiveProviderIds,
  setProviders,
} from "../msw/state";
import { emitTauriEvent } from "../msw/tauriMocks";

const toastSuccessMock = vi.fn();
const toastErrorMock = vi.fn();

vi.mock("@/lib/updater", () => ({
  checkForUpdate: vi.fn().mockResolvedValue({ status: "up-to-date" }),
}));

vi.mock("sonner", () => ({
  toast: {
    dismiss: vi.fn(),
    info: vi.fn(),
    success: (...args: unknown[]) => toastSuccessMock(...args),
    error: (...args: unknown[]) => toastErrorMock(...args),
  },
}));

vi.mock("@/features/creative/CreativeWorkspace", () => ({
  CreativeWorkspace: ({ active, navigation, modeSwitch }: { active: boolean; navigation?: ReactNode; modeSwitch?: ReactNode }) =>
    active ? <section data-testid="creative-workspace">{navigation}{modeSwitch}Creative workspace</section> : null,
}));

vi.mock("@/components/providers/ProviderList", () => ({
  ProviderList: ({
    providers,
    currentProviderId,
    onSwitch,
    onEdit,
    onDelete,
    onDuplicate,
    onConfigureUsage,
    onRemoveFromConfig,
    onClearConfig,
    onOpenWebsite,
    onCreate,
    focusRequest,
  }: any) => (
    <div>
      <div data-testid="focused-provider">{focusRequest?.providerId}</div>
      <div data-testid="provider-list">{JSON.stringify(providers)}</div>
      <div data-testid="current-provider">{currentProviderId}</div>
      <button onClick={() => onSwitch(providers[currentProviderId])}>
        switch
      </button>
      <button onClick={() => onEdit(providers[currentProviderId])}>edit</button>
      <button onClick={() => onDuplicate(providers[currentProviderId])}>
        duplicate
      </button>
      <button onClick={() => onConfigureUsage(providers[currentProviderId])}>
        usage
      </button>
      <button onClick={() => onDelete?.(providers[currentProviderId])}>
        delete
      </button>
      {onRemoveFromConfig && (
        <button
          onClick={() => onRemoveFromConfig(providers[currentProviderId])}
        >
          remove-config
        </button>
      )}
      {onClearConfig && (
        <button onClick={() => onClearConfig(providers[currentProviderId])}>
          clear-config
        </button>
      )}
      <button onClick={() => onOpenWebsite("https://example.com")}>
        open-website
      </button>
      <button onClick={() => onCreate?.()}>create</button>
    </div>
  ),
}));

vi.mock("@/components/providers/AddProviderDialog", () => ({
  AddProviderDialog: ({ open, onOpenChange, onSubmit, appId }: any) =>
    open ? (
      <div data-testid="add-provider-dialog">
        <button
          onClick={() =>
            onSubmit({
              name: `New ${appId} Provider`,
              settingsConfig: {},
              category: "custom",
              sortIndex: 99,
            })
          }
        >
          confirm-add
        </button>
        <button onClick={() => onOpenChange(false)}>close-add</button>
      </div>
    ) : null,
}));

vi.mock("@/components/providers/EditProviderDialog", () => ({
  EditProviderDialog: ({ open, provider, onSubmit, onOpenChange }: any) =>
    open ? (
      <div data-testid="edit-provider-dialog">
        <button
          onClick={() =>
            onSubmit({
              provider: {
                ...provider,
                name: `${provider.name}-edited`,
              },
              originalId: provider.id,
            })
          }
        >
          confirm-edit
        </button>
        <button onClick={() => onOpenChange(false)}>close-edit</button>
      </div>
    ) : null,
}));

vi.mock("@/components/UsageScriptModal", () => ({
  default: ({ isOpen, provider, onSave, onClose }: any) =>
    isOpen ? (
      <div data-testid="usage-modal">
        <span data-testid="usage-provider">{provider?.id}</span>
        <button onClick={() => onSave("script-code")}>save-script</button>
        <button onClick={() => onClose()}>close-usage</button>
      </div>
    ) : null,
}));

vi.mock("@/components/ConfirmDialog", () => ({
  ConfirmDialog: ({ isOpen, onConfirm, onCancel }: any) =>
    isOpen ? (
      <div data-testid="confirm-dialog">
        <button onClick={() => onConfirm()}>confirm-action</button>
        <button onClick={() => onCancel()}>cancel-delete</button>
      </div>
    ) : null,
}));

vi.mock("@/components/shell/TuziSidebar", () => ({
  TuziSidebar: ({ activeApp, onSwitchApp, onNavigate, currentView, modeSwitch }: any) => (
    <div data-testid="app-switcher">
      {modeSwitch}
      <button onClick={() => onNavigate("providers")}>assistant-home</button>
      <button
        onClick={() => onNavigate("account")}
        aria-current={currentView === "account" ? "page" : undefined}
      >
        account.title
      </button>
      <span>{activeApp}</span>
      {[
        "creative",
        "direct",
        "shop",
        "prompts",
        "skills",
        "sessions",
        "auth",
        "usage",
        "agents",
        "grokbuild",
        "pi",
        "mcode",
      ].map((view) => (
        <button key={view} onClick={() => onNavigate(view)}>
          nav-{view}
        </button>
      ))}
      <button
        onClick={() => {
          onSwitchApp("claude-desktop");
          onNavigate("providers");
        }}
      >
        switch-desktop
      </button>
      <button
        onClick={() => {
          onSwitchApp("claude");
          onNavigate("providers");
        }}
      >
        switch-claude
      </button>
      <button
        onClick={() => {
          onSwitchApp("codex");
          onNavigate("providers");
        }}
      >
        switch-codex
      </button>
      <button
        onClick={() => {
          onSwitchApp("openclaw");
          onNavigate("providers");
        }}
      >
        switch-openclaw
      </button>
    </div>
  ),
}));

vi.mock("@/components/UpdateBadge", () => ({
  UpdateBadge: ({ onClick }: any) => (
    <button onClick={onClick}>update-badge</button>
  ),
}));

vi.mock("@/components/mcp/McpPanel", () => ({
  default: ({ open, onOpenChange }: any) =>
    open ? (
      <div data-testid="mcp-panel">
        <button onClick={() => onOpenChange(false)}>close-mcp</button>
      </div>
    ) : (
      <button onClick={() => onOpenChange(true)}>open-mcp</button>
    ),
}));

vi.mock("@/components/prompts/PromptPanel", () => ({
  default: ({ appId }: any) => <div data-testid="prompt-target">{appId}</div>,
}));
vi.mock("@/components/skills/UnifiedSkillsPanel", () => ({
  default: ({ currentApp }: any) => (
    <div data-testid="skills-target">{currentApp}</div>
  ),
}));
vi.mock("@/components/sessions/SessionManagerPage", () => ({
  SessionManagerPage: ({ appId }: any) => (
    <div data-testid="session-filter">{appId}</div>
  ),
}));
vi.mock("@/components/settings/AuthCenterPanel", () => ({
  AuthCenterPanel: () => <div data-testid="tool-auth-center" />,
}));
vi.mock("@/components/settings/SettingsPage", () => ({
  SettingsPage: ({
    onImportSuccess,
  }: {
    onImportSuccess: () => Promise<void>;
  }) => <button onClick={onImportSuccess}>synthetic-import-completed</button>,
}));
vi.mock("@/components/usage/UsageDashboard", () => ({
  UsageDashboard: () => <div data-testid="local-usage-dashboard" />,
}));

const renderApp = (AppComponent: ComponentType) => {
  const client = new QueryClient();
  const view = render(
    <QueryClientProvider client={client}>
      <Suspense fallback={<div data-testid="loading">loading</div>}>
        <UpdateProvider>
          <AppComponent />
        </UpdateProvider>
      </Suspense>
    </QueryClientProvider>,
  );
  return { ...view, client };
};

// Keep real account pages for existing tests; this fixture isolates App's
// navigation after a successful tool transaction without writing tool files.
vi.mock("@/components/account/AccountPage", async (original) => {
  const real =
    await original<typeof import("@/components/account/AccountPage")>();
  return {
    ...real,
    AccountPage: (props: any) =>
      props.account.state.identity?.username === "synthetic-b10" ? (
        <button onClick={() => props.onConfigureKey({ id: "synthetic-key" })}>
          configure-synthetic-key
        </button>
      ) : (
        <real.AccountPage {...props} />
      ),
  };
});
vi.mock("@/components/account/ConfigureTool", () => ({
  ConfigureTool: ({ onReady, state }: any) => (
    <>
      <button
        onClick={() =>
          onReady({ appId: "codex", generation: state.generation })
        }
      >
        prepare-synthetic-config
      </button>
      {["grokbuild", "pi", "mcode"].map((appId) => (
        <button
          key={appId}
          onClick={() => onReady({ appId, generation: state.generation })}
        >
          prepare-{appId}
        </button>
      ))}
    </>
  ),
}));
vi.mock("@/components/providers/TuziProviderDialog", async (original) => ({
  ...(await original<
    typeof import("@/components/providers/TuziProviderDialog")
  >()),
  TuziProviderDialog: ({ onSaved }: any) => (
    <button onClick={() => onSaved("codex-1")}>save-synthetic-config</button>
  ),
}));

vi.mock("@/components/providers/TuziNativeToolDialog", () => ({
  TuziNativeToolDialog: ({ draft, onSaved }: any) => (
    <button onClick={() => onSaved("native-synthetic")}>
      save-{draft.appId}
    </button>
  ),
}));
vi.mock("@/components/providers/NativeToolPage", () => ({
  NativeToolPage: ({ tool, focusRequest }: any) => (
    <div data-testid="native-page">
      {tool}
      <span data-testid="native-focus">{focusRequest?.providerId}</span>
    </div>
  ),
}));

async function openNavigation(firstRun = false) {
  if (firstRun) {
    fireEvent.click(await screen.findByRole("button", { name: "firstRunNotice.confirm" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  }
  if (!screen.queryByTestId("app-switcher"))
    fireEvent.click(await screen.findByRole("button", { name: "兔子助手导航" }));
}

describe("App integration with MSW", () => {
  beforeEach(() => {
    localStorage.removeItem("tuzi-switch-last-app");
    localStorage.removeItem("tuzi-switch-last-view");
    localStorage.removeItem("tuzi-sidebar-collapsed");
    server.use(
      http.post("http://tauri.local/account_get_state", () =>
        HttpResponse.json(disconnectedAccount),
      ),
      http.post("http://tauri.local/get_current_import_urls", () =>
        HttpResponse.json([]),
      ),
      http.post("http://tauri.local/account_take_open_request", () =>
        HttpResponse.json(false),
      ),
    );
    resetProviderState();
    toastSuccessMock.mockReset();
    toastErrorMock.mockReset();
  });

  it("cancels pre-restore inactive Skills requests before refreshing caches", async () => {
    const { default: App } = await import("@/App");
    const { client } = renderApp(App);
    await openNavigation(true);
    fireEvent.click(screen.getByTitle("common.settings"));
    const complete = await screen.findByText("synthetic-import-completed");
    const key = ["skills", "installed"];
    let finishOld!: (value: string[]) => void;
    const oldRequest = client
      .fetchQuery({
        queryKey: key,
        queryFn: () =>
          new Promise<string[]>((resolve) => {
            finishOld = resolve;
          }),
        staleTime: Infinity,
      })
      .catch(() => undefined); // SQL restore intentionally cancels the old request.
    fireEvent.click(complete);
    await waitFor(() =>
      expect(client.getQueryState(key)?.isInvalidated).toBe(true),
    );
    finishOld(["synthetic-before-restore"]);
    await oldRequest;
    const readRestored = vi.fn(async () => ["synthetic-after-restore"]);
    const shown = await client.fetchQuery({
      queryKey: key,
      queryFn: readRestored,
      staleTime: Infinity,
    });
    expect(shown).toEqual(["synthetic-after-restore"]);
    expect(readRestored).toHaveBeenCalledOnce();
  });

  it("invalidates inactive Skills and prompt caches after SQL restore", async () => {
    const { default: App } = await import("@/App");
    const { client } = renderApp(App);
    await openNavigation(true);
    fireEvent.click(screen.getByTitle("common.settings"));
    const complete = await screen.findByText("synthetic-import-completed");
    const keys = [
      ["skills", "installed"],
      ["skills", "backups"],
      ["prompts", "claude"],
    ];
    for (const key of keys) client.setQueryData(key, ["synthetic-old"]);
    fireEvent.click(complete);
    await waitFor(() => {
      for (const key of keys)
        expect(client.getQueryState(key)?.isInvalidated).toBe(true);
    });
  });

  it.each(["creative", "direct", "shop"])("keeps %s account visits full width but resets on launch", async (source) => {
    const { default: App } = await import("@/App");
    const instance = renderApp(App);
    await openNavigation(true);
    expect(screen.getByRole("main")).toHaveStyle({ marginLeft: "228px" });
    fireEvent.click(screen.getByText(`nav-${source}`));
    await waitFor(() => expect(screen.queryByTestId("app-switcher")).not.toBeInTheDocument());
    await openNavigation();
    fireEvent.click(screen.getByRole("button", { name: "account.title" }));
    await waitFor(() => expect(screen.queryByTestId("app-switcher")).not.toBeInTheDocument());
    expect(screen.getByRole("main")).toHaveStyle({ marginLeft: "0px" });
    await openNavigation();
    fireEvent.click(screen.getByRole("button", { name: "account.title" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByRole("main")).toHaveStyle({ marginLeft: "0px" });
    instance.unmount();
    renderApp(App);
    await waitFor(() => expect(screen.getByTestId("app-switcher")).toBeVisible());
    expect(screen.getByRole("main")).toHaveStyle({ marginLeft: "228px" });
  });

  it("reserves native Mac controls on account and website headers", async () => {
    const platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("MacIntel");
    try {
      const { default: App } = await import("@/App");
      renderApp(App);
      await openNavigation(true);
      for (const view of ["account.title", "nav-direct", "nav-shop"]) {
        fireEvent.click(within(screen.getByTestId("app-switcher")).getByText(view));
        await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
        const header = screen.getByRole("banner").firstElementChild;
        if (view === "account.title") {
          expect(screen.getByRole("banner")).toHaveStyle({ left: "228px" });
        } else {
          expect(header).toHaveStyle({ paddingInlineStart: "96px" });
        }
        await openNavigation();
      }
    } finally {
      platform.mockRestore();
    }
  });

  it("restores the previous tool and work page through the mode switch", async () => {
    const { default: App } = await import("@/App");
    renderApp(App);
    await openNavigation(true);
    fireEvent.click(screen.getByText("switch-codex"));
    await screen.findByTestId("provider-list");
    fireEvent.click(screen.getByRole("button", { name: "创作" }));
    await screen.findByTestId("creative-workspace");
    fireEvent.click(screen.getByRole("button", { name: "工作" }));
    expect(await screen.findByTestId("provider-list")).toHaveTextContent("codex-1");
    expect(screen.queryByTestId("creative-workspace")).toBeNull();
    fireEvent.click(screen.getByText("nav-prompts"));
    fireEvent.click(screen.getByRole("button", { name: "创作" }));
    await screen.findByTestId("creative-workspace");
    fireEvent.click(screen.getByRole("button", { name: "工作" }));
    expect(await screen.findByTestId("prompt-target")).toBeInTheDocument();
  });

  it("preserves an explicitly selected work target across creative mode", async () => {
    const { default: App } = await import("@/App");
    renderApp(App);
    await openNavigation(true);
    fireEvent.click(screen.getByText("switch-codex"));
    await screen.findByTestId("provider-list");
    fireEvent.click(screen.getByText("nav-prompts"));
    fireEvent.change(await screen.findByRole("combobox", { name: "navigation.targetTool" }), { target: { value: "gemini" } });
    expect(await screen.findByTestId("prompt-target")).toHaveTextContent("gemini");
    fireEvent.click(screen.getByRole("button", { name: "创作" }));
    await screen.findByTestId("creative-workspace");
    fireEvent.click(screen.getByRole("button", { name: "工作" }));
    expect(await screen.findByTestId("prompt-target")).toHaveTextContent("gemini");
  });

  it("keeps a native tool workspace without an implicit target after a mode round trip", async () => {
    const { default: App } = await import("@/App");
    renderApp(App);
    await openNavigation(true);
    fireEvent.click(screen.getByText("nav-pi"));
    fireEvent.click(screen.getByText("nav-prompts"));
    expect(await screen.findByRole("combobox", { name: "navigation.targetTool" })).toHaveValue("");
    fireEvent.click(screen.getByRole("button", { name: "创作" }));
    await screen.findByTestId("creative-workspace");
    fireEvent.click(screen.getByRole("button", { name: "工作" }));
    expect(await screen.findByRole("combobox", { name: "navigation.targetTool" })).toHaveValue("");
    expect(screen.queryByTestId("prompt-target")).toBeNull();
  });

  it("leaves Escape to the active creative workspace instead of navigating to providers", async () => {
    const { default: App } = await import("@/App");
    renderApp(App);
    fireEvent.click(await screen.findByRole("button", { name: "firstRunNotice.confirm" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await openNavigation();
    fireEvent.click(screen.getByText("nav-creative"));
    expect(await screen.findByTestId("creative-workspace")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.getByTestId("creative-workspace")).toBeInTheDocument();
    expect(screen.queryByTestId("provider-list")).not.toBeInTheDocument();
  });

  it.each([
    ["direct", "直连站页面"],
    ["shop", "兔小店页面"],
  ])("returns from %s to the existing creative workspace and account home", async (view, label) => {
    const { default: App } = await import("@/App");
    renderApp(App);
    fireEvent.click(await screen.findByRole("button", { name: "firstRunNotice.confirm" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await openNavigation();
    fireEvent.click(await screen.findByText(`nav-${view}`));
    expect(await screen.findByRole("region", { name: label })).toBeVisible();
    expect(screen.getByText("请在兔子助手桌面应用中使用内嵌网站")).toBeVisible();
    await waitFor(() => expect(screen.queryByTestId("app-switcher")).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "兔子助手导航" }));
    fireEvent.click(within(screen.getByTestId("app-switcher")).getByText("nav-creative"));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(await screen.findByTestId("creative-workspace")).toBeVisible();
    expect(screen.queryByRole("region", { name: label })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "兔子助手导航" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByText("account.title"));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(screen.queryByTestId("app-switcher")).not.toBeInTheDocument());
    expect(screen.queryByTestId("creative-workspace")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "兔子助手导航" })).toBeVisible();
    expect(screen.getByRole("main")).toHaveStyle({ marginLeft: "0px" });
    await openNavigation();
    fireEvent.click(screen.getByText("assistant-home"));
    await waitFor(() => expect(screen.getByTestId("provider-list")).toBeVisible());
    await waitFor(() => expect(screen.getByTestId("app-switcher")).toBeVisible());
    expect(screen.getByRole("main")).toHaveStyle({ marginLeft: "228px" });
  });

  it("requires an explicit target when entering a global editor from a native tool", async () => {
    localStorage.setItem("tuzi-switch-last-view", "prompts");
    localStorage.setItem("tuzi-switch-last-app", "codex");
    const { default: App } = await import("@/App");
    renderApp(App);
    await openNavigation(true);
    fireEvent.click(await screen.findByText("nav-pi"));
    fireEvent.click(screen.getByText("nav-prompts"));
    expect(screen.queryByTestId("prompt-target")).not.toBeInTheDocument();
    expect(
      await screen.findByRole("combobox", { name: "navigation.targetTool" }),
    ).toHaveValue("");
  });

  it.each([false, true])("preserves the assistant tool and collapsed preference (%s) across account visits", async (collapsed) => {
    localStorage.setItem("tuzi-switch-last-app", "codex");
    localStorage.setItem("tuzi-sidebar-collapsed", String(collapsed));
    const { default: App } = await import("@/App");
    renderApp(App);
    await openNavigation(true);
    fireEvent.click(screen.getByText("assistant-home"));
    await waitFor(() => expect(screen.getByTestId("provider-list")).toBeVisible());
    expect(screen.getByTestId("current-provider")).toHaveTextContent("codex-1");
    expect(screen.getByRole("main")).toHaveStyle({ marginLeft: collapsed ? "68px" : "228px" });
    fireEvent.click(screen.getByRole("button", { name: "account.title" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "account.title" })).toHaveAttribute("aria-current", "page"));
    expect(screen.getByTestId("app-switcher")).toBeVisible();
    expect(screen.getByRole("main")).toHaveStyle({ marginLeft: collapsed ? "68px" : "228px" });
    expect(screen.getByRole("banner")).toHaveStyle({ left: collapsed ? "68px" : "228px", height: "52px" });
    await openNavigation();
    fireEvent.click(screen.getByText("assistant-home"));
    await waitFor(() => expect(screen.getByTestId("provider-list")).toBeVisible());
    expect(screen.getByTestId("current-provider")).toHaveTextContent("codex-1");
    expect(screen.getByRole("main")).toHaveStyle({ marginLeft: collapsed ? "68px" : "228px" });
    expect(localStorage.getItem("tuzi-sidebar-collapsed")).toBe(String(collapsed));
  });

  it("routes the Agents entry through the real native file API after explicit target selection", async () => {
    const reads: string[] = [];
    server.use(
      http.post("http://tauri.local/agents_read", async ({ request }) => {
        const { tool } = (await request.json()) as { tool: string };
        reads.push(tool);
        return HttpResponse.json({
          revision: "synthetic",
          path: "/synthetic/agents",
          files: [],
          canRestore: false,
        });
      }),
    );
    localStorage.setItem("tuzi-switch-last-view", "agents");
    const { default: App } = await import("@/App");
    renderApp(App);
    const notice = await screen.findByRole("button", {
      name: "firstRunNotice.confirm",
    });
    fireEvent.click(notice);
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    await openNavigation();
    fireEvent.click(screen.getByText("nav-pi"));
    fireEvent.click(screen.getByText("nav-agents"));
    expect(reads).toEqual([]);
    fireEvent.change(
      await screen.findByRole("combobox", { name: "navigation.targetTool" }),
      { target: { value: "opencode" } },
    );
    expect(await screen.findByText("agents.empty")).toBeInTheDocument();
    expect(reads).toEqual(["opencode"]);
    expect(screen.getByRole("button", { name: "agents.add" })).toBeEnabled();
  });

  it("exposes real global page containers and all-tool sessions", async () => {
    localStorage.setItem("tuzi-switch-last-view", "auth");
    const { default: App } = await import("@/App");
    renderApp(App);
    await openNavigation(true);
    fireEvent.click(await screen.findByText("nav-auth"));
    expect(await screen.findByTestId("tool-auth-center")).toBeInTheDocument();
    expect(screen.getByText("navigation.authScope")).toBeInTheDocument();
    fireEvent.click(screen.getByText("nav-usage"));
    expect(
      await screen.findByTestId("local-usage-dashboard"),
    ).toBeInTheDocument();
    expect(screen.getByText("navigation.localUsageScope")).toBeInTheDocument();
    fireEvent.click(screen.getByText("nav-sessions"));
    expect(await screen.findByTestId("session-filter")).toHaveTextContent(
      "all",
    );
  });

  it.each(["switch-desktop", "nav-grokbuild", "nav-pi", "nav-mcode"])(
    "does not silently select Claude for %s workspace actions",
    async (entry) => {
      const { default: App } = await import("@/App");
      renderApp(App);
      await screen.findByTestId("app-switcher");
      const notice = await screen.findByRole("button", {
        name: "firstRunNotice.confirm",
      });
      if (notice) {
        fireEvent.click(notice);
        await waitFor(() =>
          expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
        );
      }
      await openNavigation();
      fireEvent.click(screen.getByText(entry));
      fireEvent.click(screen.getByText("nav-skills"));
      expect(
        await screen.findByRole("combobox", { name: "navigation.targetTool" }),
      ).toHaveValue("");
      expect(screen.queryByTestId("skills-target")).not.toBeInTheDocument();
      fireEvent.change(
        screen.getByRole("combobox", { name: "navigation.targetTool" }),
        { target: { value: "codex" } },
      );
      expect(await screen.findByTestId("skills-target")).toHaveTextContent(
        "codex",
      );
      fireEvent.click(screen.getByText("nav-prompts"));
      expect(await screen.findByTestId("prompt-target")).toHaveTextContent(
        "codex",
      );
    },
  );

  it.each([null, "providers", "settings", "prompts", "agents", "pi"])(
    "starts on account despite saved view %s and keeps tools usable",
    async (savedView) => {
      if (savedView) localStorage.setItem("tuzi-switch-last-view", savedView);
      localStorage.setItem("tuzi-switch-last-app", "codex");
      const { default: App } = await import("@/App");
      renderApp(App);
      await screen.findByTestId("app-switcher");
      const notice = await screen.findByRole("button", {
        name: "firstRunNotice.confirm",
      });
      fireEvent.click(notice);
      await waitFor(() =>
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
      );
      await waitFor(() =>
        expect(screen.getByRole("status")).toHaveTextContent(
          "account.status.disconnected",
        ),
      );
      expect(screen.getByText("account.connectRequired")).toBeInTheDocument();
      expect(screen.queryByTestId("provider-list")).not.toBeInTheDocument();
      expect(localStorage.getItem("tuzi-switch-last-app")).toBe("codex");
      expect(screen.getByTestId("app-switcher")).toBeVisible();
      expect(screen.queryByRole("button", { name: "兔子助手导航" })).not.toBeInTheDocument();
      expect(screen.getByRole("main")).toHaveStyle({ marginLeft: "228px" });
      expect(
        screen.queryByRole("button", { name: "account.tools" }),
      ).not.toBeInTheDocument();
      await openNavigation();
      fireEvent.click(screen.getByText("switch-claude"));
      expect(await screen.findByTestId("provider-list")).toBeInTheDocument();
      fireEvent.click(screen.getByText("switch-openclaw"));
      expect(await screen.findByTitle("workspace.manage")).toBeInTheDocument();
      fireEvent.click(screen.getByText("switch-claude"));
      expect(await screen.findByTitle("skills.manage")).toBeInTheDocument();
      expect(screen.getByTitle("sessionManager.title")).toBeInTheDocument();
    },
  );

  it("keeps saved configuration focused without an account return banner", async () => {
    server.use(
      http.post("http://tauri.local/account_get_state", () =>
        HttpResponse.json({
          ...disconnectedAccount,
          status: "connected",
          generation: 10,
          identity: {
            userId: "synthetic-user",
            username: "synthetic-b10",
            displayName: "Synthetic B10",
            connectionId: "synthetic-b10",
          },
        }),
      ),
    );
    const { default: App } = await import("@/App");
    renderApp(App);
    await screen.findByTestId("app-switcher");
    fireEvent.click(
      await screen.findByRole("button", { name: "firstRunNotice.confirm" }),
    );
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    fireEvent.click(await screen.findByText("configure-synthetic-key"));
    fireEvent.click(await screen.findByText("prepare-synthetic-config"));
    expect(
      screen.queryByText("配置保存后，可在此启用或检查"),
    ).not.toBeInTheDocument();
    fireEvent.click(await screen.findByText("save-synthetic-config"));
    await waitFor(() =>
      expect(screen.getByTestId("focused-provider")).toHaveTextContent(
        "codex-1",
      ),
    );
    expect(screen.queryByText("← 返回兔子账户")).not.toBeInTheDocument();
    expect(screen.queryByText(/已定位配置：/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "account.title" }));
    expect(
      await screen.findByText("configure-synthetic-key"),
    ).toBeInTheDocument();
  });

  it.each(["grokbuild", "pi", "mcode"])(
    "navigates an account draft to %s and locates the saved native provider",
    async (tool) => {
      server.use(
        http.post("http://tauri.local/account_get_state", () =>
          HttpResponse.json({
            ...disconnectedAccount,
            status: "connected",
            generation: 10,
            identity: {
              userId: "synthetic-user",
              username: "synthetic-b10",
              displayName: "Synthetic",
              connectionId: "synthetic",
            },
          }),
        ),
      );
      const { default: App } = await import("@/App");
      renderApp(App);
      await screen.findByTestId("app-switcher");
      fireEvent.click(
        await screen.findByRole("button", { name: "firstRunNotice.confirm" }),
      );
      await waitFor(() =>
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
      );
      fireEvent.click(await screen.findByText("configure-synthetic-key"));
      fireEvent.click(await screen.findByText(`prepare-${tool}`));
      expect(await screen.findByTestId("native-page")).toHaveTextContent(tool);
      fireEvent.click(await screen.findByText(`save-${tool}`));
      await waitFor(() =>
        expect(screen.getByTestId("native-focus")).toHaveTextContent(
          "native-synthetic",
        ),
      );
      expect(screen.queryByTestId("focused-provider")).not.toBeInTheDocument();
    },
  );

  it("covers basic provider flows via real hooks", async () => {
    const { default: App } = await import("@/App");
    renderApp(App);
    await openNavigation(true);
    fireEvent.click(await screen.findByText("switch-claude"));

    await waitFor(() =>
      expect(screen.getByTestId("provider-list").textContent).toContain(
        "claude-1",
      ),
    );

    fireEvent.click(screen.getByText("switch-codex"));
    await waitFor(() =>
      expect(screen.getByTestId("provider-list").textContent).toContain(
        "codex-1",
      ),
    );

    fireEvent.click(screen.getByText("usage"));
    expect(await screen.findByTestId("usage-modal")).toBeInTheDocument();
    fireEvent.click(screen.getByText("save-script"));
    fireEvent.click(screen.getByText("close-usage"));

    fireEvent.click(screen.getByText("create"));
    expect(await screen.findByTestId("add-provider-dialog")).toBeInTheDocument();
    fireEvent.click(screen.getByText("confirm-add"));
    await waitFor(() =>
      expect(screen.getByTestId("provider-list").textContent).toMatch(
        /New codex Provider/,
      ),
    );

    fireEvent.click(screen.getByText("edit"));
    expect(await screen.findByTestId("edit-provider-dialog")).toBeInTheDocument();
    fireEvent.click(screen.getByText("confirm-edit"));
    await waitFor(() =>
      expect(screen.getByTestId("provider-list").textContent).toMatch(
        /-edited/,
      ),
    );

    fireEvent.click(screen.getByText("switch"));
    fireEvent.click(screen.getByText("duplicate"));
    await waitFor(() =>
      expect(screen.getByTestId("provider-list").textContent).toMatch(/copy/),
    );

    fireEvent.click(screen.getByText("open-website"));

    emitTauriEvent("provider-switched", {
      appType: "codex",
      providerId: "codex-2",
    });

    expect(toastErrorMock).not.toHaveBeenCalled();
    expect(toastSuccessMock).toHaveBeenCalled();
  });

  it("shows toast when auto sync fails in background", async () => {
    const { default: App } = await import("@/App");
    renderApp(App);
    await openNavigation(true);
    fireEvent.click(await screen.findByText("switch-claude"));

    await waitFor(() =>
      expect(screen.getByTestId("provider-list").textContent).toContain(
        "claude-1",
      ),
    );

    emitTauriEvent("webdav-sync-status-updated", {
      source: "auto",
      status: "error",
      error: "network timeout",
    });

    await waitFor(() => {
      expect(toastErrorMock).toHaveBeenCalled();
    });
  });

  it("confirms provider action against the original app after switching apps", async () => {
    const clearLiveConfigSpy = vi
      .spyOn(providersApi, "clearLiveConfig")
      .mockImplementationOnce(async (providerId, appId) => {
        deleteProviderState(appId, providerId);
        return true;
      });

    const { default: App } = await import("@/App");
    renderApp(App);
    await openNavigation(true);
    fireEvent.click(await screen.findByText("switch-claude"));

    await waitFor(() =>
      expect(screen.getByTestId("provider-list").textContent).toContain(
        "claude-1",
      ),
    );

    fireEvent.click(screen.getByText("switch-codex"));
    await waitFor(() =>
      expect(screen.getByTestId("provider-list").textContent).toContain(
        "codex-1",
      ),
    );

    fireEvent.click(screen.getByText("clear-config"));
    expect(await screen.findByTestId("confirm-dialog")).toBeInTheDocument();

    fireEvent.click(screen.getByText("switch-claude"));
    await waitFor(() =>
      expect(screen.getByTestId("provider-list").textContent).toContain(
        "claude-1",
      ),
    );

    fireEvent.click(screen.getByText("confirm-action"));

    await waitFor(() => {
      expect(clearLiveConfigSpy).toHaveBeenCalledWith("codex-1", "codex");
    });

    expect(clearLiveConfigSpy).toHaveBeenCalledTimes(1);

    clearLiveConfigSpy.mockRestore();
  });

  it("shows an error and keeps the dialog open when provider action fails", async () => {
    const clearLiveConfigSpy = vi
      .spyOn(providersApi, "clearLiveConfig")
      .mockRejectedValueOnce(new Error("clear failed"));

    const { default: App } = await import("@/App");
    renderApp(App);

    await openNavigation(true);
    fireEvent.click(screen.getByText("switch-codex"));
    await waitFor(() =>
      expect(screen.getByTestId("provider-list").textContent).toContain(
        "codex-1",
      ),
    );

    fireEvent.click(screen.getByText("clear-config"));
    fireEvent.click(await screen.findByText("confirm-action"));

    await waitFor(() => {
      expect(toastErrorMock).toHaveBeenCalledWith(
        expect.stringContaining("clear failed"),
        { closeButton: true },
      );
    });
    expect(screen.getByTestId("confirm-dialog")).toBeInTheDocument();

    clearLiveConfigSpy.mockRestore();
  });

  it("duplicates openclaw providers with a generated key that avoids live-only ids", async () => {
    setProviders("openclaw", {
      deepseek: {
        id: "deepseek",
        name: "DeepSeek",
        settingsConfig: {
          baseUrl: "https://api.deepseek.com",
          apiKey: "test-key",
          api: "openai-completions",
          models: [],
        },
        category: "custom",
        sortIndex: 0,
        createdAt: Date.now(),
      },
    });
    setCurrentProviderId("openclaw", "deepseek");
    setLiveProviderIds("openclaw", ["deepseek-copy"]);

    const { default: App } = await import("@/App");
    renderApp(App);

    await openNavigation(true);
    fireEvent.click(screen.getByText("switch-openclaw"));

    await waitFor(() =>
      expect(screen.getByTestId("provider-list").textContent).toContain(
        "deepseek",
      ),
    );

    expect(screen.getByText("remove-config")).toBeInTheDocument();
    expect(screen.queryByText("clear-config")).not.toBeInTheDocument();

    fireEvent.click(screen.getByText("duplicate"));

    await waitFor(() => {
      const providerList = screen.getByTestId("provider-list").textContent;
      expect(providerList).toContain("deepseek-copy-2");
      expect(providerList).toContain("DeepSeek copy");
    });

    expect(toastErrorMock).not.toHaveBeenCalledWith(
      expect.stringContaining("Provider key is required for openclaw"),
    );
  });

  it("shows toast when duplicate cannot load live provider ids", async () => {
    setProviders("openclaw", {
      deepseek: {
        id: "deepseek",
        name: "DeepSeek",
        settingsConfig: {
          baseUrl: "https://api.deepseek.com",
          apiKey: "test-key",
          api: "openai-completions",
          models: [],
        },
        category: "custom",
        sortIndex: 0,
        createdAt: Date.now(),
      },
    });
    setCurrentProviderId("openclaw", "deepseek");

    const liveIdsSpy = vi
      .spyOn(providersApi, "getOpenClawLiveProviderIds")
      .mockRejectedValueOnce(new Error("broken config"));
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    const { default: App } = await import("@/App");
    renderApp(App);

    await openNavigation(true);
    fireEvent.click(screen.getByText("switch-openclaw"));

    await waitFor(() =>
      expect(screen.getByTestId("provider-list").textContent).toContain(
        "deepseek",
      ),
    );

    fireEvent.click(screen.getByText("duplicate"));

    await waitFor(() => {
      expect(toastErrorMock).toHaveBeenCalledWith(
        expect.stringContaining("读取配置中的供应商标识失败"),
      );
    });

    expect(screen.getByTestId("provider-list").textContent).not.toContain(
      "deepseek-copy",
    );

    liveIdsSpy.mockRestore();
    consoleErrorSpy.mockRestore();
  });
});
