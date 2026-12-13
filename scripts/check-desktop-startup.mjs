// Desktop adaptation of OpenTu #350. Measure the static JS/CSS graph of each
// route without launching the client, executing chunks or fetching resources.
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// Local regression thresholds, about 5% above the stage 4 production build.
// These are cumulative static bytes, not timings or WebView memory limits.
const budgets = {
  shell: [2270000, 690000],
  projects: [5660000, 1491000],
  canvas: [5700000, 1506000],
  commerce: [5830000, 1551000],
  photo: [5740000, 1521000],
  settings: [6500000, 1852000],
};

export function measureStartup(directory) {
  const html = readFileSync(path.join(directory, "index.html"), "utf8");
  const files = readdirSync(path.join(directory, "assets"));
  function entry(pattern) {
    const matches = files.filter((name) => pattern.test(name));
    if (matches.length !== 1) throw Error("Expected one chunk for " + pattern);
    return "assets/" + matches[0];
  }
  const roots = [
    ...html.matchAll(/(?:href|src)="\.\/(assets\/[^"]+\.(?:js|css))"/g),
  ].map((match) => match[1]);
  if (!roots.some((file) => file.endsWith(".js")))
    throw Error("Missing JS entry");
  const project = [
    ...roots,
    entry(/^creative-.*\.js$/),
    entry(/^creative-workspace-.*\.css$/),
  ];
  const routes = {
    shell: roots,
    projects: project,
    canvas: [...project, entry(/^app-.*\.js$/)],
    commerce: [...project, entry(/^EcommerceWorkbench-.*\.js$/)],
    photo: [...project, entry(/^IdPhotoWorkbench-.*\.js$/)],
    settings: [...project, entry(/^CreativeSettings-.*\.js$/)],
  };
  const cache = new Map();
  function read(file) {
    if (cache.has(file)) return cache.get(file);
    if (!file.startsWith("assets/") || path.posix.normalize(file) !== file)
      throw Error("Invalid asset " + file);
    const bytes = readFileSync(path.join(directory, file));
    const dependencies = [];
    if (file.endsWith(".js")) {
      const ast = ts.createSourceFile(
        file,
        bytes.toString("utf8"),
        ts.ScriptTarget.Latest,
        false,
        ts.ScriptKind.JS,
      );
      for (const stmt of ast.statements) {
        if (
          !(ts.isImportDeclaration(stmt) || ts.isExportDeclaration(stmt)) ||
          !stmt.moduleSpecifier
        )
          continue;
        const target = stmt.moduleSpecifier.text;
        if (!target.startsWith("."))
          throw Error("Unexpected external module " + target);
        dependencies.push(path.posix.join(path.posix.dirname(file), target));
      }
    }
    const asset = {
      raw: bytes.length,
      gzip: gzipSync(bytes).length,
      dependencies,
    };
    cache.set(file, asset);
    return asset;
  }
  return Object.fromEntries(
    Object.entries(routes).map(([name, start]) => {
      const seen = new Set(start);
      let raw = 0,
        gzip = 0;
      for (const file of seen) {
        const asset = read(file);
        raw += asset.raw;
        gzip += asset.gzip;
        for (const dependency of asset.dependencies) seen.add(dependency);
      }
      return [name, { files: seen.size, raw, gzip }];
    }),
  );
}

export function checkStartup(report, limits = budgets) {
  for (const [route, [raw, gzip]] of Object.entries(limits)) {
    const size = report[route];
    if (
      !size ||
      !Number.isFinite(size.raw) ||
      !Number.isFinite(size.gzip) ||
      size.raw > raw ||
      size.gzip > gzip
    )
      throw Error("Startup budget exceeded for " + route);
  }
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const report = measureStartup(process.argv[2] || "dist");
  console.table(report);
  checkStartup(report);
}
