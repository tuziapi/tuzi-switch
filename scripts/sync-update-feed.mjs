// Read official public metadata; publish only reviewed, complete signed releases.
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { createUpdateDiscovery } from "../packages/download-page/scripts/update-discovery.mjs";
import { targets } from "./updater-assets.mjs";
const repository = "tuziapi/tuzi-switch";
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");

function version(tag) {
  if (!/^v\d+\.\d+\.\d+$/.test(tag)) throw Error("Invalid update version");
  const parts = tag.slice(1).split(".").map(Number);
  if (!parts.every(Number.isSafeInteger)) throw Error("Invalid update version");
  return parts;
}
export function compareFeedVersions(a, b) {
  const x = version(a),
    y = version(b);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i] ? 1 : -1;
  return 0;
}

export function prepareUpdateFeed({
  release,
  acceptance,
  sourceCommit,
  manifestBytes,
  previous,
  publicKey,
}) {
  const feed = createUpdateDiscovery(release);
  version(feed.tag_name);
  if (
    acceptance?.schemaVersion !== 2 ||
    acceptance.status !== "passed" ||
    acceptance.delivery !== "signed-update" ||
    acceptance.releaseRepository !== repository ||
    acceptance.tag !== feed.tag_name ||
    !/^[a-f0-9]{40}$/.test(sourceCommit) ||
    acceptance.commit !== sourceCommit ||
    acceptance.publicKeySha256 !== hash(publicKey.trim()) ||
    !Array.isArray(acceptance.publicationFiles)
  )
    throw Error(
      "Published release does not match reviewed signed-update acceptance",
    );
  for (const asset of feed.assets) {
    if (
      !acceptance.publicationFiles.includes(asset.name) ||
      asset.digest !== `sha256:${acceptance.files?.[asset.name]}`
    )
      throw Error(`Published asset differs from accepted bytes: ${asset.name}`);
  }
  if (hash(manifestBytes) !== acceptance.files["latest.json"])
    throw Error("Latest manifest differs from accepted bytes");
  const manifest = JSON.parse(manifestBytes);
  if (manifest.version !== feed.tag_name.slice(1))
    throw Error("Latest manifest version mismatch");
  const expected = Object.fromEntries(
    Object.entries(targets).flatMap(([name, platforms]) =>
      Object.entries(platforms).map(([target, suffix]) => [
        target,
        `tuzi-assistant-${name}${suffix}`,
      ]),
    ),
  );
  expected["windows-x86_64"] = expected["windows-x86_64-nsis"];
  expected["linux-x86_64"] = expected["linux-x86_64-appimage"];
  if (
    !manifest.platforms ||
    Object.keys(manifest.platforms).length !== Object.keys(expected).length
  )
    throw Error("Incomplete signed manifest");
  for (const [target, name] of Object.entries(expected)) {
    const entry = manifest.platforms[target];
    if (
      entry?.url !==
        `https://github.com/${repository}/releases/download/${feed.tag_name}/${name}` ||
      typeof entry.signature !== "string" ||
      !entry.signature.trim()
    )
      throw Error(`Untrusted manifest platform: ${target}`);
  }
  if (previous) {
    createUpdateDiscovery(previous);
    if (compareFeedVersions(feed.tag_name, previous.tag_name) < 0)
      throw Error("Refusing update feed rollback");
    if (
      feed.tag_name === previous.tag_name &&
      JSON.stringify(feed.assets) !==
        JSON.stringify(createUpdateDiscovery(previous).assets)
    )
      throw Error("Published release assets are immutable");
  }
  return feed;
}

