import { afterEach, beforeEach, expect, it, vi } from "vitest";

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  vi.setSystemTime(1_000_000);
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("coalesces errors across remounts, expires backoff and caches empty success", async () => {
  const { modelHealthFetcher: health } = await import(
    "../upstream/packages/drawnix/src/services/model-health-service"
  );
  const request = vi
    .fn()
    .mockRejectedValueOnce(Error("offline"))
    .mockResolvedValueOnce({ ok: false, status: 503 })
    .mockResolvedValue({ ok: true, json: async () => [] });
  vi.stubGlobal("fetch", request);
  for (let i = 0; i < 6; i++) await health.fetch();
  expect(request).toHaveBeenCalledTimes(1);
  expect(health.isCacheValid()).toBe(false);
  vi.advanceTimersByTime(15000);
  await health.fetch();
  await health.fetch();
  expect(request).toHaveBeenCalledTimes(2);
  await health.fetch(5, true);
  await health.fetch();
  expect(request).toHaveBeenCalledTimes(3);
  expect(health.isCacheValid()).toBe(true);
  vi.advanceTimersByTime(60000);
  await Promise.all([health.fetch(), health.fetch(), health.fetch()]);
  expect(request).toHaveBeenCalledTimes(4);
});

it("aborts a stalled status request and allows a manual retry", async () => {
  const { modelHealthFetcher: health } = await import(
    "../upstream/packages/drawnix/src/services/model-health-service"
  );
  const request = vi
    .fn()
    .mockImplementationOnce(
      (_, { signal }) =>
        new Promise((_, reject) =>
          signal.addEventListener("abort", () => reject(Error("timeout"))),
        ),
    )
    .mockResolvedValue({ ok: true, json: async () => [] });
  vi.stubGlobal("fetch", request);
  const result = health.fetch();
  await vi.advanceTimersByTimeAsync(10000);
  await expect(result).resolves.toEqual([]);
  await health.fetch(5, true);
  expect(request).toHaveBeenCalledTimes(2);
  expect(vi.getTimerCount()).toBe(0);
});
