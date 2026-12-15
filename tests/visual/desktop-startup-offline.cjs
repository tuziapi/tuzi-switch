// Run after build:renderer. Real production assets, synthetic IPC and no network.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const root = path.resolve(__dirname, "../../dist");
const origin = "http://127.0.0.1:5361";
const analytics = "https://umami.tu-zi.com/script.js";

async function run(browser, html, control) {
  const page = await browser.newPage({ serviceWorkers: "block" });
  let release;
  const held = new Promise((resolve) => (release = resolve));
  let requested = false;
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.href === analytics) {
      requested = true;
      await held;
      return route.fulfill({ contentType: "text/javascript", body: "" });
    }
    if (url.origin !== origin) return route.abort();
    if (url.pathname === "/")
      return route.fulfill({ contentType: "text/html", body: html });
    const asset = path.resolve(root, "." + url.pathname);
    if (!asset.startsWith(root + path.sep) || !fs.existsSync(asset))
      return route.abort();
    return route.fulfill({ path: asset });
  });
  await page.addInitScript(() => {
    localStorage.setItem("tuziswitch:update:schedule", "manual");
    window.__TAURI_INTERNALS__ = {
      metadata: {
        currentWindow: { label: "main" },
        currentWebview: { label: "main" },
      },
      transformCallback: () => 1,
      unregisterCallback: () => {},
      invoke: async (cmd) => {
        if (cmd === "get_init_error") window.qaBoot = true;
        if (cmd === "get_settings")
          return { language: "zh", firstRunNoticeConfirmed: true };
        if (cmd === "get_providers") return {};
        if (cmd === "check_env_conflicts") return [];
        return null;
      },
    };
  });
  try {
    await page.goto(origin, { waitUntil: "commit" });
    const ready = () =>
      page.waitForFunction(
        () => window.qaBoot && document.querySelector("#root button"),
        null,
        { timeout: 8000 },
      );
    if (control) {
      await page.waitForTimeout(1200);
      assert(requested);
      assert.equal(await page.evaluate(() => !!window.qaBoot), false);
      release();
      await ready();
    } else {
      await ready();
      assert(requested);
      release();
    }
    await page.waitForLoadState("load", { timeout: 8000 });
    console.log(
      control
        ? "defer control waited for analytics"
        : "desktop rendered controls before analytics responded",
    );
  } finally {
    release();
    await page.close();
  }
}
(async () => {
  const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
  const browser = await chromium.launch({
    executablePath:
      process.env.CHROME_PATH ||
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  });
  try {
    await run(
      browser,
      html.replace(/\basync(?=\s+src="https:\/\/umami\.)/, "defer"),
      true,
    );
    await run(browser, html, false);
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
