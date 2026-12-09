// Real host startup + catalog storage, synthetic native transport; external requests blocked.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const pw = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const engine = process.env.CREATIVE_QA_BROWSER || "chromium";
const base = process.env.CREATIVE_QA_BASE_URL || "http://127.0.0.1:5197";
const out = process.env.CREATIVE_QA_OUTPUT || "/tmp/opentu1209-ui";
fs.mkdirSync(out, { recursive: true });
(async () => {
  const browser = await pw[engine].launch({
    headless: true,
    ...(engine === "chromium"
      ? {
          executablePath:
            "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        }
      : {}),
  });
  const results = [];
  try {
    for (const mode of ["manual", "account"]) {
      const context = await browser.newContext({
        viewport: { width: 1360, height: 900 },
      });
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await context.route("**/*", (route) => {
        const url = new URL(route.request().url());
        return url.hostname === "127.0.0.1" ||
          /^(data|blob):$/.test(url.protocol)
          ? route.continue()
          : route.abort();
      });
      await page.addInitScript(
        ({ mode }) => {
          const ids = [
            "gemini-nano-banana-3",
            "flux-3.1-image",
            "wan2.7-image",
            "wan2.7-image-pro",
          ];
          let fixture;
          Object.defineProperty(window, "__creativeRequestFixture", {
            configurable: true,
            get: () => fixture,
            set: (value) => {
              fixture = value;
              value.responses["GET /v1/models"] = {
                body: {
                  data: ["gpt-image-2", "gpt-image-2.5", ...ids].map((id) => ({
                    id,
                    supported_endpoint_types: [
                      "image-generation",
                      "image-edit",
                    ],
                  })),
                },
              };
            },
          });
          if (localStorage.getItem("drawnix_settings")) return;
          const model = (id) => ({
            id,
            label: id,
            type: "image",
            vendor: "GPT",
          });
          const key =
            mode === "account"
              ? "tuzi-account:tuzi-account-synthetic"
              : "SYNTHETIC-ONLY-NO-REAL-KEY";
          const baseUrl =
            mode === "account"
              ? "https://api.tu-zi.com/v1"
              : "https://creative.synthetic.invalid/v1";
          localStorage.setItem(
            "drawnix_settings",
            JSON.stringify({
              gemini: { apiKey: key, baseUrl, imageModelName: "gpt-image-2" },
              providerProfiles: [
                {
                  id: "legacy-default",
                  name: "Synthetic upgrade",
                  baseUrl,
                  apiKey: key,
                  enabled: true,
                  providerType: "openai-compatible",
                  authType: "bearer",
                  capabilities: {
                    supportsModelsEndpoint: true,
                    supportsImage: true,
                  },
                  imageApiCompatibility: "openai-gpt-image",
                },
              ],
              providerCatalogs: [
                {
                  profileId: "legacy-default",
                  discoveredAt: 1,
                  discoveredModels: [
                    model("gpt-image-2"),
                    model("gpt-image-2.5"),
                    { ...model("user-custom"), tags: ["manual"] },
                  ],
                  selectedModelIds: ["gpt-image-2", "user-custom"],
                },
              ],
              migrations: {
                compatibilityDefaultModelsV2: true,
                legacyDefaultImageModelV1: true,
                legacyDefaultImageApiCompatibilityV1: true,
                independentManualProvidersV1: true,
              },
            }),
          );
        },
        { mode },
      );
      try {
        await page.goto(`${base}/ui04.html?canvas=1&page=account&media-qa=1`);
        await page.waitForFunction(
          () =>
            JSON.parse(
              localStorage.getItem("tuzi-creative-model-refresh-v1") || "{}",
            )["legacy-default"],
          null,
          { timeout: 30000 },
        );
        assert.equal(await page.locator(".plait-board-container").count(), 0);
        assert.equal(await page.getByTestId("settings-dialog").count(), 0);
        const check = async () =>
          page.evaluate(() => {
            const settings = JSON.parse(
              localStorage.getItem("drawnix_settings"),
            );
            const catalog = settings.providerCatalogs.find(
              (item) => item.profileId === "legacy-default",
            );
            return {
              selected: catalog.selectedModelIds,
              models: catalog.discoveredModels.map((item) => item.id),
              current: settings.gemini.imageModelName,
              requests: window.__creativeRequestFixture.requests,
            };
          });
        const state = await check();
        assert.deepEqual(
          [...state.selected].sort(),
          [
            "gpt-image-2",
            "gemini-nano-banana-3",
            "flux-3.1-image",
            "wan2.7-image",
            "wan2.7-image-pro",
            "user-custom",
          ].sort(),
        );
        assert(state.models.includes("gpt-image-2.5"));
        assert.equal(state.current, "gpt-image-2");
        assert.equal(
          state.requests.filter((r) => r.path === "/v1/models").length,
          1,
        );
        assert.equal(
          state.requests.filter((r) => r.method === "POST").length,
          0,
        );
        await page.screenshot({ path: `${out}/${mode}-background.png` });
        await page.reload();
        await page.waitForTimeout(3500);
        assert.equal(
          (await check()).requests.filter((r) => r.path === "/v1/models")
            .length,
          0,
        );
        await page.goto(`${base}/ui04.html?canvas=1&page=creative&media-qa=1`);
        await page
          .getByRole("button", { name: "创作配置", exact: true })
          .click();
        await page.getByTestId("settings-dialog").waitFor();
        await page.waitForTimeout(500);
        assert.equal(
          (await check()).requests.filter((r) => r.path === "/v1/models")
            .length,
          0,
        );
        await page
          .getByTestId("settings-dialog")
          .getByRole("button", { name: "关闭", exact: true })
          .click();
        await page
          .getByRole("button", { name: "电商生图", exact: true })
          .click();
        const settingsDisclosure = page.locator(".ec-creation-settings");
        if (await settingsDisclosure.count()) {
          if (!(await settingsDisclosure.evaluate((element) => element.open))) {
            await settingsDisclosure.locator("summary").click();
          }
        }
        const selectModel = async (id, label = "生成模型") => {
          const select = page.getByLabel(label, { exact: true });
          await select.waitFor();
          const value = await select
            .locator("option")
            .evaluateAll(
              (options, id) =>
                options.find((option) => option.value.includes(id))?.value,
              id,
            );
          assert(value, `missing model option: ${id}`);
          await select.selectOption(value);
          if (label === "生成模型" && (await settingsDisclosure.count())) {
            if (
              !(await settingsDisclosure.evaluate((element) => element.open))
            ) {
              await settingsDisclosure.locator("summary").click();
            }
          }
        };
        const optionValues = async (label) =>
          page
            .getByLabel(label, { exact: true })
            .locator("option")
            .evaluateAll((options) => options.map((option) => option.value));
        await selectModel("gemini-nano-banana-3");
        assert.deepEqual(await optionValues("分辨率"), [
          "1K",
          "2K",
          "4K",
          "8K",
        ]);
        await page.getByLabel("分辨率", { exact: true }).selectOption("8K");
        await page.screenshot({ path: `${out}/${mode}-nano-banana-8k.png` });
        await selectModel("flux-3.1-image");
        assert((await optionValues("图片分辨率")).includes("4k"));
        assert((await optionValues("图片格式")).includes("png"));
        assert((await optionValues("图片比例")).length > 2);
        await page.screenshot({ path: `${out}/${mode}-flux-31.png` });
        await selectModel("gemini-nano-banana-3");
        assert.equal(
          await page.getByLabel("分辨率", { exact: true }).inputValue(),
          "8K",
        );
        await selectModel("wan2.7-image-pro");
        assert((await optionValues("输出尺寸")).includes("4K"));
        await page.getByLabel("输出尺寸", { exact: true }).selectOption("4K");
        await page
          .getByLabel("选择商品原图文件", { exact: true })
          .setInputFiles({
            name: "synthetic-reference.png",
            mimeType: "image/png",
            buffer: Buffer.from(
              "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a7JkAAAAASUVORK5CYII=",
              "base64",
            ),
          });
        await page.waitForFunction(() => {
          const select = document.querySelector(
            'select[aria-label="输出尺寸"]',
          );
          return (
            select &&
            ![...select.options].some((option) => option.value === "4K")
          );
        });
        assert.equal(
          await page.getByLabel("输出尺寸", { exact: true }).inputValue(),
          "2K",
        );
        await page.screenshot({ path: `${out}/${mode}-wan-pro-reference.png` });
        await page.getByRole("button", { name: "证件照", exact: true }).click();
        await selectModel("gemini-nano-banana-3", "证件照生成模型");
        await page.locator(".idp-model-details summary").click();
        await page.waitForFunction(() =>
          [...document.querySelectorAll(".idp-model-details option")].some(
            (option) => option.value === "8K",
          ),
        );
        assert(
          (
            await page
              .locator(".idp-model-details label")
              .filter({ hasText: "分辨率" })
              .locator("select")
              .locator("option")
              .evaluateAll((options) => options.map((option) => option.value))
          ).includes("8K"),
        );
        await page.screenshot({
          path: `${out}/${mode}-id-photo-nano-banana.png`,
        });
        assert.equal(
          (await check()).requests.filter(
            (request) => request.method === "POST",
          ).length,
          0,
        );
        assert.deepEqual(errors, []);
        results.push({
          mode,
          passed: true,
          selected: state.selected,
          startupModelRequests: 1,
          restartModelRequests: 0,
          generated: 0,
          parameterControls: [
            "nano-banana-8k",
            "flux-31",
            "wan-pro-reference-4k-guard",
            "id-photo-nano-banana",
          ],
          errors,
        });
      } catch (error) {
        await page.screenshot({ path: `${out}/${mode}-failure.png` });
        console.error(
          await page.locator("select").evaluateAll((items) =>
            items.map((item) => ({
              label: item.getAttribute("aria-label"),
              value: item.value,
              options: [...item.options].map((option) => option.value),
            })),
          ),
        );
        console.error(
          mode,
          errors,
          await page.evaluate(() => window.__creativeRequestFixture?.requests),
        );
        throw error;
      } finally {
        await context.close();
      }
    }
    fs.writeFileSync(
      `${out}/results-${engine}.json`,
      JSON.stringify(results, null, 2),
    );
    console.log(JSON.stringify(results));
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
