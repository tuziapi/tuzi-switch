import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createReleaseDiscovery } from "@/lib/releaseDiscovery";
const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
const repo = "tuziapi/tuzi-switch";
const prefix = `https://github.com/${repo}/releases/download/v1.6.8/`;
function fixture() {
  const targets: Record<string, string> = {
    "darwin-aarch64": "macos-arm64.app.tar.gz",
    "darwin-x86_64": "macos-x64.app.tar.gz",
    "windows-x86_64-nsis": "windows-x64.exe",
    "windows-x86_64-msi": "windows-x64.msi",
    "linux-x86_64-appimage": "linux-x64.AppImage",
    "linux-x86_64-deb": "linux-x64.deb",
    "linux-x86_64-rpm": "linux-x64.rpm",
    "windows-x86_64": "windows-x64.exe",
    "linux-x86_64": "linux-x64.AppImage",
  };
  const names = [...new Set(Object.values(targets))].map(
    (n) => `tuzi-assistant-${n}`,
  );
  return {
    release: {
      tag_name: "v1.6.8",
      html_url: `https://github.com/${repo}/releases/tag/v1.6.8`,
      published_at: "2026-12-01T08:32:18Z",
      draft: false,
      prerelease: false,
      assets: [
        ...names,
        ...names.map((n) => `${n}.sig`),
        "latest.json",
        "tuzi-assistant-macos-arm64.dmg",
        "tuzi-assistant-macos-x64.dmg",
      ].map((name) => ({
        name,
        browser_download_url: prefix + name,
        size: 123,
        digest: `sha256:${"a".repeat(64)}`,
        state: "uploaded",
      })),
    },
    manifest: {
      version: "1.6.8",
      platforms: Object.fromEntries(
        Object.entries(targets).map(([t, n]) => [
          t,
          { url: prefix + `tuzi-assistant-${n}`, signature: "SYNTHETIC" },
        ]),
      ),
    },
  };
}
const response = (
  data: unknown,
  status = 200,
  headers: Record<string, string> = {},
) => ({
  ok: status === 200,
  status,
  headers: new Headers(headers),
  json: async () => data,
});
let data: ReturnType<typeof fixture>;
let fetcher: ReturnType<typeof vi.fn>;
let discover: ReturnType<typeof createReleaseDiscovery>;
const snapshot = "https://aiw520.github.io/tuzi-switch/update-release.json";
const api = `https://api.github.com/repos/${repo}/releases/latest`;
beforeEach(() => {
  vi.useFakeTimers();
  data = fixture();
  invoke.mockReset().mockResolvedValue(data.manifest);
  discover = createReleaseDiscovery();
  fetcher = vi.fn().mockResolvedValue(response(data.release));
  vi.stubGlobal("fetch", fetcher);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
it("uses the unified feed and native manifest without any GitHub API request", async () => {
  expect((await discover(repo, 3000)).tag_name).toBe("v1.6.8");
  expect(fetcher.mock.calls.map((c) => c[0])).toEqual([snapshot]);
  expect(invoke).toHaveBeenCalledWith("fetch_official_update_manifest", {
    timeoutMs: 1000,
  });
});
it("coalesces concurrent checks, isolates cached metadata and expires after one minute", async () => {
  const [a, b] = await Promise.all([
    discover(repo, 3000),
    discover(repo, 3000),
  ]);
  a.assets.length = 0;
  expect(b.assets.length).toBeGreaterThan(0);
  expect((await discover(repo, 3000)).assets.length).toBeGreaterThan(0);
  expect(fetcher).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(60_001);
  await discover(repo, 3000);
  expect(fetcher).toHaveBeenCalledTimes(2);
});
it.each([403, 404, 429, 500])(
  "recovers via API when the unified feed returns %s",
  async (status) => {
    fetcher
      .mockResolvedValueOnce(response(null, status))
      .mockResolvedValueOnce(response(data.release));
    expect((await discover(repo, 3000)).tag_name).toBe("v1.6.8");
    expect(fetcher.mock.calls.map((c) => c[0])).toEqual([snapshot, api]);
  },
);
it("honors API cooldown but retries the unified feed and recovers without waiting for GitHub reset", async () => {
  fetcher.mockImplementation(async (url) =>
    url === snapshot
      ? response(null, 503)
      : response(null, 403, { "retry-after": "120" }),
  );
  await expect(discover(repo, 3000)).rejects.toThrow("并非更新次数用完");
  await expect(discover(repo, 3000)).rejects.toThrow("并非更新次数用完");
  expect(fetcher.mock.calls.filter((c) => c[0] === api)).toHaveLength(1);
  fetcher.mockResolvedValue(response(data.release));
  expect((await discover(repo, 3000)).tag_name).toBe("v1.6.8");
  expect(fetcher.mock.calls.filter((c) => c[0] === api)).toHaveLength(1);
});
it.each(["stale", "unsigned", "foreign", "digest", "missing-signature"])(
  "never accepts unsafe feed as successful when API is also unavailable: %s",
  async (variant) => {
    if (variant === "stale") data.manifest.version = "1.6.9";
    if (variant === "unsigned")
      data.release.assets = data.release.assets.filter(
        (a) => a.name !== "latest.json" && !a.name.endsWith(".sig"),
      );
    if (variant === "foreign")
      data.release.html_url = data.release.html_url.replace(
        "tuziapi",
        "AiW520",
      );
    if (variant === "digest") data.release.assets[0].digest = "";
    if (variant === "missing-signature")
      data.manifest.platforms["darwin-aarch64"].signature = "";
    fetcher.mockImplementation(async (url) =>
      url === snapshot ? response(data.release) : response(null, 503),
    );
    await expect(discover(repo, 3000)).rejects.toThrow();
  },
);
it("recovers from a lagging Pages deployment using the newer API release", async () => {
  data.manifest.version = "1.6.9";
  const newer = JSON.parse(
    JSON.stringify(data.release).split("1.6.8").join("1.6.9"),
  );
  fetcher
    .mockResolvedValueOnce(response(data.release))
    .mockResolvedValueOnce(response(newer));
  expect((await discover(repo, 3000)).tag_name).toBe("v1.6.9");
});
it("rejects invalid API data too", async () => {
  data.release.assets = [];
  await expect(discover(repo, 3000)).rejects.toThrow();
  expect(fetcher).toHaveBeenCalledTimes(2);
});
it("bounds a stalled feed body and recovers using API within the total budget", async () => {
  fetcher
    .mockResolvedValueOnce({ ok: true, json: () => new Promise(() => {}) })
    .mockResolvedValueOnce(response(data.release));
  const work = discover(repo, 3000);
  await vi.advanceTimersByTimeAsync(1000);
  expect((await work).tag_name).toBe("v1.6.8");
  expect(vi.getTimerCount()).toBe(0);
});
it("releases pending work when both sources time out", async () => {
  fetcher.mockImplementation(() => new Promise(() => {}));
  const assertion = expect(discover(repo, 3000)).rejects.toThrow("超时");
  await vi.advanceTimersByTimeAsync(3000);
  await assertion;
  fetcher.mockResolvedValue(response(data.release));
  expect((await discover(repo, 3000)).tag_name).toBe("v1.6.8");
});
it("keeps the test repository isolated", async () => {
  fetcher.mockResolvedValue(response(null, 403));
  await expect(discover("AiW520/tuzi-switch", 3000)).rejects.toThrow("限流");
  expect(fetcher.mock.calls.map((c) => c[0])).toEqual([
    "https://api.github.com/repos/AiW520/tuzi-switch/releases/latest",
  ]);
});
it("works on old WebViews without structuredClone", async () => {
  vi.stubGlobal("structuredClone", undefined);
  expect((await discover(repo, 3000)).tag_name).toBe("v1.6.8");
});
it("bounds a stalled native command before API fallback", async () => {
  invoke.mockReturnValue(new Promise(() => {}));
  const result = discover(repo, 3000);
  await vi.advanceTimersByTimeAsync(1000);
  expect((await result).tag_name).toBe("v1.6.8");
  expect(fetcher.mock.calls.map((c) => c[0])).toEqual([snapshot, api]);
  expect(vi.getTimerCount()).toBe(0);
});
it("honors a shorter concurrent caller deadline without cancelling shared work", async () => {
  let finish!: (r: ReturnType<typeof response>) => void;
  fetcher.mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const long = discover(repo, 3000);
  const short = expect(discover(repo, 50)).rejects.toThrow("超时");
  await vi.advanceTimersByTimeAsync(50);
  await short;
  finish(response(data.release));
  expect((await long).tag_name).toBe("v1.6.8");
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it("coalesces explicit refreshes and never falls back to stale metadata on failure", async () => {
  await discover(repo, 3000);
  fetcher.mockResolvedValue(response(null, 503));
  const attempts = await Promise.allSettled([
    discover(repo, 3000, true),
    discover(repo, 3000, true),
  ]);
  expect(attempts.map((a) => a.status)).toEqual(["rejected", "rejected"]);
  expect(fetcher).toHaveBeenCalledTimes(3);
  await expect(discover(repo, 3000)).rejects.toThrow();
  expect(fetcher).toHaveBeenCalledTimes(5);
});
