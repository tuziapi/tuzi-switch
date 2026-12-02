import React, { StrictMode } from "react";
import { act, cleanup, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useImagePreviewUrls } from "../src/useImagePreviewUrls";
import { EcommerceElapsed } from "../src/EcommerceElapsed";
beforeEach(() => {
  Object.defineProperty(URL, "createObjectURL", { configurable: true, writable: true, value: vi.fn() });
  Object.defineProperty(URL, "revokeObjectURL", { configurable: true, writable: true, value: vi.fn() });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); });
it("retains existing URLs when a new result arrives, and releases replaced images", () => {
  let id = 0;
  const create = vi.spyOn(URL, "createObjectURL").mockImplementation(() => `blob:${++id}`);
  const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  const first = new Blob(["one"]), second = new Blob(["two"]), replacement = new Blob(["edit"]);
  const { result, rerender, unmount } = renderHook(({ blobs }) => useImagePreviewUrls(blobs), { initialProps: { blobs: [first] } });
  const firstUrl = result.current[0];
  rerender({ blobs: [first, second] });
  expect(result.current[0]).toBe(firstUrl);
  expect(create).toHaveBeenCalledTimes(2);
  expect(revoke).not.toHaveBeenCalled();
  rerender({ blobs: [first, second] });
  expect(create).toHaveBeenCalledTimes(2);
  rerender({ blobs: [replacement, second] });
  expect(revoke).toHaveBeenCalledWith(firstUrl);
  unmount();
  expect(revoke).toHaveBeenCalledTimes(3);
});
it("recreates valid previews after StrictMode effect replay", () => {
  let id = 0;
  const revoked = new Set<string>();
  vi.spyOn(URL, "createObjectURL").mockImplementation(() => `blob:${++id}`);
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(url => { revoked.add(url); });
  const image = new Blob(["image"]);
  const { result } = renderHook(() => useImagePreviewUrls([image]), { wrapper: StrictMode });
  expect(result.current[0]).toBeTruthy();
  expect(revoked.has(result.current[0])).toBe(false);
});
it("updates elapsed time without rendering the parent workbench again", async () => {
  vi.useFakeTimers();
  const parentRender = vi.fn();
  const startedAt = Date.now();
  function Parent() { parentRender(); return React.createElement(EcommerceElapsed, { startedAt }); }
  render(React.createElement(Parent));
  await act(async () => { await vi.advanceTimersByTimeAsync(60000); });
  expect(screen.getByText("60 秒")).toBeTruthy();
  expect(parentRender).toHaveBeenCalledTimes(1);
});
