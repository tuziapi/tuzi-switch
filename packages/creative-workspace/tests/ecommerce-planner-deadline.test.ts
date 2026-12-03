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

it("allows consecutive slow batches with a fresh deadline, but a stale task cannot extend it", () => {
 vi.useFakeTimers(); const current = sessions.begin("product-set")!;
 for (let i=0;i<6;i++) { sessions.renewDeadline("product-set",current); vi.advanceTimersByTime(ECOMMERCE_PLANNER_TIMEOUT_MS-1); expect(current.signal.aborted).toBe(false); }
 sessions.renewDeadline("product-set",new AbortController());
 vi.advanceTimersByTime(1); expect(current.signal.reason.name).toBe("TimeoutError");
 sessions.renewDeadline("product-set",current); expect(current.signal.aborted).toBe(true);
 sessions.finish("product-set",current); expect(vi.getTimerCount()).toBe(0);
});
