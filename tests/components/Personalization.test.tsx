import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Marketplace } from "@/components/marketplace/Marketplace";
import { UseTemplateDialog } from "@/components/marketplace/UseTemplateDialog";
import { PersonalizationEditor } from "@/components/marketplace/PersonalizationEditor";
import { personalizationCatalog } from "@/config/marketplace/personalization";
import { promptCatalog } from "@/config/marketplace/prompts";
import {
  installCatalogEntry,
  RULE_DRAFT_PREFIX,
  savePersonalizationDraft,
  TEMPLATE_PREFIX,
} from "@/lib/marketplace/install";
import { promptsApi } from "@/lib/api/prompts";

vi.mock("@/lib/api/prompts", () => ({
  promptsApi: {
    getPrompts: vi.fn(),
    upsertPrompt: vi.fn(),
    enablePrompt: vi.fn(),
  },
}));
vi.mock("@/lib/api/mcp", () => ({ mcpApi: { getAllServers: vi.fn() } }));
vi.mock("@/lib/api/skills", () => ({ skillsApi: { getInstalled: vi.fn() } }));
const preset = personalizationCatalog[0];
function mount(child = <Marketplace kind="prompt" currentApp="codex" />) {
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      {child}
    </QueryClientProvider>,
  );
}
beforeEach(() => {
  vi.mocked(promptsApi.getPrompts).mockResolvedValue({});
});

