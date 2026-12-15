// Synthetic browser profile. Never use credentials or contact a provider.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const assert = require("node:assert/strict");
const base = process.env.CREATIVE_QA_BASE_URL || "http://127.0.0.1:5197";
(async () => {
  const browser = await chromium.launch({
    headless: true,
    executablePath:
      process.env.CHROME_PATH ||
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1200, height: 800 },
    });
    const errors = [];
    page.setDefaultTimeout(10000);
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("**/*", (route) =>
      new URL(route.request().url()).origin === base
        ? route.continue()
        : route.abort(),
    );
    await page.goto(base + "/ui04.html?canvas=1&page=creative&media-qa=1");
    const button = (name) => page.getByRole("button", { name, exact: true });
    const toggle = page.getByRole("switch", { name: "精简模型列表" });
    const read = () =>
      JSON.parse(localStorage.getItem("drawnix_settings") || "{}");
    for (const checked of [true, false]) {
      await button("创作配置").click();
      await button("模型显示").click();
      await toggle.waitFor();
      assert.equal(
        await toggle.evaluate((el) => el.classList.contains("t-is-checked")),
        !checked,
      );
      const before = await page.evaluate(read);
      await toggle.click();
      await page.waitForFunction(
        (value) =>
          JSON.parse(localStorage.getItem("drawnix_settings") || "{}")
            .modelVisibility?.hideConfiguredModels === value,
        checked,
      );
      const after = await page.evaluate(read);
      if (before.invocationPresets)
        assert.deepEqual(after.invocationPresets, before.invocationPresets);
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth > innerWidth,
        ),
        false,
      );
      await page.setViewportSize({ width: 900, height: 650 });
      await page.reload();
    }
    await button("创作配置").click();
    await button("模型显示").click();
    await toggle.waitFor();
    assert.equal(
      await toggle.evaluate((el) => el.classList.contains("t-is-checked")),
      false,
    );
    assert.deepEqual(errors, []);
    console.log(
      "Model visibility persisted across two reloads at 1200 and 900px.",
    );
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
