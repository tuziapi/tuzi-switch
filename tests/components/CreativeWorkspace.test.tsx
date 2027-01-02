import { fireEvent, render as renderUI, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactElement } from "react";
import { ThemeProvider } from "@/components/theme-provider";
import { CreativeWorkspace } from "@/features/creative/CreativeWorkspace";

vi.mock("@tuzi/creative-workspace", () => ({
  CreativeWorkspace: ({ page }: { page: string }) => <div>Editor: {page}</div>,
}));
vi.mock("@tuzi/creative-workspace/style.css", () => ({}));

const render = (ui: ReactElement) => renderUI(ui, { wrapper: ThemeProvider });

describe("creative host navigation", () => {
  beforeEach(() => {
    sessionStorage.removeItem("tuzi-creative-page");
    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => ({
        matches: false,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    );
  });
  it("opens the ID photo tab after ecommerce and restores it", async () => {
    sessionStorage.setItem("tuzi-creative-page", "id-photo");
    render(<CreativeWorkspace />);
    expect(await screen.findByText("Editor: id-photo")).toBeInTheDocument();
    const tabs = screen.getByRole("navigation", { name: "创作导航" });
    expect(
      Array.from(tabs.querySelectorAll("button")).map((button) =>
        button.getAttribute("aria-label"),
      ),
    ).toEqual(["我的项目", "电商创作", "自由画布", "证件照"]);
    fireEvent.click(screen.getByRole("button", { name: "自由画布" }));
    fireEvent.click(screen.getByRole("button", { name: "证件照" }));
    expect(sessionStorage.getItem("tuzi-creative-page")).toBe("id-photo");
  });
  it("mounts the update notice only on the visible canvas", async () => {
    sessionStorage.setItem("tuzi-creative-page", "canvas");
    const notice = <span>更新入口测试</span>;
    const view = render(<CreativeWorkspace updateNotice={notice} />);
    await screen.findByText("Editor: canvas");
    expect(screen.getByText("更新入口测试")).toBeInTheDocument();
    view.rerender(<CreativeWorkspace active={false} updateNotice={notice} />);
    expect(screen.queryByText("更新入口测试")).toBeNull();
    view.rerender(<CreativeWorkspace active updateNotice={notice} />);
    fireEvent.click(screen.getByRole("button", { name: "我的项目" }));
    expect(screen.queryByText("更新入口测试")).toBeNull();
  });
  it("falls back from the removed workflow tab without touching other storage", async () => {
    sessionStorage.setItem("tuzi-creative-page", "workflow");
    localStorage.setItem("legacy-workflow-test", "synthetic-preserved");
    render(<CreativeWorkspace />);
    expect(await screen.findByText("Editor: projects")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "工作流" }),
    ).not.toBeInTheDocument();
    expect(sessionStorage.getItem("tuzi-creative-page")).toBe("projects");
    expect(localStorage.getItem("legacy-workflow-test")).toBe(
      "synthetic-preserved",
    );
  });
  it("keeps the creative page and mounted runtime across mode changes", async () => {
    sessionStorage.setItem("tuzi-creative-page", "ecommerce");
    const view = render(<CreativeWorkspace active />);
    const editor = await screen.findByText("Editor: ecommerce");
    view.rerender(<CreativeWorkspace active={false} />);
    expect(editor).toBeInTheDocument();
    expect(editor).not.toBeVisible();
    view.rerender(<CreativeWorkspace active />);
    expect(await screen.findByText("Editor: ecommerce")).toBe(editor);
    expect(editor).toBeVisible();
    expect(sessionStorage.getItem("tuzi-creative-page")).toBe("ecommerce");
  });
  it("switches creative pages without navigating to a tool", async () => {
    render(<CreativeWorkspace />);
    await screen.findByText("Editor: projects");
    fireEvent.click(screen.getByRole("button", { name: "自由画布" }));
    expect(await screen.findByText("Editor: canvas")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "我的项目" }));
    expect(await screen.findByText("Editor: projects")).toBeInTheDocument();
  });
});
