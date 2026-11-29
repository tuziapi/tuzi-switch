// Real CSP, browser image decoder, IndexedDB and ecommerce executor; synthetic HTTP only.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { createServer } from "vite";
const require = createRequire(import.meta.url);
const playwright = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const png = process.env.IMAGE_QA_PNG
  ? fs.readFileSync(process.env.IMAGE_QA_PNG)
  : Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAIAAAAlC+aJAAAAXklEQVR4nO3QMQ0AMAwDwbAogdIqyOIokcIIhgzeTvrdOtffJ9q6L1oBAAAAAAAAAAAAAAAAAAAAAAAAAAAAAIwB6YH0QQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA4xqp5OFaPsrjbQAAAABJRU5ErkJggg==",
      "base64",
    );
const output =
  process.env.IMAGE_QA_OUTPUT ||
  fs.mkdtempSync(path.join(os.tmpdir(), "image-delivery-"));
fs.mkdirSync(output, { recursive: true });
const csp = JSON.parse(fs.readFileSync("src-tauri/tauri.conf.json", "utf8")).app
  .security.csp;
const fixtureMiddleware = (req, res, next) => {
  if (req.url === "/__qa/redirect") {
    res.writeHead(302, { Location: "/__qa/image" });
    res.end();
  } else if (req.url === "/__qa/image") {
    res.writeHead(200, { "Content-Type": "application/octet-stream" });
    res.end(png);
  } else if (req.url === "/__qa/expired") {
    res.writeHead(403, { "Content-Type": "text/html" });
    res.end("<html>expired synthetic link</html>");
  } else next();
};
const server = await createServer({
  configFile: "packages/creative-workspace/vite.config.ts",
  root: process.cwd(),
  base: "/",
  resolve: {
    alias: {
      "@": path.resolve("src"),
      localforage: require.resolve("localforage", {
        paths: [path.resolve("packages/creative-workspace")],
      }),
    },
  },
  optimizeDeps: { entries: ["tests/visual/image-delivery.html"] },
  plugins: [
    {
      name: "image-fixture",
      configureServer(server) {
        server.middlewares.use(fixtureMiddleware);
      },
    },
  ],
  server: {
    host: "127.0.0.1",
    port: 5208,
    strictPort: true,
    hmr: false,
    headers: { "Content-Security-Policy": csp },
  },
  logLevel: "error",
});
await server.listen();
const engine = process.env.CREATIVE_QA_BROWSER || "chromium";
const context = await playwright[engine].launchPersistentContext(
  fs.mkdtempSync(path.join(os.tmpdir(), "image-delivery-profile-")),
  {
    headless: true,
    viewport: { width: 1000, height: 800 },
    ...(engine === "chromium"
      ? {
          executablePath:
            "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        }
      : {}),
  },
);
const page = await context.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const base = "http://127.0.0.1:5208";
const report = { engine, cspUnchanged: true, checks: [] };
try {
  await page.goto(base + "/tests/visual/image-delivery.html");
  await page.waitForFunction(() => Boolean(window.mediaQA), { timeout: 60000 });
  const data = "data:image/png;base64," + png.toString("base64");
  assert.equal(
    await page.evaluate((data) => window.mediaQA.oldFetchFails(data), data),
    true,
    "Old data fetch must actually be blocked by desktop CSP",
  );
  report.checks.push({ kind: "old-path-csp-reproduction", passed: true });
  for (const [kind, url] of [
    ["base64", data],
    ["url", base + "/__qa/image"],
    ["redirect", base + "/__qa/redirect"],
  ]) {
    const result = await page.evaluate(
      ([url, id]) => window.mediaQA.recover(url, id),
      [url, kind],
    );
    assert.equal(
      result.status,
      "complete",
      JSON.stringify({ kind, ...result }),
    );
    assert.equal(result.sha256, createHash("sha256").update(png).digest("hex"));
    assert.equal(result.calls, kind === "base64" ? 0 : 1);
    report.checks.push({ kind, ...result });
  }
  const expired = await page.evaluate(
    (url) => window.mediaQA.recover(url, "expired"),
    base + "/__qa/expired",
  );
  assert.equal(expired.status, "unknown");
  assert.match(expired.error, /HTTP 403/);
  assert.equal(expired.calls, 1);
  report.checks.push({ kind: "expired-url", ...expired });
  await page.screenshot({
    path: path.join(output, "display.png"),
    fullPage: true,
  });
  await page.reload();
  await page.waitForFunction(() => Boolean(window.mediaQA));
  for (const kind of ["base64", "url", "redirect"]) {
    const result = await page.evaluate((id) => window.mediaQA.reload(id), kind);
    assert.equal(result.status, "complete");
    assert.equal(result.sha256, createHash("sha256").update(png).digest("hex"));
    report.checks.push({ kind: kind + "-reload", ...result });
  }
  assert.deepEqual(errors, []);
  report.passed = true;
} finally {
  fs.writeFileSync(
    path.join(output, "report.json"),
    JSON.stringify({ ...report, errors }, null, 2) + "\n",
  );
  await context.close();
  await server.close();
  console.log(JSON.stringify({ output, ...report }));
}
