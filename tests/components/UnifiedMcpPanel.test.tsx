import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import UnifiedMcpPanel from "@/components/mcp/UnifiedMcpPanel";
const fixture = vi.hoisted(() => ({
  servers: {
    "old-b": {
      name: "私有服务 B",
      description: "用户原来的说明",
      server: { command: "my-command" },
      apps: { codex: true },
    },
    "old-a": {
      name: "私有服务 A",
      description: "用户服务",
      server: { command: "another-command" },
      apps: { codex: false },
    },
  },
  toggle: vi.fn(),
  remove: vi.fn(),
  import: vi.fn(),
}));
vi.mock("@/hooks/useMcp", () => ({
  useAllMcpServers: () => ({ data: fixture.servers }),
  useToggleMcpApp: () => ({ mutateAsync: fixture.toggle }),
  useDeleteMcpServer: () => ({ mutateAsync: fixture.remove }),
  useImportMcpFromApps: () => ({ mutateAsync: fixture.import }),
}));
vi.mock("@/components/mcp/OfficialTuziMcpCard", () => ({
  OfficialTuziMcpCard: () => <div>原有官方入口</div>,
}));
vi.mock("@/components/marketplace/Marketplace", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("@/components/marketplace/Marketplace")
  >()),
  Marketplace: () => <div data-testid="marketplace">独立目录</div>,
}));
describe("MCP marketplace compatibility", () => {
  it("defaults to original records and preserves their order, status and controls after tab changes", () => {
    const original = JSON.stringify(fixture.servers);
    render(<UnifiedMcpPanel onOpenChange={() => {}} />);
    const check = () => {
      expect(screen.getByRole("button", { name: "我的 MCP" })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      expect(
        screen.getAllByText(/私有服务/).map((node) => node.textContent),
      ).toEqual(["私有服务 B", "私有服务 A"]);
      expect(screen.getByText("用户原来的说明")).toBeVisible();
      expect(screen.getByText("原有官方入口")).toBeVisible();
      expect(screen.getAllByTitle("common.edit")).toHaveLength(2);
      expect(screen.getAllByTitle("common.delete")).toHaveLength(2);
      expect(
        screen
          .getAllByRole("button", { name: "Codex" })
          .map((node) => node.getAttribute("aria-pressed")),
      ).toEqual(["true", "false"]);
      expect(screen.queryByTestId("marketplace")).not.toBeInTheDocument();
    };
    check();
    fireEvent.click(screen.getByRole("button", { name: "MCP 广场" }));
    expect(screen.getByTestId("marketplace")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "我的 MCP" }));
    check();
    expect(JSON.stringify(fixture.servers)).toBe(original);
    for (const mutation of [fixture.toggle, fixture.remove, fixture.import])
      expect(mutation).not.toHaveBeenCalled();
  });
});
