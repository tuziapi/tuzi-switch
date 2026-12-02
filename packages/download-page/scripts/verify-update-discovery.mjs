import test from "node:test";
import assert from "node:assert/strict";
import { createUpdateDiscovery } from "./update-discovery.mjs";
const repo = "tuziapi/tuzi-switch";
function fixture() {
  const names = [
    "macos-arm64.dmg",
    "macos-x64.dmg",
    "windows-x64.exe",
    "linux-x64.AppImage",
    ...[
      "macos-arm64.app.tar.gz",
      "macos-x64.app.tar.gz",
      "windows-x64.exe",
      "windows-x64.msi",
      "linux-x64.AppImage",
      "linux-x64.deb",
      "linux-x64.rpm",
    ].flatMap((n) => [n, `${n}.sig`]),
  ];
  return {
    tag_name: "v1.6.8",
    html_url: `https://github.com/${repo}/releases/tag/v1.6.8`,
    published_at: "2026-12-01T00:00:00Z",
    draft: false,
    prerelease: false,
    author: { private: "must not copy" },
    assets: [
      ...new Set(names.map((n) => `tuzi-assistant-${n}`)),
      "latest.json",
    ].map((name) => ({
      name,
      state: "uploaded",
      size: 123,
      digest: `sha256:${"a".repeat(64)}`,
      browser_download_url: `https://github.com/${repo}/releases/download/v1.6.8/${name}`,
      uploader: { private: "must not copy" },
    })),
  };
}
test("discovery projects complete metadata without API user fields", () => {
  const result = createUpdateDiscovery(fixture());
  assert.equal(result.assets.length, 17);
  assert.equal(result.body, null);
  assert(!JSON.stringify(result).includes("private"));
});
for (const variant of ["unsigned", "digest", "foreign", "duplicate", "draft"])
  test(`reject ${variant} discovery`, () => {
    const release = fixture();
    if (variant === "unsigned")
      release.assets = release.assets.filter((a) => a.name !== "latest.json");
    if (variant === "digest") release.assets[0].digest = "";
    if (variant === "foreign")
      release.assets[0].browser_download_url =
        release.assets[0].browser_download_url.replace("tuziapi", "AiW520");
    if (variant === "duplicate") release.assets.push(release.assets[0]);
    if (variant === "draft") release.draft = true;
    assert.throws(() => createUpdateDiscovery(release));
  });

test("test repository page build removes stale official discovery and keeps downloads", async () => {
  const { mkdtemp, mkdir, writeFile, readFile, rm, access } = await import(
    "node:fs/promises"
  );
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { execFileSync } = await import("node:child_process");
  const directory = await mkdtemp(join(tmpdir(), "tuzi-discovery-test-"));
  try {
    await mkdir(join(directory, "public"));
    await writeFile(join(directory, "LICENSE"), "SYNTHETIC");
    await writeFile(
      join(directory, "public/update-release.json"),
      "stale-official-data",
    );
    const release = JSON.parse(
      JSON.stringify(fixture()).replaceAll(
        "tuziapi/tuzi-switch",
        "AiW520/tuzi-switch",
      ),
    );
    const script = new URL("./release-metadata.mjs", import.meta.url).href;
    execFileSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `globalThis.fetch=async()=>new Response(${JSON.stringify(JSON.stringify(release))}); await import(${JSON.stringify(script)});`,
      ],
      {
        cwd: directory,
        env: {
          ...process.env,
          VITE_RELEASE_REPOSITORY: "AiW520/tuzi-switch",
          RELEASE_TAG: "",
        },
        stdio: "pipe",
      },
    );
    await assert.rejects(access(join(directory, "public/update-release.json")));
    const metadata = JSON.parse(
      await readFile(join(directory, "public/release.json"), "utf8"),
    );
    assert.equal(metadata.downloads.length, 7);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
