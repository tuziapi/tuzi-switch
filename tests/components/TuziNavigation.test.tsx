import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useState } from "react";
import {
  TuziNavigation,
  WebsiteNavigationPanel,
} from "@/components/shell/TuziNavigation";

vi.mock("@/components/ProviderIcon", () => ({ ProviderIcon: () => null }));
const props = {
  activeApp: "codex" as const,
  currentView: "creative",
  visibleApps: {
    claude: true,
    "claude-desktop": true,
    codex: true,
    gemini: true,
    opencode: true,
    openclaw: true,
    hermes: true,
  },
  topOffset: 28,
  collapsed: false,
  onToggleCollapsed: vi.fn(),
  onSwitchApp: vi.fn(),
  onNavigate: vi.fn(),
  onOpenSettings: vi.fn(),
};

describe("workspace assistant dropdown", () => {
  it("uses a layout panel for websites, supports Escape and restores trigger focus", () => {
    const navigate = vi.fn();
    function WebsiteShell() {
      const [open, setOpen] = useState(false);
      const websiteProps = {
        ...props,
        currentView: "direct",
        onNavigate: navigate,
      };
      return (
        <>
          <TuziNavigation
            {...websiteProps}
            websiteNavigation={{ open, onOpenChange: setOpen }}
          />
          {open && (
            <WebsiteNavigationPanel
              {...websiteProps}
              onClose={() => setOpen(false)}
            />
          )}
        </>
      );
    }
    render(<WebsiteShell />);
    const trigger = screen.getByRole("button", { name: "兔子助手导航" });
    fireEvent.mouseEnter(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    const home = screen.getByRole("button", { name: "兔子助手，返回首页" });
    expect(home).toHaveFocus();
    fireEvent.keyDown(home, { key: "Escape" });
    expect(trigger).toHaveFocus();
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole("button", { name: "兔小店" }));
    expect(navigate).toHaveBeenCalledWith("shop");
    expect(trigger).toHaveAttribute("aria-expanded", "false");
  });
  it.each(["creative", "direct", "shop"])(
    "uses full-width dropdown for %s and routes websites locally",
    (currentView) => {
      const navigate = vi.fn();
      render(
        <TuziNavigation
          {...props}
          currentView={currentView}
          onNavigate={navigate}
        />,
      );
      expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "兔子助手导航" }));
      fireEvent.click(screen.getByRole("button", { name: "直连站" }));
      expect(navigate).toHaveBeenCalledWith("direct");
      fireEvent.click(screen.getByRole("button", { name: "兔子助手导航" }));
      fireEvent.click(screen.getByRole("button", { name: "兔小店" }));
      expect(navigate).toHaveBeenCalledWith("shop");
    },
  );

  it("keeps account visits from full workspaces in the top navigation", () => {
    render(<TuziNavigation {...props} currentView="account" accountFullWorkspace />);
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "兔子助手导航" }));
    expect(screen.getByRole("button", { name: "navigation.account" })).toHaveAttribute("aria-current", "page");
  });

  it("separates the account workspace from the assistant tool home", async () => {
    const navigate = vi.fn();
    const view = render(<TuziNavigation {...props} onNavigate={navigate} />);
    fireEvent.click(screen.getByRole("button", { name: "兔子助手导航" }));
    fireEvent.click(screen.getByRole("button", { name: "兔子助手，返回首页" }));
    expect(navigate).toHaveBeenCalledWith("providers");
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    view.rerender(
      <TuziNavigation
        {...props}
        currentView="providers"
        collapsed={false}
        onNavigate={navigate}
      />,
    );
    expect(
      screen.getByRole("complementary", { name: "应用导航" }),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: "Codex" })).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "兔子助手导航" }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "navigation.account" }));
    expect(navigate).toHaveBeenLastCalledWith("account");
    view.rerender(
      <TuziNavigation {...props} currentView="account" onNavigate={navigate} />,
    );
    expect(screen.getByRole("complementary", { name: "应用导航" })).toBeVisible();
    expect(screen.getByRole("button", { name: "navigation.account" })).toHaveAttribute("aria-current", "page");
    expect(screen.queryByRole("button", { name: "兔子助手导航" })).not.toBeInTheDocument();
  });

  it.each([false, true])(
    "preserves the original sidebar preference (%s)",
    (collapsed) => {
      const toggle = vi.fn();
      const view = render(
        <TuziNavigation
          {...props}
          collapsed={collapsed}
          onToggleCollapsed={toggle}
        />,
      );
      expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "兔子助手导航" }));
      expect(screen.getByRole("button", { name: "Codex" })).toBeVisible();
      fireEvent.click(screen.getByRole("button", { name: "向上收起导航" }));
      expect(toggle).not.toHaveBeenCalled();
      view.rerender(
        <TuziNavigation
          {...props}
          currentView="providers"
          collapsed={collapsed}
          onToggleCollapsed={toggle}
        />,
      );
      expect(
        screen.getByRole("button", {
          name: collapsed ? "展开侧栏" : "收起侧栏",
        }),
      ).toBeVisible();
    },
  );

  it("routes tool and settings actions through existing handlers and dismisses", async () => {
    const navigate = vi.fn();
    const switchApp = vi.fn();
    const settings = vi.fn();
    render(
      <TuziNavigation
        {...props}
        onNavigate={navigate}
        onSwitchApp={switchApp}
        onOpenSettings={settings}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "兔子助手导航" }));
    fireEvent.click(screen.getByRole("button", { name: "Codex" }));
    expect(switchApp).toHaveBeenCalledWith("codex");
    expect(navigate).toHaveBeenCalledWith("providers");
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    fireEvent.click(screen.getByRole("button", { name: "兔子助手导航" }));
    fireEvent.click(screen.getByRole("button", { name: "common.settings" }));
    expect(settings).toHaveBeenCalledOnce();
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
  });
});
