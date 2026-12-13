import { ecommercePlannerSessions } from "../src/ecommerce-planner-session";
import { describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  setItem: vi.fn(),
  video: vi.fn(() => ({})),
  active: vi.fn(),
  flush: vi.fn(),
  textFlush: vi.fn(),
  running: new Set<string>(),
}));
vi.mock("localforage", () => ({
  default: { createInstance: () => ({ setItem: mocks.setItem }) },
}));
vi.mock("../src/ecommerce-video-jobs", () => ({
  ecommerceVideos: {
    getSnapshot: mocks.video,
    flushWrites: async () => {},
    hasPendingWrites: () => false,
  },
}));
vi.mock("../upstream/packages/drawnix/src/utils/active-tasks", () => ({
  hasActiveLLMTasks: mocks.active,
}));
vi.mock("../upstream/packages/drawnix/src/services/workspace-service", () => ({
  workspaceService: { flushForAppUpdate: mocks.flush },
}));
vi.mock("../upstream/packages/drawnix/src/services/text-chat/runtime", () => ({
  textChatRuntime: {
    getSnapshot: () => ({ running: mocks.running }),
    flush: mocks.textFlush,
  },
}));
import {
  prepareCreativeUpdate,
  registerEditorUpdateGuard,
  setCreativeRuntimeReady,
} from "../src/updateGuard";
describe("creative update safety", () => {
  it("checks video generation before and after flushing changes", async () => {
    setCreativeRuntimeReady(true);
    mocks.active.mockResolvedValue(false);
    mocks.video.mockReturnValueOnce({ activeId: "synthetic" });
    await expect(prepareCreativeUpdate()).rejects.toThrow("电商视频");
    mocks.video
      .mockReturnValueOnce({})
      .mockReturnValueOnce({ activeId: "synthetic" });
    await expect(prepareCreativeUpdate()).rejects.toThrow("电商视频");
  });
  it("blocks text generation and unsaved conversation failures", async () => {
    setCreativeRuntimeReady(true);
    mocks.running.add("synthetic");
    await expect(prepareCreativeUpdate()).rejects.toThrow("生成任务");
    mocks.running.clear();
    mocks.active.mockResolvedValue(false);
    mocks.textFlush.mockRejectedValueOnce(Error("text unsaved"));
    await expect(prepareCreativeUpdate()).rejects.toThrow("text unsaved");
  });
  it("refuses while task restoration is incomplete", async () => {
    setCreativeRuntimeReady(false);
    await expect(prepareCreativeUpdate()).rejects.toThrow("恢复");
  });
  it("refuses active tasks and rechecks after saving", async () => {
    setCreativeRuntimeReady(true);
    mocks.active.mockResolvedValueOnce(true);
    await expect(prepareCreativeUpdate()).rejects.toThrow("生成任务");
    mocks.active.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    await expect(prepareCreativeUpdate()).rejects.toThrow("生成任务");
  });
  it("awaits editor saving and fails closed on errors", async () => {
    setCreativeRuntimeReady(true);
    mocks.active.mockResolvedValue(false);
    const remove = registerEditorUpdateGuard(async () => {
      throw Error("unsaved");
    });
    await expect(prepareCreativeUpdate()).rejects.toThrow("unsaved");
    remove();
    await expect(prepareCreativeUpdate()).resolves.toBeUndefined();
  });
});

it("blocks planner work started while the canvas is flushing", async () => {
  setCreativeRuntimeReady(true);
  mocks.active.mockResolvedValue(false);
  mocks.flush.mockImplementationOnce(() => {
    ecommercePlannerSessions.begin("synthetic");
  });
  try {
    await expect(prepareCreativeUpdate()).rejects.toThrow("电商策划");
  } finally {
    ecommercePlannerSessions.reset();
  }
});

it("blocks an edit queued during the final task check", async () => {
  setCreativeRuntimeReady(true);
  const { savePhotoEdit } = await import("../src/id-photo/store");
  const { DEFAULT_CROP, DEFAULT_RECIPE } = await import(
    "../src/id-photo/catalog"
  );
  let finish!: () => void;
  const release = new Promise<void>((resolve) => {
    finish = resolve;
  });
  mocks.setItem.mockReturnValueOnce(release);
  let write: Promise<unknown> | undefined;
  mocks.active.mockResolvedValueOnce(false).mockImplementationOnce(() => {
    write = savePhotoEdit("synthetic", DEFAULT_CROP, DEFAULT_RECIPE);
    return false;
  });
  try {
    await expect(prepareCreativeUpdate()).rejects.toThrow("保存");
  } finally {
    finish();
    await write;
  }
});
