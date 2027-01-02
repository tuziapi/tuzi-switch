import React from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useEcommerceSidebar } from "../src/useEcommerceSidebar";

function Sidebar({
  reserved = 0,
  side = "left",
}: {
  reserved?: number;
  side?: "left" | "right";
}) {
  const sidebar = useEcommerceSidebar(side);
  return React.createElement(
    "section",
    {
      ref: sidebar.rootRef,
      "data-resizing": sidebar.resizing,
      style: { "--ec-sidebar-reserved-width": reserved } as React.CSSProperties,
    },
    React.createElement("div", sidebar.separatorProps),
    React.createElement("input", {
      "aria-label": "草稿",
      defaultValue: "保留内容",
    }),
  );
}
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it("supports continuous dragging, collapse, reopening, cancel and reset without losing draft", () => {
  vi.useFakeTimers();
  render(React.createElement(Sidebar));
  const handle = screen.getByRole("separator");
  let captured = false;
  Object.assign(handle, {
    setPointerCapture: () => {
      captured = true;
    },
    hasPointerCapture: () => captured,
    releasePointerCapture: () => {
      captured = false;
    },
  });
  const pointer = (type: string, x: number) => {
    const event = new MouseEvent(type, {
      bubbles: true,
      clientX: x,
      button: 0,
    });
    Object.defineProperty(event, "pointerId", { value: 1 });
    fireEvent(handle, event);
    if (type === "pointermove")
      act(() => {
        vi.advanceTimersByTime(20);
      });
  };
  pointer("pointerdown", 352);
  pointer("pointermove", 510);
  expect(handle.getAttribute("aria-valuenow")).toBe("510");
  pointer("pointermove", 100);
  expect(handle.getAttribute("aria-valuenow")).toBe("64");
  pointer("pointerup", 100);
  pointer("pointerdown", 64);
  pointer("pointermove", 420);
  expect(handle.getAttribute("aria-valuenow")).toBe("420");
  pointer("pointercancel", 420);
  expect(handle.getAttribute("aria-valuenow")).toBe("64");
  pointer("pointerdown", 64);
  pointer("pointermove", 460);
  pointer("pointerup", 460);
  expect(handle.getAttribute("aria-valuenow")).toBe("460");
  fireEvent.doubleClick(handle);
  expect(handle.getAttribute("aria-valuenow")).toBe("352");
  expect((screen.getByLabelText("草稿") as HTMLInputElement).value).toBe(
    "保留内容",
  );
  expect(captured).toBe(false);
});

it("limits width to the container and supports keyboard resizing and reset", () => {
  let available = 1000;
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    () => ({ width: available }) as DOMRect,
  );
  render(React.createElement(Sidebar));
  const handle = screen.getByRole("separator");
  fireEvent.keyDown(handle, { key: "End" });
  expect(handle.getAttribute("aria-valuenow")).toBe("640");
  available = 800;
  act(() => window.dispatchEvent(new Event("resize")));
  expect(handle.getAttribute("aria-valuenow")).toBe("440");
  fireEvent.keyDown(handle, { key: "Home" });
  expect(handle.getAttribute("aria-valuenow")).toBe("64");
  fireEvent.keyDown(handle, { key: "ArrowRight" });
  expect(handle.getAttribute("aria-valuenow")).toBe("352");
  fireEvent.keyDown(handle, { key: "ArrowRight", shiftKey: true });
  expect(handle.getAttribute("aria-valuenow")).toBe("416");
  fireEvent.keyDown(handle, { key: "Enter" });
  expect(handle.getAttribute("aria-valuenow")).toBe("352");
});

it("reserves export-panel space and remeasures when the photo layout changes", () => {
  let available = 1200;
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    () => ({ width: available }) as DOMRect,
  );
  const { rerender } = render(React.createElement(Sidebar, { reserved: 620 }));
  const handle = screen.getByRole("separator");
  fireEvent.keyDown(handle, { key: "End" });
  expect(handle.getAttribute("aria-valuenow")).toBe("580");
  available = 900;
  rerender(React.createElement(Sidebar, { reserved: 360 }));
  act(() => window.dispatchEvent(new Event("resize")));
  expect(handle.getAttribute("aria-valuenow")).toBe("540");
});

it("resizes the right inspector toward the artwork and preserves drafts on collapse and cancel", () => {
  vi.useFakeTimers();
  render(React.createElement(Sidebar, { side: "right" }));
  const handle = screen.getByRole("separator");
  const draft = screen.getByLabelText("草稿") as HTMLInputElement;
  fireEvent.change(draft, { target: { value: "未提交的商品信息" } });
  fireEvent.keyDown(handle, { key: "ArrowLeft", shiftKey: true });
  expect(handle.getAttribute("aria-valuenow")).toBe("416");
  fireEvent.keyDown(handle, { key: "ArrowRight" });
  expect(handle.getAttribute("aria-valuenow")).toBe("392");
  fireEvent.keyDown(handle, { key: "Home" });
  expect(handle.getAttribute("aria-valuenow")).toBe("64");
  expect(handle.getAttribute("aria-valuetext")).toContain("向左");
  fireEvent.keyDown(handle, { key: "ArrowLeft" });
  expect(handle.getAttribute("aria-valuenow")).toBe("352");
  Object.assign(handle, {
    setPointerCapture: vi.fn(),
    hasPointerCapture: () => true,
    releasePointerCapture: vi.fn(),
  });
  const pointer = (type: string, clientX: number) => {
    const event = new MouseEvent(type, { bubbles: true, clientX, button: 0 });
    Object.defineProperty(event, "pointerId", { value: 1 });
    fireEvent(handle, event);
    if (type === "pointermove")
      act(() => {
        vi.advanceTimersByTime(20);
      });
  };
  pointer("pointerdown", 600);
  pointer("pointermove", 500);
  expect(handle.getAttribute("aria-valuenow")).toBe("452");
  pointer("pointercancel", 500);
  expect(handle.getAttribute("aria-valuenow")).toBe("352");
  expect(draft.value).toBe("未提交的商品信息");
});
