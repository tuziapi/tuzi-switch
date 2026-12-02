import { execFileSync } from "node:child_process";
import { distributionSource } from "./distribution-source.mjs";
import { createUpdateDiscovery } from "./update-discovery.mjs";
import { writeFile, copyFile, readFile, rm } from "node:fs/promises";
import { createHash } from "node:crypto";
import {
  repository,
  createStableRelease,
  isStableRelease,
} from "../src/stableRelease.js";
import {
  macosInstallerTag,
  macosInstallerUrl,
  macosInstallBootstrap,
} from "../src/macosInstaller.js";
const tag = process.env.RELEASE_TAG;
if (tag && !/^v\d+\.\d+\.\d+$/.test(tag)) throw Error("Invalid release tag");
const response = await fetch(
  `https://api.github.com/repos/${repository}/releases/${tag ? `tags/${tag}` : "latest"}`,
  {
    headers: {
      Accept: "application/vnd.github+json",
      "User-Agent": "tuzi-download-build",
      ...(process.env.GH_TOKEN
        ? { Authorization: `Bearer ${process.env.GH_TOKEN}` }
        : {}),
    },
    signal: AbortSignal.timeout(30000),
  },
);
if (!response.ok) throw Error(`Release lookup failed: ${response.status}`);
const release = await response.json();
const metadata = createStableRelease(release);
const discovery =
  repository === "tuziapi/tuzi-switch" ? createUpdateDiscovery(release) : null;
const scriptTarget = `public/install-macos-${macosInstallerTag}.sh`;
// Refresh only the current installer; preserve supported historical scripts.
await rm(scriptTarget, { force: true });
await rm("public/install.sh", { force: true });
if (
  repository === "tuziapi/tuzi-switch" &&
  metadata.tag === macosInstallerTag
) {
  const script = await readFile("../../scripts/install-macos.sh");
  for (const id of ["macos", "macos-intel"]) {
    const download = metadata.downloads.find((item) => item.id === id);
    if (!script.toString().includes(`SHA256=${download.sha256}`))
      throw Error(
        `Pinned installer checksum does not match published ${id} asset`,
      );
  }
  if (!script.toString().includes(`VERSION=${metadata.tag.slice(1)}\n`))
    throw Error("Pinned installer version does not match release");
  metadata.macosInstaller = {
    tag: metadata.tag,
    href: macosInstallerUrl,
    sha256: createHash("sha256").update(script).digest("hex"),
  };
  await writeFile(scriptTarget, script);
  const previousInstallers = JSON.parse(
    await readFile("scripts/previous-macos-installers.json", "utf8"),
  );
  for (const entry of previousInstallers) {
    if (!/^v\d+\.\d+\.\d+$/.test(entry.tag))
      throw Error("Invalid historical installer tag");
    const previous = await readFile(
      `scripts/macos-installers/install-macos-${entry.tag}.sh`,
    );
    if (
      createHash("sha256").update(previous).digest("hex") !== entry.sha256 ||
      !previous.toString().includes(`VERSION=${entry.tag.slice(1)}\n`)
    )
      throw Error(`Historical installer changed: ${entry.tag}`);
    await writeFile(`public/install-macos-${entry.tag}.sh`, previous);
  }
  await writeFile(
    "public/install.sh",
    macosInstallBootstrap(metadata, previousInstallers),
  );
}
if (!isStableRelease(metadata)) throw Error("Invalid installer metadata");
await writeFile(
  "public/release.json",
  JSON.stringify(metadata, null, 2) + "\n",
);
if (discovery) {
  await writeFile(
    "public/update-release.json",
    JSON.stringify(discovery, null, 2) + "\n",
  );
} else {
  await rm("public/update-release.json", { force: true });
}
if (repository === "tuziapi/tuzi-switch") {
  const source = JSON.parse(await readFile("SOURCE.json", "utf8"));
  const acceptance = JSON.parse(await readFile(`../../docs/development/update-acceptance/${metadata.tag}.json`, "utf8"));
  const pageCommit = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  await writeFile("public/download-SOURCE.json", JSON.stringify(distributionSource(source, metadata, acceptance, pageCommit), null, 2) + "\n");
}
await copyFile("LICENSE", "public/LICENSE.txt");
console.log(
  `Verified ${metadata.tag}: ${metadata.downloads.length} direct installers`,
);