describe("personalization presets", () => {
  it("provides complete usable defaults, sources and self-check examples", () => {
    expect(personalizationCatalog).toHaveLength(12);
    expect(promptCatalog).toHaveLength(42);
    for (const entry of personalizationCatalog) {
      expect(entry.prompt?.purpose).toBe("personalization");
      expect(entry.prompt?.variables).toEqual([]);
      expect(entry.prompt?.content).not.toMatch(/\{\{/);
      expect(Array.from(entry.prompt!.content).length).toBeLessThanOrEqual(
        1500,
      );
      expect(entry.prompt!.content.length).toBeGreaterThan(100);
      expect(entry.prompt!.testCriteria).toBeTruthy();
      expect(entry.example).toBeTruthy();
      expect(entry.references!.length).toBeGreaterThan(0);
      for (const ref of entry.references!) {
        expect(new URL(ref.url).protocol).toBe("https:");
        expect(ref.title).toBeTruthy();
        expect(ref.note).toBeTruthy();
      }
    }
    expect(
      promptCatalog.every((entry) => entry.prompt?.purpose === "task"),
    ).toBe(true);
  });
  it("separates persistent preferences from task templates without writing", async () => {
    mount();
    fireEvent.click(screen.getByRole("button", { name: "个性化指令" }));
    expect(screen.getByRole("heading", { name: preset.name })).toBeVisible();
    expect(
      screen.queryByRole("heading", { name: "商品详情页文案" }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "任务模板" }));
    expect(
      screen.getByRole("heading", { name: "商品详情页文案" }),
    ).toBeVisible();
    expect(
      screen.queryByRole("heading", { name: preset.name }),
    ).not.toBeInTheDocument();
    expect(promptsApi.upsertPrompt).not.toHaveBeenCalled();
  });
  it("copies edited content, saves the exact draft disabled and never enables it", async () => {
    const user = userEvent.setup();
    const clipboard = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockResolvedValue();
    mount();
    await user.click(
      screen.getByRole("button", { name: `查看 ${preset.name} 详情` }),
    );
    const editor = screen.getByLabelText("个性化指令正文");
    expect(editor).toHaveValue(preset.prompt!.content);
    fireEvent.change(editor, {
      target: { value: "请用简体中文，先给结论，再给一个例子。" },
    });
    fireEvent.change(screen.getByLabelText("显示名称 / 别名"), {
      target: { value: "我的表达习惯" },
    });
    await user.click(screen.getByRole("button", { name: "复制个性化指令" }));
    expect(clipboard).toHaveBeenCalledWith(
      "请用简体中文，先给结论，再给一个例子。",
    );
    const save = screen.getByRole("button", { name: "保存为工具规则草稿" });
    await waitFor(() => expect(save).toBeEnabled());
    await user.click(save);
    await screen.findByRole("status");
    expect(promptsApi.upsertPrompt).toHaveBeenCalledWith(
      "codex",
      RULE_DRAFT_PREFIX + preset.id,
      expect.objectContaining({
        name: "我的表达习惯",
        content: "请用简体中文，先给结论，再给一个例子。",
        enabled: false,
      }),
    );
    expect(promptsApi.enablePrompt).not.toHaveBeenCalled();
  });
  it("saves edited text to the chosen Agent and scopes existing drafts per Agent", async () => {
    const id = RULE_DRAFT_PREFIX + preset.id;
    vi.mocked(promptsApi.getPrompts).mockImplementation(async (app) =>
      app === "codex"
        ? {
            [id]: { id, name: "旧草稿", content: "保留旧内容", enabled: false },
          }
        : {},
    );
    const user = userEvent.setup();
    mount();
    await user.click(
      screen.getByRole("button", { name: `查看 ${preset.name} 详情` }),
    );
    await screen.findByRole("button", { name: "规则草稿已保存" });
    fireEvent.change(screen.getByLabelText("个性化指令正文"), {
      target: { value: "请给出明确结论和理由。" },
    });
    await user.selectOptions(screen.getByLabelText("目标工具"), "claude");
    expect(screen.getByLabelText("个性化指令正文")).toHaveValue(
      "请给出明确结论和理由。",
    );
    expect(promptsApi.upsertPrompt).not.toHaveBeenCalled();
    const save = screen.getByRole("button", { name: "保存为工具规则草稿" });
    await waitFor(() => expect(save).toBeEnabled());
    await user.click(save);
    await screen.findByRole("status");
    expect(promptsApi.upsertPrompt).toHaveBeenCalledWith(
      "claude",
      id,
      expect.objectContaining({
        content: "请给出明确结论和理由。",
        enabled: false,
      }),
    );
    expect(promptsApi.enablePrompt).not.toHaveBeenCalled();
    await user.selectOptions(screen.getByLabelText("目标工具"), "codex");
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "规则草稿已保存" }),
      ).toBeDisabled(),
    );
  });
  it("saves edited personalization as a protected template, leaving task templates unchanged", async () => {
    await installCatalogEntry(preset, "codex", "偏好", {}, "我的自定义正文");
    expect(promptsApi.upsertPrompt).toHaveBeenLastCalledWith(
      "codex",
      TEMPLATE_PREFIX + preset.id,
      expect.objectContaining({ content: "我的自定义正文", enabled: false }),
    );
    await installCatalogEntry(
      promptCatalog[0],
      "codex",
      "任务",
      {},
      "must not replace task template",
    );
    expect(promptsApi.upsertPrompt).toHaveBeenLastCalledWith(
      "codex",
      TEMPLATE_PREFIX + promptCatalog[0].id,
      expect.objectContaining({
        content: promptCatalog[0].prompt!.content,
        enabled: false,
      }),
    );
  });
  it("rejects empty or unresolved instructions and refuses to overwrite an existing draft", async () => {
    await expect(
      savePersonalizationDraft(preset, "codex", "", "  "),
    ).rejects.toThrow("请填写");
    await expect(
      savePersonalizationDraft(preset, "codex", "", "我是{{职业}}"),
    ).rejects.toThrow("变量");
    await expect(
      savePersonalizationDraft(promptCatalog[0], "codex", "", "task"),
    ).rejects.toThrow("只能");
    vi.mocked(promptsApi.getPrompts).mockResolvedValue({
      [RULE_DRAFT_PREFIX + preset.id]: {
        id: RULE_DRAFT_PREFIX + preset.id,
        name: "existing alias",
        content: "existing edits",
        enabled: true,
      },
    });
    await expect(
      savePersonalizationDraft(preset, "codex", "new", "replacement"),
    ).rejects.toThrow("已存在");
    expect(promptsApi.upsertPrompt).not.toHaveBeenCalled();
  });
  it("opens saved personalization with its edited text, not the catalog default", async () => {
    const user = userEvent.setup();
    mount(
      <UseTemplateDialog
        appId="codex"
        prompt={{
          id: TEMPLATE_PREFIX + preset.id,
          name: "saved",
          content: "用户自己保存的偏好",
          enabled: false,
        }}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByLabelText("个性化指令正文")).toHaveValue(
      "用户自己保存的偏好",
    );
    await user.click(
      screen.getByRole("button", { name: "保存为工具规则草稿" }),
    );
    await screen.findByRole("status");
    expect(promptsApi.upsertPrompt).toHaveBeenCalledWith(
      "codex",
      RULE_DRAFT_PREFIX + preset.id,
      expect.objectContaining({
        content: "用户自己保存的偏好",
        enabled: false,
      }),
    );
  });
  it("allows a saved template to create a draft in another Agent", async () => {
    const user = userEvent.setup();
    mount(
      <UseTemplateDialog
        appId="codex"
        prompt={{
          id: TEMPLATE_PREFIX + preset.id,
          name: "收藏",
          content: "用户保存的偏好",
          enabled: false,
        }}
        onClose={vi.fn()}
      />,
    );
    await user.selectOptions(screen.getByLabelText("目标工具"), "hermes");
    await user.click(
      screen.getByRole("button", { name: "保存为工具规则草稿" }),
    );
    await screen.findByRole("status");
    expect(promptsApi.upsertPrompt).toHaveBeenCalledWith(
      "hermes",
      RULE_DRAFT_PREFIX + preset.id,
      expect.objectContaining({ content: "用户保存的偏好", enabled: false }),
    );
    await user.selectOptions(screen.getByLabelText("目标工具"), "codex");
    expect(
      screen.getByRole("button", { name: "保存为工具规则草稿" }),
    ).toBeEnabled();
  });
  it("allows recovery after a failed save without revealing raw native errors", async () => {
    vi.mocked(promptsApi.upsertPrompt).mockRejectedValueOnce(
      new Error("SYNTHETIC_SECRET"),
    );
    mount();
    fireEvent.click(
      screen.getByRole("button", { name: `查看 ${preset.name} 详情` }),
    );
    const save = screen.getByRole("button", { name: "保存为工具规则草稿" });
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.click(save);
    await screen.findByRole("alert");
    expect(screen.queryByText(/SYNTHETIC_SECRET/)).not.toBeInTheDocument();
    expect(screen.getByLabelText("个性化指令正文")).toHaveValue(
      preset.prompt!.content,
    );
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.click(save);
    await screen.findByRole("status");
  });
  it("keeps long edits intact and reports the portable length recommendation", () => {
    const long = "字".repeat(1501);
    mount(<PersonalizationEditor content={long} onChange={vi.fn()} />);
    expect(screen.getByLabelText("个性化指令正文")).toHaveValue(long);
    expect(screen.getByRole("status")).toHaveTextContent("不会被截断");
  });
});
