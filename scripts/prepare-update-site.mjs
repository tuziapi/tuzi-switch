// Preserve legacy routes and overlay a freshly built canonical download site.
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export async function prepareUpdateSite(directory, output, built) {
  if (!built) throw Error("A fresh download-page build is required");
  // A fresh output avoids publishing unrelated build artifacts or private files.
  await fs.mkdir(output, { recursive: false });
  const names = await fs.readdir(directory);
  const files = [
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
    ...names.filter((name) => /^install-macos-v\d+\.\d+\.\d+\.sh$/.test(name)),
    ...["CNAME"].filter((name) => names.includes(name)),
  ];
  const copy = async (relative) => {
    const source = path.join(directory, relative);
    const stat = await fs.lstat(source);
    if (stat.isSymbolicLink()) throw Error("Site symlinks are not allowed");
    if (stat.isDirectory()) {
      await fs.mkdir(path.join(output, relative), { recursive: true });
      for (const name of await fs.readdir(source))
        await copy(path.join(relative, name));
    } else {
      await fs.copyFile(source, path.join(output, relative));
    }
  };
  for (const file of [...files, "assets", "tuzi-assistant-assets"])
    await copy(file);
  // The root snapshot retains compatibility routes, never determines the current release.
  const overlay = async (relative) => {
    const source = path.join(built, relative);
    const stat = await fs.lstat(source);
    if (stat.isSymbolicLink()) throw Error("Site symlinks are not allowed");
    if (stat.isDirectory()) {
      await fs.mkdir(path.join(output, relative), { recursive: true });
      for (const name of await fs.readdir(source))
        await overlay(path.join(relative, name));
    } else await fs.copyFile(source, path.join(output, relative));
  };
  for (const name of await fs.readdir(built)) await overlay(name);
  await fs.copyFile(
    path.join(built, "tuzi-switch.html"),
    path.join(output, "index.html"),
  );
  // Validate the entry page's referenced local bundles before deploying.
  const html = await fs.readFile(path.join(output, "index.html"), "utf8");
  const bundles = [
    ...html.matchAll(/(?:src|href)="\.\/(assets\/[^"?]+)"/g),
  ].map((m) => m[1]);
  if (bundles.length < 2 || bundles.some((name) => name.includes("..")))
    throw Error("Invalid download-page bundles");
  for (const file of bundles) await fs.access(path.join(output, file));
  const metadata = JSON.parse(
    await fs.readFile(path.join(output, "release.json"), "utf8"),
  );
  const feed = JSON.parse(
    await fs.readFile(path.join(output, "update-release.json"), "utf8"),
  );
  if (metadata.tag !== feed.tag_name)
    throw Error("Download page and update feed versions differ");
  return files;
}
if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  if (process.argv.length !== 4)
    throw Error(
      "Usage: node scripts/prepare-update-site.mjs <new-output-directory> <built-site-directory>",
    );
  await prepareUpdateSite(
    root,
    path.resolve(process.argv[2]),
    path.resolve(process.argv[3]),
  );
}
