// Read-only public API access; only rewrites the compact local history snapshot.
import fs from "node:fs/promises";
const repository = "tuziapi/tuzi-switch";
const target = new URL("../src/data/publishedReleases.json", import.meta.url);
const old = JSON.parse(await fs.readFile(target, "utf8"));
const records = new Map(old.releases.map((r) => [r.version, r]));
let reachedArchive = false;
for (let page = 1; page <= 10; page++) {
  const response = await fetch(`https://api.github.com/repos/${repository}/releases?per_page=10&page=${page}`, {
    headers: { Accept: "application/vnd.github+json" },
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`Public history request failed: ${response.status}`);
  const data = await response.json();
  if (!Array.isArray(data)) throw new Error("Invalid public history");
  for (const r of data) {
    if (r.draft || r.prerelease || !/^v\d+\.\d+\.\d+$/.test(r.tag_name)) continue;
    if (r.tag_name === "v1.4.2") { reachedArchive = true; break; }
    if (!Number.isFinite(Date.parse(r.published_at)) || typeof r.body !== "string")
      throw new Error("Invalid published record");
    records.set(r.tag_name, {
      version: r.tag_name, publishedAt: r.published_at,
      title: r.name || r.tag_name, body: r.body,
    });
  }
  if (reachedArchive || data.length < 10) { reachedArchive = true; break; }
}
if (!reachedArchive) throw new Error("Incomplete history: existing snapshot preserved");
const releases = [...records.values()].sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
await fs.writeFile(target, JSON.stringify({ repository, releases }, null, 2) + "\n");
console.log(`Saved ${releases.length} public releases after the curated v1.4.2 archive.`);
