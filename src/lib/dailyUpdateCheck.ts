const dayMs = 24 * 60 * 60_000;
const retryMs = 15 * 60_000;

/** Beijing noon = 04:00 UTC, independent of the customer's OS timezone. */
export function latestBeijingNoon(now: number): number {
  const date = new Date(now);
  const noon = Date.UTC(
    date.getUTCFullYear(),
    date.getUTCMonth(),
    date.getUTCDate(),
    4,
  );
  return now >= noon ? noon : noon - dayMs;
}

/** The app checks on launch, daily at noon, and catches up after sleep/offline. */
export function startDailyUpdateChecks(
  check: () => Promise<unknown>,
  lastSuccess: () => number,
) {
  let stopped = false;
  let running = false;
  let attemptedAt = 0;
  let failed = false;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let daily: ReturnType<typeof setTimeout>;
  const retryLater = () => {
    clearTimeout(retry);
    if (!stopped) retry = setTimeout(() => void run(), retryMs);
  };
  const run = async () => {
    if (stopped || running) return;
    if (navigator.onLine === false) {
      failed = true;
      retryLater();
      return;
    }
    running = true;
    attemptedAt = Date.now();
    try {
      await check();
      failed = false;
      clearTimeout(retry);
    } catch {
      failed = true;
      retryLater();
    } finally {
      running = false;
    }
  };
  const scheduleNoon = () => {
    daily = setTimeout(
      () => {
        scheduleNoon();
        void run();
      },
      Math.max(1, latestBeijingNoon(Date.now()) + dayMs - Date.now()),
    );
  };
  const wake = () => {
    if (document.visibilityState !== "visible") return;
    const now = Date.now();
    const due = lastSuccess() < latestBeijingNoon(now);
    // A failed check can retry on reconnect; repeated focus events are throttled.
    if ((due || failed) && (!attemptedAt || now - attemptedAt >= retryMs))
      void run();
    clearTimeout(daily);
    scheduleNoon();
  };
  const startup = setTimeout(() => void run(), 1000);
  scheduleNoon();
  window.addEventListener("online", wake);
  document.addEventListener("visibilitychange", wake);
  return () => {
    stopped = true;
    clearTimeout(startup);
    clearTimeout(daily);
    clearTimeout(retry);
    window.removeEventListener("online", wake);
    document.removeEventListener("visibilitychange", wake);
  };
}
