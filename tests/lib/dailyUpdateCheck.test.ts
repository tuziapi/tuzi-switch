import { beforeEach, afterEach, it, expect, vi } from "vitest";
import {
  startDailyUpdateChecks,
  latestBeijingNoon,
} from "@/lib/dailyUpdateCheck";
let stop: () => void;
let lastSuccess: number;
let check: ReturnType<typeof vi.fn>;
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-01T03:00:00Z"));
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
  lastSuccess = 0;
  check = vi.fn().mockImplementation(async () => {
    lastSuccess = Date.now();
  });
});
afterEach(() => {
  stop?.();
  vi.restoreAllMocks();
  vi.useRealTimers();
});
it("calculates Beijing noon independently of the OS timezone and across year boundary", () => {
  expect(
    new Date(
      latestBeijingNoon(Date.parse("2026-12-01T03:59:59Z")),
    ).toISOString(),
  ).toBe("2026-11-30T04:00:00.000Z");
  expect(
    new Date(
      latestBeijingNoon(Date.parse("2026-12-01T04:00:00Z")),
    ).toISOString(),
  ).toBe("2026-12-01T04:00:00.000Z");
  expect(
    new Date(
      latestBeijingNoon(Date.parse("2027-01-01T01:00:00Z")),
    ).toISOString(),
  ).toBe("2026-12-31T04:00:00.000Z");
});
it("checks on launch and every Beijing noon with no six-hour polling", async () => {
  stop = startDailyUpdateChecks(check, () => lastSuccess);
  await vi.advanceTimersByTimeAsync(1000);
  expect(check).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(3_600_000 - 1000);
  expect(check).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(6 * 3_600_000);
  expect(check).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(18 * 3_600_000);
  expect(check).toHaveBeenCalledTimes(3);
});
it("catches up after sleeping across noon and avoids repeated focus checks", async () => {
  stop = startDailyUpdateChecks(check, () => lastSuccess);
  await vi.advanceTimersByTimeAsync(1000);
  vi.setSystemTime(new Date("2026-12-01T08:00:00Z"));
  document.dispatchEvent(new Event("visibilitychange"));
  await vi.advanceTimersByTimeAsync(0);
  expect(check).toHaveBeenCalledTimes(2);
  document.dispatchEvent(new Event("visibilitychange"));
  window.dispatchEvent(new Event("online"));
  await vi.advanceTimersByTimeAsync(0);
  expect(check).toHaveBeenCalledTimes(2);
});
it("does not mark offline as checked and retries on reconnect", async () => {
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  stop = startDailyUpdateChecks(check, () => lastSuccess);
  await vi.advanceTimersByTimeAsync(1000);
  expect(check).not.toHaveBeenCalled();
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
  window.dispatchEvent(new Event("online"));
  await vi.advanceTimersByTimeAsync(0);
  expect(check).toHaveBeenCalledTimes(1);
});
it("retries failures after fifteen minutes without spamming focus events", async () => {
  check.mockRejectedValueOnce(Error("offline"));
  stop = startDailyUpdateChecks(check, () => lastSuccess);
  await vi.advanceTimersByTimeAsync(1000);
  window.dispatchEvent(new Event("online"));
  await vi.advanceTimersByTimeAsync(0);
  expect(check).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(15 * 60_000);
  expect(check).toHaveBeenCalledTimes(2);
});
it("cleans timers and prevents a late rejection from resurrecting the schedule", async () => {
  let fail!: (e: Error) => void;
  check.mockImplementation(
    () =>
      new Promise((_, reject) => {
        fail = reject;
      }),
  );
  stop = startDailyUpdateChecks(check, () => lastSuccess);
  await vi.advanceTimersByTimeAsync(1000);
  stop();
  fail(Error("late"));
  await vi.advanceTimersByTimeAsync(0);
  expect(vi.getTimerCount()).toBe(0);
  window.dispatchEvent(new Event("online"));
  await vi.advanceTimersByTimeAsync(48 * 3_600_000);
  expect(check).toHaveBeenCalledTimes(1);
});
