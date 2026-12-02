import fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { setTimeout as pause } from "node:timers/promises";
import { createUpdateDiscovery } from "../packages/download-page/scripts/update-discovery.mjs";
const directory = process.argv[2];
if (!directory) throw Error("Provide the deployed site directory");
const feed = JSON.parse(
  await fs.readFile(path.join(directory, "update-release.json"), "utf8"),
);
createUpdateDiscovery(feed);
const files = ["update-release.json", "preview-release.json", "stable/release.json", "stable/download-SOURCE.json", "stable/install.sh"];
for (const prefix of ["", "stable/"]) {
  files.push(`${prefix}index.html`, `${prefix}tuzi-switch.html`);
  const html = await fs.readFile(path.join(directory, `${prefix}index.html`), "utf8");
  files.push(...[...html.matchAll(/(?:src|href)="\.\/(assets\/[^"?]+)"/g)].map(m => prefix + m[1]));
}
for (const file of files) {
  if (file.includes("..")) throw Error("Unsafe site path");
  const expected = await fs.readFile(path.join(directory, file));
  let matched = false;
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      const response = await fetch(
        `https://aiw520.github.io/tuzi-switch/${file}?verify=${createHash("sha256").update(expected).digest("hex")}`,
        { signal: AbortSignal.timeout(15_000), cache: "no-store" },
      );
      if (
        response.ok &&
        Buffer.from(await response.arrayBuffer()).equals(expected)
      ) {
        matched = true;
        break;
      }
    } catch {
      /* Deployment propagation or a transient network failure. */
    }
    if (attempt < 5) await pause(5000);
  }
  if (!matched)
    throw Error(`Published file does not match verified artifact: ${file}`);
}
console.log(
  `Verified public update feed ${feed.tag_name} and ${files.length - 1} download-page files`,
);
