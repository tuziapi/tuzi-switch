import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { createHash } from "node:crypto";
import {
  prepareUpdateFeed,
  syncUpdateFeed,
  readDeployedFeed,
} from "./sync-update-feed.mjs";
import { prepareUpdateSite } from "./prepare-update-site.mjs";
import { targets } from "./updater-assets.mjs";
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const repo = "tuziapi/tuzi-switch";
function fixture(tag = "v1.6.8") {
  const expected = Object.fromEntries(
    Object.entries(targets).flatMap(([name, p]) =>
      Object.entries(p).map(([t, s]) => [t, `tuzi-assistant-${name}${s}`]),
    ),
  );
  expected["windows-x86_64"] = expected["windows-x86_64-nsis"];
  expected["linux-x86_64"] = expected["linux-x86_64-appimage"];
  const prefix = `https://github.com/${repo}/releases/download/${tag}/`;
  const manifestBytes = Buffer.from(
    JSON.stringify({
      version: tag.slice(1),
      platforms: Object.fromEntries(
        Object.entries(expected).map(([t, n]) => [
          t,
          { url: prefix + n, signature: "SYNTHETIC" },
        ]),
      ),
    }),
  );
  const names = [
    ...new Set([
      "latest.json",
      "tuzi-assistant-macos-arm64.dmg",
      "tuzi-assistant-macos-x64.dmg",
      ...Object.values(expected).flatMap((n) => [n, `${n}.sig`]),
    ]),
  ];
  const files = Object.fromEntries(
    names.map((name) => [
      name,
      name === "latest.json" ? hash(manifestBytes) : "a".repeat(64),
    ]),
  );
  const release = {
    id: 123,
    tag_name: tag,
    html_url: `https://github.com/${repo}/releases/tag/${tag}`,
    published_at: "2026-12-01T08:00:00Z",
    body: "SYNTHETIC",
    draft: false,
    prerelease: false,
    assets: names.map((name) => ({
      name,
      browser_download_url: prefix + name,
      size: 123,
      state: "uploaded",
      digest: `sha256:${files[name]}`,
    })),
  };
  const sourceCommit = "b".repeat(40),
    publicKey = "SYNTHETIC PUBLIC KEY";
  return {
    release,
    sourceCommit,
    publicKey,
    manifestBytes,
    acceptance: {
      schemaVersion: 2,
      status: "passed",
      delivery: "signed-update",
      releaseRepository: repo,
      tag,
      commit: sourceCommit,
      files,
      publicationFiles: names,
      publicKeySha256: hash(publicKey),
    },
  };
}
test("prepares complete metadata without API identity fields", () => {
  const result = prepareUpdateFeed(fixture());
  assert.equal(result.tag_name, "v1.6.8");
  assert.equal(result.assets.length, 17);
  assert.equal(result.id, undefined);
});
for (const variant of [
  "draft",
  "prerelease",
  "unsigned",
  "cross-repo",
  "unaccepted",
  "commit",
  "public-key",
  "asset-digest",
  "manifest-bytes",
  "manifest-platform",
  "rollback",
  "mutated-asset",
])
  test(`rejects ${variant}`, () => {
    const f = fixture();
    if (variant === "draft") f.release.draft = true;
    if (variant === "prerelease") f.release.prerelease = true;
    if (variant === "unsigned")
      f.release.assets = f.release.assets.filter(
        (a) => !a.name.endsWith(".sig"),
      );
    if (variant === "cross-repo")
      f.release.html_url = f.release.html_url.replace("tuziapi", "AiW520");
    if (variant === "unaccepted") f.acceptance.status = "failed";
    if (variant === "commit") f.sourceCommit = "c".repeat(40);
    if (variant === "public-key") f.publicKey = "OTHER";
    if (variant === "asset-digest")
      f.release.assets[1].digest = `sha256:${"c".repeat(64)}`;
    if (variant === "manifest-bytes") f.manifestBytes = Buffer.from("{}");
    if (variant === "manifest-platform") {
      const m = JSON.parse(f.manifestBytes);
      m.platforms["darwin-aarch64"].url = "https://evil.test/a";
      f.manifestBytes = Buffer.from(JSON.stringify(m));
      f.acceptance.files["latest.json"] = hash(f.manifestBytes);
      f.release.assets.find((a) => a.name === "latest.json").digest =
        `sha256:${hash(f.manifestBytes)}`;
    }
    if (variant === "rollback")
      f.previous = prepareUpdateFeed(fixture("v1.6.9"));
    if (variant === "mutated-asset") {
      f.previous = prepareUpdateFeed(fixture());
      f.previous.assets[0].size += 1;
    }
    assert.throws(() => prepareUpdateFeed(f));
  });
