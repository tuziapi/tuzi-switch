import {
  render,
  act,
  screen,
  fireEvent,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  Marketplace,
  MarketplaceTabs,
} from "@/components/marketplace/Marketplace";
import {
  marketplaceCatalog,
  videoUseCases,
  videoExecutionLabels,
} from "@/config/marketplace";
import {
  buildMcpServer,
  enableCatalogMcp,
  fillTemplate,
  findInstalledMcp,
  findInstalledSkill,
  installCatalogEntry,
  TEMPLATE_PREFIX,
} from "@/lib/marketplace/install";
import { marketplaceTargets } from "@/lib/marketplace/targets";
import { marketplaceRuntimeApi } from "@/lib/api/marketplaceRuntime";
vi.mock("@/lib/api/marketplaceRuntime", () => ({
  marketplaceRuntimeApi: { status: vi.fn(), install: vi.fn() },
}));
import { mcpApi } from "@/lib/api/mcp";
import { skillsApi } from "@/lib/api/skills";
import { promptsApi } from "@/lib/api/prompts";
vi.mock("@/lib/api/mcp", () => ({
  mcpApi: {
    getAllServers: vi.fn(),
    validateCommand: vi.fn(),
    nodeVersion: vi.fn(),
    upsertUnifiedServer: vi.fn(),
    toggleApp: vi.fn(),
  },
}));
vi.mock("@/lib/api/skills", () => ({
  skillsApi: {
    getInstalled: vi.fn(),
    installUnified: vi.fn(),
    toggleApp: vi.fn(),
  },
}));
vi.mock("@/lib/api/prompts", () => ({
  promptsApi: { getPrompts: vi.fn(), upsertPrompt: vi.fn() },
}));
import { settingsApi } from "@/lib/api/settings";
vi.mock("@/lib/api/settings", () => ({
  settingsApi: { openExternal: vi.fn().mockResolvedValue(undefined) },
}));
const entry = (id: string) => marketplaceCatalog.find((e) => e.id === id)!;
beforeEach(() => {
  vi.mocked(marketplaceRuntimeApi.status).mockResolvedValue({
    ready: false,
    supported: true,
    version: "v24.22.3",
    command: null,
    argsPrefix: [],
    envPath: null,
  });
  vi.mocked(mcpApi.getAllServers).mockResolvedValue({});
  vi.mocked(mcpApi.validateCommand).mockResolvedValue(true);
  vi.mocked(mcpApi.nodeVersion).mockReset().mockResolvedValue("v24.14.0");
  vi.mocked(skillsApi.getInstalled).mockResolvedValue([]);
  vi.mocked(promptsApi.getPrompts).mockResolvedValue({});
});
function mount(kind: "mcp" | "skill" | "prompt") {
  return render(
    <QueryClientProvider
      client={
        new QueryClient({
          defaultOptions: {
            queries: { retry: false },
            mutations: { retry: false },
          },
        })
      }
    >
      <Marketplace kind={kind} currentApp="codex" />
    </QueryClientProvider>,
  );
}
describe("curated marketplace", () => {
  it("moves tabs out of the header in narrow windows and restores them on resize", () => {
    const header = document.createElement("div");
    header.id = "marketplace-header-tabs";
    document.body.append(header);
    const original = window.matchMedia;
    let changed: (() => void) | undefined;
    const media = {
      matches: false,
      addEventListener: (_: string, listener: () => void) => {
        changed = listener;
      },
      removeEventListener: vi.fn(),
    };
    window.matchMedia = vi.fn().mockReturnValue(media);
    try {
      const view = render(
        <MarketplaceTabs kind="mcp" active={false} onChange={vi.fn()} />,
      );
      expect(header).toBeEmptyDOMElement();
      expect(view.container).toHaveTextContent("MCP 广场");
      media.matches = true;
      act(() => changed?.());
      expect(header).toHaveTextContent("MCP 广场");
      media.matches = false;
      act(() => changed?.());
      expect(header).toBeEmptyDOMElement();
      expect(view.container).toHaveTextContent("MCP 广场");
      view.unmount();
      expect(media.removeEventListener).toHaveBeenCalled();
    } finally {
      window.matchMedia = original;
      header.remove();
    }
  });

  it("offers the workspace adapters and blocks unsupported writes", async () => {
    expect(marketplaceTargets("skill")).toEqual([
      "claude",
      "codex",
      "gemini",
      "opencode",
      "hermes",
    ]);
    expect(marketplaceTargets("prompt")).toHaveLength(7);
    expect(marketplaceTargets("mcp")).toHaveLength(9);
    for (const app of marketplaceTargets("mcp")) {
      const config = buildMcpServer(
        entry("mcp-memory"),
        app,
        "alias",
        {},
        false,
      );
      expect(config.apps[app]).toBe(true);
      expect(Object.values(config.apps).filter(Boolean)).toHaveLength(1);
    }
    await expect(
      installCatalogEntry(entry("skill-anthropics-pptx"), "pi", "", {}),
    ).rejects.toThrow("暂不支持");
    expect(skillsApi.installUnified).not.toHaveBeenCalled();
  });
  it("selects another skill Agent and enables the existing version there", async () => {
    const user = userEvent.setup();
    mount("skill");
    await user.click(
      screen.getByRole("button", { name: "查看 PPT 生成与编辑 详情" }),
    );
    await user.selectOptions(screen.getByLabelText("目标工具"), "gemini");
    expect(skillsApi.installUnified).not.toHaveBeenCalled();
    const install = screen.getByRole("button", { name: "确认安装" });
    await waitFor(() => expect(install).toBeEnabled());
    await user.click(install);
    await screen.findByText(/技能文件已安装/);
    expect(skillsApi.installUnified).toHaveBeenCalledWith(
      expect.objectContaining({
        repoBranch: entry("skill-anthropics-pptx").skill!.revision,
      }),
      "gemini",
    );
  });
  it("enables an existing MCP for another Agent without rebuilding its config", async () => {
    const existing = buildMcpServer(
      entry("mcp-memory"),
      "codex",
      "用户别名",
      {},
      false,
    );
    existing.server.args = ["custom", "--user-option"];
    vi.mocked(mcpApi.getAllServers).mockResolvedValue({
      [existing.id]: existing,
    });
    const user = userEvent.setup();
    mount("mcp");
    await user.click(
      screen.getByRole("button", { name: "查看 知识记忆图谱 详情" }),
    );
    await user.selectOptions(screen.getByLabelText("目标工具"), "pi");
    expect(screen.getByLabelText("显示名称 / 别名")).toHaveValue("用户别名");
    const enable = screen.getByRole("button", { name: "在此工具启用" });
    await user.click(enable);
    await screen.findByText(/已为目标 Agent 启用现有 MCP/);
    expect(mcpApi.toggleApp).toHaveBeenCalledWith(existing.id, "pi", true);
    expect(mcpApi.upsertUnifiedServer).not.toHaveBeenCalled();
    expect(existing.server.args).toEqual(["custom", "--user-option"]);
    expect(existing.apps.codex).toBe(true);
  });
  it("rechecks existing MCP state before enabling and refuses missing records", async () => {
    await expect(
      enableCatalogMcp(entry("mcp-memory"), "claude"),
    ).rejects.toThrow("状态已变化");
    expect(mcpApi.toggleApp).not.toHaveBeenCalled();
  });
  it("has unique complete entries and immutable skill revisions", () => {
    expect(new Set(marketplaceCatalog.map((e) => e.id)).size).toBe(
      marketplaceCatalog.length,
    );
    for (const e of marketplaceCatalog) {
      expect(e.requirements.length).toBeGreaterThan(0);
      expect(e.example).toBeTruthy();
      expect([e.mcp, e.skill, e.prompt].filter(Boolean)).toHaveLength(1);
      if (e.skill) {
        expect(e.skill.revision).toMatch(/^[a-f0-9]{40}$/);
        expect(e.skill.sha256).toMatch(/^[a-f0-9]{64}$/);
        expect(e.source).toContain(e.skill.revision);
      }
      if (e.kind === "skill" && e.categories.includes("video")) {
        expect(e.video?.useCases.length).toBeGreaterThan(0);
        expect(videoExecutionLabels[e.video!.execution]).toBeTruthy();
        for (const useCase of e.video!.useCases)
          expect(videoUseCases[useCase]).toBeTruthy();
      }
      if (e.mcp) expect(e.mcp.version).toMatch(/^\d+\.\d+\.\d+/);
      if (e.prompt)
        expect(
          [...e.prompt.content.matchAll(/\{\{([^}]+)\}\}/g)].map((m) => m[1]),
        ).toEqual(e.prompt.variables);
    }
  });
  it("filters video use cases and resets the subfilter when leaving video", () => {
    mount("skill");
    fireEvent.click(screen.getByRole("button", { name: "视频制作" }));
    fireEvent.click(screen.getByRole("button", { name: "AI 镜头生成" }));
    expect(
      screen.getByRole("heading", { name: "fal AI 视频生成" }),
    ).toBeVisible();
    expect(
      screen.queryByRole("heading", { name: "手绘故事与知识讲解" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getAllByText("外部服务 · 需配置与额度").length,
    ).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "文章转视频" }));
    expect(
      screen.getByRole("heading", { name: "口播与文章讲解视频" }),
    ).toBeVisible();
    expect(
      screen.queryByRole("heading", { name: "fal AI 视频生成" }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "全部" }));
    expect(
      screen.queryByRole("region", { name: "视频用途" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "PPT 生成与编辑" }),
    ).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "视频制作" }));
    expect(screen.getByRole("button", { name: "全部视频" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });
  it("searches video purposes and surfaces setup requirements", async () => {
    mount("skill");
    fireEvent.change(screen.getByRole("textbox", { name: "搜索广场" }), {
      target: { value: "HyperFrames" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^查看 .+ 详情$/ }));
    expect(screen.getByText(/需要 Node.js 22/)).toBeVisible();
    expect(screen.getByText(/作者技能包含使用统计/)).toBeVisible();
    await waitFor(() =>
      expect(screen.queryByText("正在检查运行环境…")).not.toBeInTheDocument(),
    );
  });
  it("opens from card content and keyboard without installing; restores focus", async () => {
    const user = userEvent.setup();
    mount("skill");
    fireEvent.change(screen.getByLabelText("搜索广场"), {
      target: { value: "HyperFrames" },
    });
    const card = screen.getByRole("button", { name: /^查看 .+ 详情$/ });
    fireEvent.click(screen.getByRole("heading", { name: /HyperFrames/ }));
    expect(screen.getByRole("dialog")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "关闭详情" }));
    expect(card).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("dialog")).toBeVisible();
    await user.keyboard("{Escape}");
    await user.keyboard(" ");
    expect(screen.getByRole("dialog")).toBeVisible();
    expect(skillsApi.installUnified).not.toHaveBeenCalled();
  });
  it("copies a skill instruction and preserves the enabled skill alias", async () => {
    const user = userEvent.setup();
    const copy = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
    vi.mocked(skillsApi.getInstalled).mockResolvedValue([
      {
        id: "existing",
        name: "我的演示助手",
        directory: "pptx",
        repoOwner: "anthropics",
        repoName: "skills",
        installedAt: 1,
        updatedAt: 1,
        apps: {
          claude: false,
          codex: true,
          gemini: false,
          opencode: false,
          openclaw: false,
          hermes: false,
        },
      },
    ]);
    mount("skill");
    await screen.findByText("已在此工具启用");
    await user.click(
      screen.getByRole("button", { name: "查看 PPT 生成与编辑 详情" }),
    );
    expect(screen.getByLabelText("显示名称 / 别名")).toHaveValue(
      "我的演示助手",
    );
    expect(
      screen.getByRole("button", { name: "已在此工具启用" }),
    ).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "复制使用指令" }));
    expect(copy).toHaveBeenCalledWith(
      expect.stringContaining("请使用 pptx 技能"),
    );
    expect(copy).toHaveBeenCalledWith(
      expect.stringContaining(entry("skill-anthropics-pptx").example),
    );
    expect(skillsApi.installUnified).not.toHaveBeenCalled();
  });
  it("does not recursively interpret user supplied template variables", () => {
    expect(
      fillTemplate("{{输入资料}} {{补充要求}}", {
        输入资料: "{{补充要求}} $&",
        补充要求: "hello",
      }),
    ).toBe("{{补充要求}} $& hello");
  });
  it("preserves a missing placeholder", () =>
    expect(fillTemplate("{{x}}", {})).toBe("{{x}}"));
  it("builds pinned configuration with a display alias and only the selected target", () => {
    const s = buildMcpServer(
      entry("mcp-playwright"),
      "codex",
      "我的浏览器",
      {},
      false,
    );
    expect(s.name).toBe("我的浏览器");
    expect(s.server.args).toEqual(["-y", "@playwright/mcp@0.0.86"]);
    expect(s.apps.codex).toBe(true);
    expect(s.apps.claude).toBe(false);
  });
  it("requires credentials before writing any configuration", async () => {
    await expect(
      installCatalogEntry(entry("mcp-tavily"), "codex", "", {}),
    ).rejects.toThrow("TAVILY_API_KEY");
    expect(mcpApi.upsertUnifiedServer).not.toHaveBeenCalled();
  });
  it("refuses relative filesystem paths", () =>
    expect(() =>
      buildMcpServer(
        entry("mcp-filesystem"),
        "codex",
        "",
        { directory: "../private" },
        false,
      ),
    ).toThrow("绝对目录"));
  it("refuses Windows command metacharacters", () =>
    expect(() =>
      buildMcpServer(
        entry("mcp-filesystem"),
        "codex",
        "",
        { directory: "C:\\safe&calc" },
        true,
      ),
    ).toThrow("不支持"));
  it("uses Windows npx wrapper without flattening directory arguments", () => {
    const s = buildMcpServer(
      entry("mcp-filesystem"),
      "codex",
      "",
      { directory: "C:\\My Files" },
      true,
    );
    expect(s.server.command).toBe("cmd");
    expect(s.server.args?.slice(-1)).toEqual(["C:\\My Files"]);
  });
  it("recognizes legacy MCP presets and avoids overwriting them", async () => {
    const s = buildMcpServer(entry("mcp-memory"), "claude", "old", {}, false);
    s.id = "memory";
    vi.mocked(mcpApi.getAllServers).mockResolvedValue({ memory: s });
    expect(findInstalledMcp(entry("mcp-memory"), { memory: s })).toBe(s);
    await expect(
      installCatalogEntry(entry("mcp-memory"), "codex", "new", {}),
    ).rejects.toThrow("已存在");
    expect(mcpApi.upsertUnifiedServer).not.toHaveBeenCalled();
  });
  it("uses managed Node and npx without depending on system PATH", async () => {
    vi.mocked(mcpApi.validateCommand).mockResolvedValue(false);
    vi.mocked(marketplaceRuntimeApi.status).mockResolvedValue({
      ready: true,
      supported: true,
      version: "v24.22.3",
      command: "/User Data/runtime/bin/node",
      argsPrefix: ["/User Data/runtime/lib/node_modules/npm/bin/npx-cli.js"],
      envPath: "/User Data/runtime/bin:/usr/bin",
    });
    await installCatalogEntry(entry("mcp-memory"), "codex", "memory", {});
    expect(mcpApi.validateCommand).not.toHaveBeenCalled();
    expect(mcpApi.upsertUnifiedServer).toHaveBeenCalledWith(
      expect.objectContaining({
        server: expect.objectContaining({
          command: "/User Data/runtime/bin/node",
          args: [
            "/User Data/runtime/lib/node_modules/npm/bin/npx-cli.js",
            "-y",
            "@modelcontextprotocol/server-memory@2.2.2",
          ],
          env: { PATH: "/User Data/runtime/bin:/usr/bin" },
        }),
      }),
    );
  });
  it("does not write configuration when managed environment inspection fails", async () => {
    vi.mocked(marketplaceRuntimeApi.status).mockRejectedValue(
      new Error("synthetic inspection failure"),
    );
    await expect(
      installCatalogEntry(entry("mcp-memory"), "codex", "", {}),
    ).rejects.toThrow();
    expect(mcpApi.upsertUnifiedServer).not.toHaveBeenCalled();
  });
  it("does not save MCP when npx is unavailable", async () => {
    vi.mocked(mcpApi.validateCommand).mockResolvedValue(false);
    await expect(
      installCatalogEntry(entry("mcp-memory"), "codex", "", {}),
    ).rejects.toThrow("未找到");
    expect(mcpApi.upsertUnifiedServer).not.toHaveBeenCalled();
  });
  it("rejects outdated Node before writing configuration", async () => {
    vi.mocked(mcpApi.nodeVersion).mockResolvedValue("v18.20.0");
    await expect(
      installCatalogEntry(entry("mcp-memory"), "codex", "", {}),
    ).rejects.toThrow("请安装 Node.js >=24");
    expect(mcpApi.upsertUnifiedServer).not.toHaveBeenCalled();
  });
  it("rejects missing Node before writing configuration", async () => {
    vi.mocked(mcpApi.nodeVersion).mockRejectedValue(
      new Error("synthetic unavailable"),
    );
    await expect(
      installCatalogEntry(entry("mcp-memory"), "codex", "", {}),
    ).rejects.toThrow("请安装可用的 Node.js");
    expect(mcpApi.upsertUnifiedServer).not.toHaveBeenCalled();
  });
  it("stores templates disabled under reserved IDs", async () => {
    await installCatalogEntry(
      entry("prompt-product-listing"),
      "codex",
      "商品文案",
      {},
    );
    expect(promptsApi.upsertPrompt).toHaveBeenCalledWith(
      "codex",
      TEMPLATE_PREFIX + "prompt-product-listing",
      expect.objectContaining({ enabled: false, name: "商品文案" }),
    );
  });
  it("refuses to overwrite a user's existing template edits", async () => {
    vi.mocked(promptsApi.getPrompts).mockResolvedValue({
      [TEMPLATE_PREFIX + "prompt-product-listing"]: {
        id: "x",
        name: "custom",
        content: "mine",
        enabled: false,
      },
    });
    await expect(
      installCatalogEntry(entry("prompt-product-listing"), "codex", "", {}),
    ).rejects.toThrow("已添加");
    expect(promptsApi.upsertPrompt).not.toHaveBeenCalled();
  });
  it("features the provider image skill and limits installation to Codex", async () => {
    mount("skill");
    const cards = await screen.findAllByRole("button", {
      name: /^查看 .* 详情$/,
    });
    expect(cards[0]).toHaveAccessibleName("查看 Codex 供应商生图 详情");
    await userEvent.click(cards[0]);
    const target = screen.getByRole("combobox", { name: "目标工具" });
    expect(within(target).getAllByRole("option")).toHaveLength(1);
    expect(target).toHaveValue("codex");
    expect(screen.getAllByText(/需要 Python 3.11/).length).toBeGreaterThan(0);
  });
  it("rejects unsupported provider skill targets before writing config", async () => {
    const e = entry("skill-codex-provider-image");
    await expect(installCatalogEntry(e, "claude", "", {})).rejects.toThrow(
      "仅支持 Codex",
    );
    expect(skillsApi.installUnified).not.toHaveBeenCalled();
    await installCatalogEntry(e, "codex", "我的生图", {});
    expect(skillsApi.installUnified).toHaveBeenCalledWith(
      expect.objectContaining({
        directory: "skills/codex-provider-image",
        repoBranch: e.skill!.revision,
      }),
      "codex",
    );
  });
  it("installs a skill with an immutable revision and keeps its directory", async () => {
    const e = entry("skill-anthropics-pptx");
    await installCatalogEntry(e, "codex", "演示助手", {});
    expect(skillsApi.installUnified).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "演示助手",
        directory: "skills/pptx",
        repoBranch: e.skill!.revision,
      }),
      "codex",
    );
  });
  it("enables existing skills without redownloading or changing aliases", async () => {
    const s = {
      id: "legacy",
      name: "my alias",
      directory: "pptx",
      repoOwner: "Anthropics",
      repoName: "Skills",
      apps: {
        claude: true,
        codex: false,
        gemini: false,
        opencode: false,
        openclaw: false,
        hermes: false,
      },
      installedAt: 0,
      updatedAt: 0,
    };
    vi.mocked(skillsApi.getInstalled).mockResolvedValue([s]);
    expect(findInstalledSkill(entry("skill-anthropics-pptx"), [s])).toBe(s);
    await installCatalogEntry(
      entry("skill-anthropics-pptx"),
      "codex",
      "new",
      {},
    );
    expect(skillsApi.installUnified).toHaveBeenCalledWith(
      expect.objectContaining({ name: "my alias" }),
      "codex",
    );
    expect(skillsApi.toggleApp).not.toHaveBeenCalled();
  });
  it("filters by category and reports no results", async () => {
    mount("skill");
    fireEvent.click(screen.getByRole("button", { name: "PPT 演示" }));
    expect(
      screen.getByRole("heading", { name: "PPT 生成与编辑" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "商品与落地页文案" }),
    ).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("搜索广场"), {
      target: { value: "absent-fixture" },
    });
    expect(screen.getByText(/没有匹配内容/)).toBeInTheDocument();
  });
  it("keeps API-key install disabled until filled and clears secret after success", async () => {
    mount("mcp");
    fireEvent.change(screen.getByLabelText("搜索广场"), {
      target: { value: "Tavily" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^查看 .+ 详情$/ }));
    const dialog = screen.getByRole("dialog");
    const install = within(dialog).getByRole("button", { name: "确认安装" });
    expect(install).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText("TAVILY_API_KEY"), {
      target: { value: "SYNTHETIC_NOT_A_REAL_KEY" },
    });
    await waitFor(() => expect(install).toBeEnabled());
    fireEvent.click(install);
    await screen.findByRole("status");
    expect(within(dialog).getByLabelText("TAVILY_API_KEY")).toHaveValue("");
    expect(mcpApi.upsertUnifiedServer).toHaveBeenCalled();
  });
  it.each([
    [
      "Firecrawl",
      "FIRECRAWL_API_KEY",
      "https://www.firecrawl.dev/app/api-keys",
    ],
    ["Tavily", "TAVILY_API_KEY", "https://app.tavily.com/home"],
    ["Apify", "APIFY_TOKEN", "https://console.apify.com/settings/integrations"],
    ["Resend", "RESEND_API_KEY", "https://resend.com/api-keys"],
  ])(
    "explains missing %s credentials and opens only its official acquisition page",
    async (provider, key, url) => {
      mount("mcp");
      fireEvent.change(screen.getByLabelText("搜索广场"), {
        target: { value: provider },
      });
      fireEvent.click(screen.getByRole("button", { name: /^查看 .+ 详情$/ }));
      const dialog = screen.getByRole("dialog");
      const install = within(dialog).getByRole("button", { name: "确认安装" });
      await within(dialog).findByText(`请先填写 ${key}`);
      expect(install).toBeDisabled();
      expect(
        within(dialog).getByText(/地址由 MCP|MCP 内置服务地址/),
      ).toBeVisible();
      fireEvent.change(within(dialog).getByLabelText(key), {
        target: { value: "   " },
      });
      expect(install).toBeDisabled();
      fireEvent.change(within(dialog).getByLabelText(key), {
        target: { value: "SYNTHETIC_NOT_A_REAL_KEY" },
      });
      await waitFor(() => expect(install).toBeEnabled());
      fireEvent.click(
        within(dialog).getByRole("button", {
          name: new RegExp(`获取 ${provider}`),
        }),
      );
      expect(settingsApi.openExternal).toHaveBeenLastCalledWith(url);
      fireEvent.change(within(dialog).getByLabelText(key), {
        target: { value: "" },
      });
      expect(install).toBeDisabled();
      expect(mcpApi.upsertUnifiedServer).not.toHaveBeenCalled();
    },
  );
  it("keeps missing-key guidance after the runtime finishes installing", async () => {
    vi.mocked(marketplaceRuntimeApi.install).mockResolvedValueOnce({
      ready: true,
      supported: true,
      version: "v24.22.3",
      command: "/synthetic/node",
      argsPrefix: ["/synthetic/npx-cli.js"],
      envPath: "/synthetic",
    });
    mount("mcp");
    fireEvent.change(screen.getByLabelText("搜索广场"), {
      target: { value: "Firecrawl" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^查看 .+ 详情$/ }));
    const runtime = screen.getByRole("button", { name: "一键安装运行环境" });
    await waitFor(() => expect(runtime).toBeEnabled());
    fireEvent.click(runtime);
    await screen.findByText(
      "Node.js、npm 和 npx 已安装并验证；MCP 的必填配置需单独填写。",
    );
    expect(screen.getByText("请先填写 FIRECRAWL_API_KEY")).toBeVisible();
    expect(screen.getByRole("button", { name: "确认安装" })).toBeDisabled();
    expect(
      screen.queryByText(/请点击确认安装以配置 MCP/),
    ).not.toBeInTheDocument();
    expect(mcpApi.upsertUnifiedServer).not.toHaveBeenCalled();
  });
  it("explains the filesystem directory prerequisite", async () => {
    mount("mcp");
    fireEvent.change(screen.getByLabelText("搜索广场"), {
      target: { value: "filesystem" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^查看 .+ 详情$/ }));
    await screen.findByText("请先填写 允许访问的目录");
    expect(screen.getByRole("button", { name: "确认安装" })).toBeDisabled();
  });
  it("provides complete acquisition guidance for every catalog credential", () => {
    for (const item of marketplaceCatalog) {
      for (const key of item.mcp?.env || []) {
        const guide = item.mcp?.credentialGuides?.[key];
        expect(guide, `${item.id}: ${key}`).toBeDefined();
        expect(guide?.provider).toBeTruthy();
        expect(new URL(guide!.url).protocol).toBe("https:");
        expect(guide?.steps).toBeTruthy();
        expect(guide?.connection).toBeTruthy();
      }
    }
  });
  it("preserves filled template values when adding to My Templates", async () => {
    mount("prompt");
    fireEvent.change(screen.getByLabelText("搜索广场"), {
      target: { value: "AI 视频" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^查看 .+ 详情$/ }));
    fireEvent.change(screen.getByLabelText("输入资料"), {
      target: { value: "Synthetic product" },
    });
    const add = screen.getByRole("button", { name: "添加到我的模板" });
    await waitFor(() => expect(add).toBeEnabled());
    fireEvent.click(add);
    await screen.findByRole("status");
    expect(screen.getByLabelText("输入资料")).toHaveValue("Synthetic product");
    expect(promptsApi.upsertPrompt).toHaveBeenCalledWith(
      "codex",
      expect.any(String),
      expect.objectContaining({ enabled: false }),
    );
  });
  it("does not show raw native errors or credentials", async () => {
    vi.mocked(mcpApi.upsertUnifiedServer).mockRejectedValueOnce(
      new Error("SYNTHETIC_SECRET_FROM_NATIVE"),
    );
    mount("mcp");
    fireEvent.change(screen.getByLabelText("搜索广场"), {
      target: { value: "Playwright" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^查看 .+ 详情$/ }));
    const button = screen.getByRole("button", { name: "确认安装" });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    await screen.findByRole("alert");
    expect(
      screen.queryByText(/SYNTHETIC_SECRET_FROM_NATIVE/),
    ).not.toBeInTheDocument();
  });
});
