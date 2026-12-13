import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { measureStartup, checkStartup } from "./check-desktop-startup.mjs";

function fixture(t) {
  const root = mkdtempSync(path.join(tmpdir(), "tuzi-startup-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(path.join(root, "assets"));
  writeFileSync(
    path.join(root, "index.html"),
    '<script src="./assets/main.js"></script><link href="./assets/main.css">',
  );
  for (const [file, content] of Object.entries({
    "main.js": 'import "./shared.js"; import("./not-included.js");',
    "shared.js": 'export * from "./main.js";',
    "main.css": "body{}",
    "creative-a.js": 'import "./shared.js";',
    "creative-workspace-a.css": "div{}",
    "app-a.js": 'export * from "./canvas.js";',
    "canvas.js": "export const value=42;",
    "EcommerceWorkbench-a.js": 'import "./shared.js";',
    "IdPhotoWorkbench-a.js": 'import "./shared.js";',
    "CreativeSettings-a.js": "export {};",
  }))
    writeFileSync(path.join(root, "assets", file), content);
  return root;
}
test("deduplicates cycles and shared dependencies without following dynamic imports", (t) => {
  const r = measureStartup(fixture(t));
  assert.equal(r.shell.files, 3);
  assert.equal(r.projects.files, 5);
  assert.equal(r.canvas.files, 7);
  for (const key of ["commerce", "photo", "settings"])
    assert.equal(r[key].files, 6);
  assert.ok(r.canvas.raw > r.projects.raw);
  assert.ok(r.canvas.gzip > r.projects.gzip);
  checkStartup(r);
});
test("rejects missing static imports or ambiguous entry chunks", (t) => {
  const root = fixture(t);
  writeFileSync(path.join(root, "assets", "main.js"), 'import "./missing.js";');
  assert.throws(() => measureStartup(root), /missing.js/);
  writeFileSync(path.join(root, "assets", "app-other.js"), "export {};");
  assert.throws(() => measureStartup(root), /Expected one chunk/);
});
test("checks both byte limits and missing measurements", () => {
  const limits = { photo: [100, 40] };
  for (const photo of [
    undefined,
    {},
    { raw: 101, gzip: 30 },
    { raw: 90, gzip: 41 },
  ]) {
    assert.throws(() => checkStartup({ photo }, limits), /photo/);
  }
  checkStartup({ photo: { raw: 100, gzip: 40 } }, limits);
});
