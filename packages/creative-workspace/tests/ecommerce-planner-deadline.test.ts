import { afterEach, expect, it, vi } from "vitest";
import { ecommercePlannerSessions as sessions, ECOMMERCE_PLANNER_TIMEOUT_MS } from "../src/ecommerce-planner-session";

afterEach(() => { sessions.reset(); vi.useRealTimers(); });
it("keeps planning past two minutes and aborts at ten minutes without replaying", () => {
  vi.useFakeTimers();
  const request = sessions.begin("product-set")!;
  vi.advanceTimersByTime(121000);
  expect(request.signal.aborted).toBe(false);
  expect(sessions.begin("product-set")).toBeUndefined();
  vi.advanceTimersByTime(ECOMMERCE_PLANNER_TIMEOUT_MS - 121000);
  expect(request.signal.aborted).toBe(true);
  expect(request.signal.reason.name).toBe("TimeoutError");
  expect(sessions.owns("product-set", request)).toBe(true);
  sessions.finish("product-set", request);
  expect(sessions.get("product-set").busy).toBe(false);
});
it("clears a finished request deadline so it cannot stop a later request", () => {
  vi.useFakeTimers();
  const first = sessions.begin("product-set")!;
  vi.advanceTimersByTime(180000);
  sessions.finish("product-set", first);
  const second = sessions.begin("product-set")!;
  vi.advanceTimersByTime(420000);
  expect(first.signal.aborted).toBe(false);
  expect(second.signal.aborted).toBe(false);
  sessions.stop("product-set");
  expect(second.signal.reason.name).toBe("AbortError");
});
it("does not broadcast unchanged fields or disturb another tool", () => {
  const listener = vi.fn();
  const unsubscribe = sessions.subscribe(listener);
  const original = sessions.get("product-set");
  sessions.patch("product-set", { progress: original.progress });
  expect(listener).not.toHaveBeenCalled();
  expect(sessions.get("product-set")).toBe(original);
  sessions.patch("detail-page", { progress: "reading" });
  expect(sessions.get("product-set")).toBe(original);
  unsubscribe();
});
