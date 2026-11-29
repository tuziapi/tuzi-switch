import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import PromptPanel from "@/components/prompts/PromptPanel";

const fixture = vi.hoisted(() => ({
  prompts: {
    "user-rule-b": {
      id: "user-rule-b",
      name: "原有规则 B",
      description: "用户原来的说明",
      content: "保留用户手写规则及格式\n第二行",
      enabled: true,
    },
    "user-rule-a": {
      id: "user-rule-a",
      name: "原有规则 A",
      content: "未启用的原有内容",
      enabled: false,
    },
  },
  reload: vi.fn(),
  save: vi.fn(),
  remove: vi.fn(),
  toggle: vi.fn(),
  upsert: vi.fn(),
  enable: vi.fn(),
}));
vi.mock("@/hooks/usePromptActions", () => ({
  usePromptActions: () => ({
    prompts: fixture.prompts,
    loading: false,
    reload: fixture.reload,
    savePrompt: fixture.save,
    deletePrompt: fixture.remove,
    toggleEnabled: fixture.toggle,
  }),
}));
vi.mock("@/lib/api/prompts", () => ({
  promptsApi: {
    getPrompts: vi.fn(async () => fixture.prompts),
    upsertPrompt: fixture.upsert,
    enablePrompt: fixture.enable,
  },
}));

describe("existing prompts and marketplace isolation", () => {
  it("preserves user rules, order, status and controls after browsing details and changing Agent", async () => {
    const before = JSON.stringify(fixture.prompts);
    render(
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <PromptPanel open appId="codex" onOpenChange={() => {}} />
      </QueryClientProvider>,
    );
    const checkOriginal = () => {
      expect(
        screen.getByRole("button", { name: "我的提示词" }),
      ).toHaveAttribute("aria-pressed", "true");
      expect(
        screen
          .getAllByRole("heading", { level: 3 })
          .map((node) => node.textContent),
      ).toEqual(["原有规则 B", "原有规则 A"]);
      expect(screen.getByText("用户原来的说明")).toBeVisible();
      expect(
        screen
          .getAllByRole("switch")
          .map((node) => node.getAttribute("aria-checked")),
      ).toEqual(["true", "false"]);
      expect(screen.getAllByTitle("common.edit")).toHaveLength(2);
      expect(screen.getAllByTitle("common.delete")).toHaveLength(2);
      expect(screen.queryByTestId("marketplace")).not.toBeInTheDocument();
    };
    checkOriginal();
    fireEvent.click(screen.getByRole("button", { name: "提示词广场" }));
    fireEvent.click(
      screen.getByRole("button", { name: "查看 日常助手 · 简洁但完整 详情" }),
    );
    fireEvent.change(screen.getByLabelText("目标工具"), {
      target: { value: "claude" },
    });
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "保存为工具规则草稿" }),
      ).toBeEnabled(),
    );
    fireEvent.change(screen.getByLabelText("个性化指令正文"), {
      target: { value: "只在弹窗里编辑，尚未保存" },
    });
    fireEvent.click(screen.getByRole("button", { name: "关闭详情" }));
    fireEvent.click(screen.getByRole("button", { name: "我的提示词" }));
    checkOriginal();
    expect(JSON.stringify(fixture.prompts)).toBe(before);
    for (const mutation of [
      fixture.save,
      fixture.remove,
      fixture.toggle,
      fixture.upsert,
      fixture.enable,
    ])
      expect(mutation).not.toHaveBeenCalled();
  });
});
