import { afterEach, beforeEach, expect, it, vi } from "vitest";
import "fake-indexeddb/auto";
import { requestCreativeManual } from "../../../src/features/creative/manualTransport";
import { downloadVideoContentToLocalUrl } from "../upstream/packages/drawnix/src/services/video-binding-utils";

const mocks = vi.hoisted(() => ({ invoke: vi.fn(), cache: vi.fn() }));
vi.mock("../../../node_modules/@tauri-apps/api/core.js", () => ({
  invoke: mocks.invoke,
  Channel: class {
    onmessage?: (message: unknown) => void;
  },
}));
vi.mock(
  "../upstream/packages/drawnix/src/services/unified-cache-service",
  () => ({
    unifiedCacheService: { cacheMediaFromBlob: mocks.cache },
  }),
);
beforeEach(() => {
  vi.clearAllMocks();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it.each([
  "creative_stream_interrupted",
  "creative_connection_failed",
  "creative_request_timeout",
])("retries the same content GET after native %s", async (code) => {
  const { Blob } = await import("node:buffer");
  vi.stubGlobal("Blob", Blob);
  vi.useFakeTimers();
  const ranges: string[] = [];
  mocks.invoke.mockImplementation(async (command, args) => {
    expect(command).toBe("creative_manual_request");
    expect(args.request.method).toBe("GET");
    ranges.push(args.request.headers.range);
    args.onChunk.onmessage({
      type: "start",
      status: 206,
      content_type: "video/mp4",
      headers: { "content-range": "bytes 0-3/4" },
    });
    if (ranges.length === 1) {
      args.onChunk.onmessage({ type: "data", data: btoa("AB") });
      args.onChunk.onmessage({ type: "error", code });
    } else {
      args.onChunk.onmessage({ type: "data", data: btoa("ABCD") });
      args.onChunk.onmessage({ type: "end" });
    }
  });
  const result = downloadVideoContentToLocalUrl({
    videoId: "synthetic-task",
    modelId: "doubao-seedance-2-5-260628",
    provider: {
      baseUrl: "https://video.example.invalid/v1",
      apiKey: "synthetic",
      authType: "bearer",
    } as any,
    fetcher: requestCreativeManual as typeof fetch,
  }).then(
    (url) => ({ url }),
    (error) => ({ error: error.message, code: error.code }),
  );
  await vi.advanceTimersByTimeAsync(1500);
  expect(await result).toEqual({
    url: "/__aitu_cache__/video/synthetic-task.mp4",
  });
  expect(ranges).toEqual(["bytes=0-1048575", "bytes=0-1048575"]);
  expect(mocks.cache).toHaveBeenCalledOnce();
  expect(await mocks.cache.mock.calls[0][1].text()).toBe("ABCD");
});

it.each([
  ["creative_stream_interrupted", 3],
  ["creative_redirect_rejected", 1],
  ["model_not_qualified", 1],
  ["creative_outcome_unknown", 1],
])("bounds content GET retries for %s to %i", async (code, attempts) => {
  vi.useFakeTimers();
  mocks.invoke.mockImplementation(async (command, args) => {
    expect(command).toBe("creative_manual_request");
    expect(args.request.method).toBe("GET");
    args.onChunk.onmessage({ type: "error", code });
  });
  const result = downloadVideoContentToLocalUrl({
    videoId: "synthetic-task",
    modelId: "doubao-seedance-2-5-260628",
    provider: {
      baseUrl: "https://video.example.invalid/v1",
      apiKey: "synthetic",
      authType: "bearer",
    } as any,
    fetcher: requestCreativeManual as typeof fetch,
  }).catch((error) => error);
  await vi.advanceTimersByTimeAsync(10000);
  expect(await result).toBeInstanceOf(Error);
  expect(mocks.invoke).toHaveBeenCalledTimes(attempts);
  expect(mocks.cache).not.toHaveBeenCalled();
});
