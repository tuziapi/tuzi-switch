import { beforeEach, expect, it, vi } from "vitest";
const mocked = vi.hoisted(() => ({
  invoke: vi.fn().mockResolvedValue(undefined),
  listener: undefined as undefined | (() => void),
  activeId: "",
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke: mocked.invoke }));
vi.mock("localforage", () => ({
  default: { createInstance: () => ({}), INDEXEDDB: "synthetic" },
}));
vi.mock("../src/ecommerce-jobs", () => ({
  EcommerceJobStore: class {
    subscribe(fn: () => void) {
      mocked.listener = fn;
    }
    getSnapshot() {
      return { activeId: mocked.activeId };
    }
  },
}));
beforeEach(() => {
  vi.resetModules();
  mocked.invoke.mockClear();
  mocked.listener = undefined;
  mocked.activeId = "";
  delete (window as any).__TAURI_INTERNALS__;
});
it("registers native activity using the bridge presence even without globalThis.isTauri", async () => {
  (window as any).__TAURI_INTERNALS__ = {};
  await import("../src/id-photo/store");
  mocked.activeId = "synthetic-active";
  mocked.listener?.();
  expect(mocked.invoke).toHaveBeenLastCalledWith("creative_photo_activity", {
    active: true,
  });
  mocked.listener?.();
  expect(mocked.invoke).toHaveBeenCalledTimes(1);
  mocked.activeId = "";
  mocked.listener?.();
  expect(mocked.invoke).toHaveBeenLastCalledWith("creative_photo_activity", {
    active: false,
  });
  delete (window as any).__TAURI_INTERNALS__;
});
it("does not send native commands in a browser", async () => {
  await import("../src/id-photo/store");
  expect(mocked.listener).toBeUndefined();
  expect(mocked.invoke).not.toHaveBeenCalled();
});
