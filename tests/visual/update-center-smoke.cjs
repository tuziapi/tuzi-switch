// Isolated Chromium with synthetic IPC. Never touches a running installation.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const out = process.env.UPDATE_QA_OUTPUT || "/tmp/tuzi-update-center";
const base = process.env.UPDATE_QA_URL || "http://127.0.0.1:5264";
(async () => {
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({
    headless: true,
    executablePath:
      process.env.CHROME_PATH ||
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  });
  try {
    for (const width of [860, 420]) {
      const page = await browser.newPage({ viewport: { width, height: 760 } });
      page.setDefaultTimeout(9000);
      const errors = [];
      page.on("pageerror", (error) => {
        errors.push(error.message);
        console.error(error.message);
      });
      await page.route("**/*", (r) => {
        if (new URL(r.request().url()).hostname === "127.0.0.1")
          return r.continue();
        errors.push("Unexpected external request");
        return r.abort();
      });
      const button = (scope, name) =>
        scope.getByRole("button", { name, exact: true });
      try {
        await page.goto(
          base +
            "/official-inapp-update.html?center=1&theme=" +
            (width < 600 ? "dark" : "light"),
        );
        const main = page.locator("main");
        await button(main, "忽略此版本提醒").click();
        await button(main, "恢复此版本提醒").click();
        await main.getByRole("combobox").selectOption("manual");
        await button(main, "查看版本历程").click();
        const dialog = page.getByRole("dialog");
        await dialog.waitFor();
        await page.keyboard.press("Escape");
        await dialog.waitFor({ state: "hidden" });
        await button(main, "查看更新").click();
        await button(dialog, "下载更新").click();
        await button(dialog, "后台下载").click();
        await button(main, "重启并更新").waitFor();
        await main.getByText("更新已准备好").waitFor();
        const trace = await main.locator("output").innerText();
        assert.equal(trace, "下载开始 → 签名校验 → 校验通过");
        assert.equal(
          await page.evaluate(
            () => document.documentElement.scrollWidth > innerWidth,
          ),
          false,
        );
        await page.screenshot({ path: out + "/center-" + width + ".png" });
        await page.reload();
        await page.getByText("尚未检查更新").waitFor();
        assert.equal(await main.getByRole("combobox").inputValue(), "manual");
        await button(main, "检查更新").click();
        await dialog.getByText(/合成正式更新/).waitFor();
        // A failed package may have been superseded. Checking for a new
        // version must not silently retry the download or start installation.
        await page.goto(
          base +
            "/official-inapp-update.html?center=1&scenario=signature&superseded=1",
        );
        await button(main, "检查更新").click();
        await button(dialog, "下载更新").click();
        await dialog.getByRole("alert").waitFor();
        await button(dialog, "稍后").click();
        await button(main, "重新检查更新").click();
        await button(main, "忽略此版本提醒").waitFor();
        assert.equal(
          await main.locator("output").innerText(),
          "下载开始 → 签名校验",
        );
        await button(main, "查看更新").click();
        await dialog
          .getByText(/1\.5\.8/)
          .first()
          .waitFor();
        await button(dialog, "下载更新").waitFor();
        assert.equal(await dialog.getByRole("alert").count(), 0);
        assert.deepEqual(errors, []);
        console.log("passed", width, trace);
      } catch (e) {
        console.error(await page.locator("body").innerText());
        await page.screenshot({ path: out + "/failed-" + width + ".png" });
        throw e;
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