async function sandbox(fn) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "tuzi-feed-test-"));
  try {
    await fn(dir);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}
async function writeFixture(dir, f) {
  await fs.mkdir(path.join(dir, "docs/development/update-acceptance"), {
    recursive: true,
  });
  await fs.mkdir(path.join(dir, "src-tauri"));
  await fs.writeFile(
    path.join(
      dir,
      `docs/development/update-acceptance/${f.release.tag_name}.json`,
    ),
    JSON.stringify(f.acceptance),
  );
  await fs.writeFile(
    path.join(dir, "src-tauri/tauri.conf.json"),
    JSON.stringify({ plugins: { updater: { pubkey: f.publicKey } } }),
  );
  await fs.writeFile(
    path.join(dir, "update-release.json"),
    JSON.stringify(prepareUpdateFeed(f)),
  );
}
test("sync is atomic, idempotent and preserves previous output on network failure", () =>
  sandbox(async (dir) => {
    const f = fixture();
    await writeFixture(dir, f);
    const output = path.join(dir, "output.json");
    const api = async (endpoint) =>
      endpoint === "releases/latest" ? f.release : { sha: f.sourceCommit };
    const opts = {
      api,
      deployed: async () => null,
      download: async () => f.manifestBytes,
      directory: dir,
    };
    const result = await syncUpdateFeed(output, opts);
    assert.equal(result.assets, 17);
    const bytes = await fs.readFile(output);
    await syncUpdateFeed(output, opts);
    assert(bytes.equals(await fs.readFile(output)));
    await assert.rejects(
      syncUpdateFeed(output, {
        ...opts,
        download: async () => {
          throw Error("offline");
        },
      }),
      /offline/,
    );
    assert(bytes.equals(await fs.readFile(output)));
    assert(!(await fs.readdir(dir)).some((n) => n.endsWith(".tmp")));
  }));
test("release race aborts without replacing the published file", () =>
  sandbox(async (dir) => {
    const f = fixture();
    await writeFixture(dir, f);
    const output = path.join(dir, "output.json");
    await fs.writeFile(output, "previous");
    let reads = 0;
    const api = async (endpoint) =>
      endpoint === "releases/latest"
        ? ++reads === 1
          ? f.release
          : { ...f.release, id: 456 }
        : { sha: f.sourceCommit };
    await assert.rejects(
      syncUpdateFeed(output, {
        api,
        deployed: async () => null,
        download: async () => f.manifestBytes,
        directory: dir,
      }),
      /changed/,
    );
    assert.equal(await fs.readFile(output, "utf8"), "previous");
  }));
test("site package retains public routes and excludes source/private files", () =>
  sandbox(async (dir) => {
    const source = path.join(dir, "root"),
      out = path.join(dir, "site");
    await fs.mkdir(source);
    for (const name of [
      "index.html",
      "tuzi-switch.html",
      "deplink.html",
      "tuzi-download-analytics.html",
      "release.json",
      "preview-release.json",
      "download-SOURCE.json",
      "LICENSE.txt",
      "install.sh",
      ".nojekyll",
      "install-macos-v1.6.8.sh",
      "CNAME",
    ])
      await fs.writeFile(
        path.join(source, name),
        name === "index.html"
          ? '<script src="./assets/a.js"></script><link href="./assets/a.css">'
          : "SYNTHETIC",
      );
    for (const name of ["assets", "tuzi-assistant-assets"])
      await fs.mkdir(path.join(source, name));
    await fs.writeFile(path.join(source, "assets/a.js"), "SYNTHETIC JS");
    await fs.writeFile(path.join(source, "assets/a.css"), "SYNTHETIC CSS");
    await fs.writeFile(
      path.join(source, "private.env"),
      "SYNTHETIC DO NOT PUBLISH",
    );
    const built = path.join(dir, "built");
    await fs.mkdir(built);
    await fs.writeFile(
      path.join(built, "tuzi-switch.html"),
      '<script src="./assets/a.js"></script><link href="./assets/a.css">NEW PAGE',
    );
    await fs.writeFile(
      path.join(built, "release.json"),
      JSON.stringify({ tag: "v1.6.9" }),
    );
    await fs.writeFile(
      path.join(built, "update-release.json"),
      JSON.stringify(prepareUpdateFeed(fixture("v1.6.9"))),
    );
    await prepareUpdateSite(source, out, built);
    assert(
      (await fs.readFile(path.join(out, "index.html"), "utf8")).includes(
        "NEW PAGE",
      ),
    );
    assert.equal(
      JSON.parse(await fs.readFile(path.join(out, "release.json"))).tag,
      "v1.6.9",
    );
    assert.equal(
      await fs.readFile(path.join(out, "deplink.html"), "utf8"),
      "SYNTHETIC",
    );
    await assert.rejects(fs.access(path.join(out, "private.env")));
    await assert.rejects(prepareUpdateSite(source, out, built));
    await fs.symlink(
      path.join(source, "private.env"),
      path.join(source, "assets/bad"),
    );
    await assert.rejects(
      prepareUpdateSite(source, path.join(dir, "bad-site"), built),
      /symlink/,
    );
  }));
