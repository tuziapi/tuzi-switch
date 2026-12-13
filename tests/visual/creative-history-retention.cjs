// Fresh Chromium context and local IPC mocks only. Run with the ui04 Vite fixture.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const assert = require("node:assert/strict");
const base = process.env.CREATIVE_QA_BASE_URL || "http://127.0.0.1:5197";
assert.equal(new URL(base).hostname, "127.0.0.1");
(async () => {
  const browser = await chromium.launch({
    executablePath:
      process.env.CHROME_PATH ||
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1360, height: 900 },
    });
    const cdp = await page.context().newCDPSession(page);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(12000);
    await page.route("**/*", (route) =>
      new URL(route.request().url()).origin === base
        ? route.continue()
        : route.abort(),
    );
    await page.addInitScript(() => {
      const create = URL.createObjectURL.bind(URL),
        revoke = URL.revokeObjectURL.bind(URL);
      const active = new Set();
      URL.createObjectURL = (blob) => {
        const url = create(blob);
        if (blob.type.startsWith("image/")) active.add(url);
        return url;
      };
      URL.revokeObjectURL = (url) => {
        active.delete(url);
        revoke(url);
      };
      window.activeImages = () => active.size;
    });
    await page.goto(base + "/ui04.html?canvas=1&page=creative&media-qa=1");
    const button = (name) => page.getByRole("button", { name, exact: true });
    await button("新建项目").waitFor();
    await page.evaluate(async () => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 256;
      const image = await new Promise((resolve) => canvas.toBlob(resolve));
      for (const [name, store, tool] of [
        ["tuzi-id-photo", "jobs_v1", "id-photo"],
        ["tuzi-ecommerce", "batches_v1", "product-set"],
      ]) {
        const db = await new Promise((resolve, reject) => {
          const open = indexedDB.open(name);
          open.onupgradeneeded = () => open.result.createObjectStore(store);
          open.onsuccess = () => resolve(open.result);
          open.onerror = () => reject(open.error);
        });
        const tx = db.transaction(store, "readwrite");
        for (let i = 0; i < 180; i++) {
          const id = "synthetic-" + i;
          tx.objectStore(store).put(
            {
              version: 1,
              id,
              tool,
              title: id,
              createdAt: 1000 + i,
              owner: "synthetic-user",
              references: [],
              modelRef: { modelId: "synthetic", profileId: null },
              size: "256x256",
              items: [
                {
                  id,
                  label: id,
                  prompt: "synthetic",
                  image,
                  attempts: [],
                  status: "complete",
                },
              ],
            },
            "batch:" + id,
          );
        }
        await new Promise((resolve, reject) => {
          tx.oncomplete = resolve;
          tx.onabort = () => reject(tx.error);
        });
        db.close();
      }
    });
    const samples = [];
    const openHistory = async (name, label, more) => {
      await button(name).click();
      const selector =
        'select[aria-label="' + label + '"] option:not([disabled])';
      const waitCount = (count) =>
        page.waitForFunction(
          ([selector, n]) => document.querySelectorAll(selector).length === n,
          [selector, count],
        );
      await waitCount(24);
      await page.waitForFunction(() => !window.__drawnixBoard);
      for (let count = 48; count < 204; count += 24) {
        await button(more).click();
        await waitCount(Math.min(count, 180));
      }
      const ids = await page
        .locator(selector)
        .evaluateAll((nodes) => nodes.map((n) => n.value));
      assert.equal(new Set(ids).size, 180);
      assert.equal(ids[179], "synthetic-0");
    };
    await button("新建项目").click();
    await page.locator(".plait-board-container").first().waitFor();
    if (await button("不再提示").isVisible()) await button("不再提示").click();
    const rounds = Number(process.env.CREATIVE_QA_ROUNDS || 10);
    assert.ok(Number.isInteger(rounds) && rounds >= 2);
    for (let i = 0; i < rounds; i++) {
      await openHistory("电商生图", "生成记录", "加载更早的图片记录");
      await openHistory("证件照", "切换制作记录", "加载更早的制作记录");
      await page.locator(".idp-history-thumb img").first().waitFor();
      await button("自由画布").click();
      await page.locator(".plait-board-container").first().waitFor();
      await page.waitForFunction(() => window.activeImages() === 0);
      await page.waitForFunction(() => !!window.__drawnixBoard);
      await cdp.send("Runtime.discardConsoleEntries");
      await cdp.send("HeapProfiler.collectGarbage");
      const counters = await cdp.send("Memory.getDOMCounters");
      const { usedSize } = await cdp.send("Runtime.getHeapUsage");
      samples.push({
        heapBytes: usedSize,
        totalNodes: counters.nodes,
        listeners: counters.jsEventListeners,
        ...(await page.evaluate(() => ({
          nodes: document.querySelectorAll("*").length,
          imageUrls: window.activeImages(),
        }))),
      });
      console.log(i + 1, samples[i]);
    }
    // Detached nodes do not appear in querySelectorAll. Compare median CDP
    // samples to allow transient overlays and deferred UI initialization.
    if (rounds >= 10) {
      const median = (rows, key) =>
        rows.map((row) => row[key]).sort((a, b) => a - b)[2];
      for (const [key, margin] of [
        ["totalNodes", 300],
        ["listeners", 500],
      ]) {
        const growth =
          median(samples.slice(-5), key) - median(samples.slice(0, 5), key);
        assert.ok(growth <= margin, key + " grew by " + growth);
      }
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
