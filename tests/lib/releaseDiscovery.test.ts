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
it("coalesces concurrent requests, isolates returned data, expires after one minute", async () => {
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
it.each([403, 429, 500])(
  "uses static metadata plus latest signed manifest after HTTP %s",
  async (status) => {
    fetcher
      .mockReset()
      .mockResolvedValueOnce(response(null, status))
      .mockResolvedValueOnce(response(data.release))
      .mockResolvedValueOnce(response(data.manifest));
    expect((await discover(repo, 3000)).tag_name).toBe("v1.6.8");
    expect(invoke).toHaveBeenCalledWith("fetch_official_update_manifest", {
      timeoutMs: 1000,
    });
    expect(fetcher.mock.calls.map((c) => c[0])).toEqual([
      `https://api.github.com/repos/${repo}/releases/latest`,
      "https://tuziapi.github.io/tuzi-switch/update-release.json",
    ]);
  },
);
it("honors server cooldown and recovers instead of caching an error as success", async () => {
  fetcher
    .mockReset()
    .mockResolvedValueOnce(response(null, 403, { "retry-after": "120" }))
    .mockResolvedValue(response(null, 503));
  await expect(discover(repo, 3000)).rejects.toThrow("并非更新次数用完");
  await expect(discover(repo, 3000)).rejects.toThrow("并非更新次数用完");
  expect(
    fetcher.mock.calls.filter((c) => c[0].includes("api.github.com")),
  ).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(120_001);
  fetcher.mockResolvedValue(response(data.release));
  expect((await discover(repo, 3000)).tag_name).toBe("v1.6.8");
});
it.each(["stale", "unsigned", "foreign", "digest", "missing-signature"])(
  "rejects unsafe fallback: %s",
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
    fetcher
      .mockReset()
      .mockResolvedValueOnce(response(null, 403))
      .mockResolvedValueOnce(response(data.release))
      .mockResolvedValueOnce(response(data.manifest));
    await expect(discover(repo, 3000)).rejects.toThrow();
  },
);
it("does not replace invalid API data with another source", async () => {
  data.release.assets = [];
  await expect(discover(repo, 3000)).rejects.toThrow();
  expect(fetcher).toHaveBeenCalledTimes(1);
});
it("bounds a stalled body and still tries the fallback within the overall budget", async () => {
  fetcher
    .mockReset()
    .mockResolvedValueOnce({ ok: true, json: () => new Promise(() => {}) })
    .mockResolvedValueOnce(response(data.release))
    .mockResolvedValueOnce(response(data.manifest));
  const work = discover(repo, 3000);
  await vi.advanceTimersByTimeAsync(1000);
  expect((await work).tag_name).toBe("v1.6.8");
  expect(vi.getTimerCount()).toBe(0);
});
it("times out when both sources stall, clearing pending work for retry", async () => {
  fetcher.mockImplementation(() => new Promise(() => {}));
  const assertion = expect(discover(repo, 3000)).rejects.toThrow("超时");
  await vi.advanceTimersByTimeAsync(3000);
  await assertion;
  fetcher.mockResolvedValue(response(data.release));
  expect((await discover(repo, 3000)).tag_name).toBe("v1.6.8");
});
it("never loads official fallback for a test repository", async () => {
  fetcher.mockResolvedValue(response(null, 403));
  await expect(discover("AiW520/tuzi-switch", 3000)).rejects.toThrow("限流");
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it("works without structuredClone in older WebViews", async () => {
  vi.stubGlobal("structuredClone", undefined);
  expect((await discover(repo, 3000)).tag_name).toBe("v1.6.8");
});
it("bounds a stalled native command and releases pending work", async () => {
  fetcher
    .mockResolvedValueOnce(response(null, 500))
    .mockResolvedValue(response(data.release));
  invoke.mockReturnValue(new Promise(() => {}));
  const assertion = expect(discover(repo, 3000)).rejects.toThrow("超时");
  await vi.advanceTimersByTimeAsync(1100);
  await assertion;
  expect((await discover(repo, 3000)).tag_name).toBe("v1.6.8");
});
it("honors a shorter concurrent caller timeout without cancelling the shared request", async () => {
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