test("workflow schedules Beijing noon, dispatches release tags to main, and never writes main", async () => {
  const workflow = await fs.readFile(
    new URL("../.github/workflows/sync-update-feed.yml", import.meta.url),
    "utf8",
  );
  assert(workflow.includes("cron: '0 4 * * *'"));
  assert(
    workflow.includes(
      "gh workflow run sync-update-feed.yml --repo tuziapi/tuzi-switch --ref main",
    ),
  );
  assert(workflow.includes("persist-credentials: false"));
  assert(
    workflow.includes("github.event.workflow_run.conclusion == 'success'"),
  );
  assert(!workflow.includes("contents: write"));
  assert(!workflow.includes("git push"));
});

test("live deployment prevents rollback even when main snapshot is stale", () =>
  sandbox(async (dir) => {
    const old = fixture(),
      next = fixture("v1.6.9");
    await writeFixture(dir, old);
    await fs.writeFile(
      path.join(dir, "docs/development/update-acceptance/v1.6.9.json"),
      JSON.stringify(next.acceptance),
    );
    const output = path.join(dir, "output.json");
    let current = next,
      live = prepareUpdateFeed(old);
    const opts = {
      directory: dir,
      api: async (e) =>
        e === "releases/latest"
          ? current.release
          : { sha: current.sourceCommit },
      download: async () => current.manifestBytes,
      deployed: async () => live,
    };
    await syncUpdateFeed(output, opts);
    live = JSON.parse(await fs.readFile(output));
    current = old;
    await assert.rejects(syncUpdateFeed(output, opts), /rollback/);
    assert.equal(JSON.parse(await fs.readFile(output)).tag_name, "v1.6.9");
    await assert.rejects(
      syncUpdateFeed(output, {
        ...opts,
        deployed: async () => {
          throw Error("site offline");
        },
      }),
      /site offline/,
    );
  }));
test("deployed feed only tolerates a first-rollout 404, not invalid data or network failures", async () => {
  assert.equal(
    await readDeployedFeed(async () => new Response(null, { status: 404 })),
    null,
  );
  await assert.rejects(
    readDeployedFeed(async () => new Response(null, { status: 503 })),
    /unavailable/,
  );
  await assert.rejects(readDeployedFeed(async () => new Response("{}")));
  const result = await readDeployedFeed(
    async () => new Response(JSON.stringify(prepareUpdateFeed(fixture()))),
  );
  assert.equal(result.tag_name, "v1.6.8");
});
test("formal download publishers relay to a single Pages deployment owner", async () => {
  const read = (n) =>
    fs.readFile(
      new URL(`../.github/workflows/${n}.yml`, import.meta.url),
      "utf8",
    );
  const promote = await read("promote-desktop-release"),
    publish = await read("publish-download"),
    sync = await read("sync-update-feed");
  assert(!promote.includes("actions/deploy-pages"));
  assert(publish.includes("gh workflow run sync-update-feed.yml"));
  assert(
    publish.includes(
      "if: github.repository == 'AiW520/tuzi-switch' && github.ref == 'refs/heads/main'",
    ),
  );
  assert(sync.includes("group: official-update-site"));
  assert(
    sync.indexOf("run: pnpm build:download") <
      sync.indexOf("node scripts/sync-update-feed.mjs --output"),
  );
  assert(
    sync.includes(
      "node scripts/prepare-update-site.mjs update-site packages/download-page/dist",
    ),
  );
});