function githubApi(endpoint) {
  // gh consumes the workflow's short-lived GITHUB_TOKEN (GH_TOKEN); never embed it in output.
  try {
    return JSON.parse(
      execFileSync(
        "gh",
        ["api", "--hostname", "github.com", `repos/${repository}/${endpoint}`],
        {
          encoding: "utf8",
          timeout: 30_000,
          maxBuffer: 4 * 1024 * 1024,
          stdio: ["ignore", "pipe", "pipe"],
        },
      ),
    );
  } catch {
    throw Error(`GitHub metadata lookup failed: ${endpoint}`);
  }
}
async function publicManifest() {
  let url = `https://github.com/${repository}/releases/latest/download/latest.json`;
  const signal = AbortSignal.timeout(30_000);
  for (let count = 0; count <= 5; count++) {
    const parsed = new URL(url);
    if (
      parsed.protocol !== "https:" ||
      parsed.username ||
      parsed.password ||
      (parsed.port && parsed.port !== "443") ||
      ![
        "github.com",
        "release-assets.githubusercontent.com",
        "objects.githubusercontent.com",
      ].includes(parsed.hostname)
    )
      throw Error("Untrusted manifest redirect");
    const response = await fetch(url, {
      redirect: "manual",
      signal,
      headers: {
        "User-Agent": "tuzi-update-feed",
        "Cache-Control": "no-cache",
      },
    });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      await response.body?.cancel();
      if (!location) throw Error("Missing manifest redirect");
      url = new URL(location, url).href;
      continue;
    }
    if (!response.ok || !response.body)
      throw Error(`Manifest unavailable: HTTP ${response.status}`);
    const chunks = [];
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.length;
      if (size > 1024 * 1024) throw Error("Manifest exceeds size limit");
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  }
  throw Error("Too many manifest redirects");
}

export async function readDeployedFeed(fetcher = fetch) {
  const response = await fetcher(
    `https://tuziapi.github.io/tuzi-switch/update-release.json?sync=${Date.now()}`,
    {
      signal: AbortSignal.timeout(30_000),
      redirect: "error",
      cache: "no-store",
    },
  );
  // First rollout has no feed yet; all other failures stop publication.
  if (response.status === 404) return null;
  if (!response.ok || !response.body)
    throw Error("Deployed update feed unavailable");
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > 1024 * 1024) throw Error("Deployed feed exceeds size limit");
    chunks.push(chunk);
  }
  return createUpdateDiscovery(JSON.parse(Buffer.concat(chunks)));
}

export async function syncUpdateFeed(
  output,
  {
    api = githubApi,
    download = publicManifest,
    deployed = readDeployedFeed,
    directory = root,
  } = {},
) {
  const release = await api("releases/latest");
  // Validate tag before deriving a local acceptance path or another API path.
  createUpdateDiscovery(release);
  version(release.tag_name);
  const acceptance = JSON.parse(
    await fs.readFile(
      path.join(
        directory,
        `docs/development/update-acceptance/${release.tag_name}.json`,
      ),
      "utf8",
    ),
  );
  const config = JSON.parse(
    await fs.readFile(
      path.join(directory, "src-tauri/tauri.conf.json"),
      "utf8",
    ),
  );
  const commit = await api(`commits/${release.tag_name}`);
  const manifestBytes = await download();
  let previous;
  try {
    previous = JSON.parse(
      await fs.readFile(path.join(directory, "update-release.json"), "utf8"),
    );
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const live = await deployed();
  const feed = prepareUpdateFeed({
    release,
    acceptance,
    sourceCommit: commit.sha,
    manifestBytes,
    previous,
    publicKey: config.plugins.updater.pubkey,
  });
  if (live)
    prepareUpdateFeed({
      release,
      acceptance,
      sourceCommit: commit.sha,
      manifestBytes,
      previous: live,
      publicKey: config.plugins.updater.pubkey,
    });
  // Release changes during synchronization must be retried, never publish a stale 'latest'.
  const latest = await api("releases/latest");
  if (
    latest.id !== release.id ||
    JSON.stringify(createUpdateDiscovery(latest)) !== JSON.stringify(feed)
  )
    throw Error("Release changed while synchronizing; retry");
  const bytes = JSON.stringify(feed, null, 2) + "\n";
  await fs.mkdir(path.dirname(output), { recursive: true });
  const temporary = `${output}.${process.pid}.tmp`;
  try {
    await fs.writeFile(temporary, bytes);
    await fs.rename(temporary, output);
  } finally {
    await fs.rm(temporary, { force: true });
  }
  return {
    tag: feed.tag_name,
    sha256: hash(bytes),
    assets: feed.assets.length,
  };
}
if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const args = process.argv.slice(2);
  if (args.length !== 2 || args[0] !== "--output")
    throw Error("Usage: node scripts/sync-update-feed.mjs --output <file>");
  console.log(JSON.stringify(await syncUpdateFeed(path.resolve(args[1]))));
}
