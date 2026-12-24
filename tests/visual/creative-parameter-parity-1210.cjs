// Real host and built creative components, synthetic credentials, no external requests.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const fixture = require("../../packages/creative-workspace/tests/opentu-web-parameters-485876c1.json");
const out = process.env.CREATIVE_QA_OUTPUT || "/tmp/opentu-parity-panels";
const base = process.env.CREATIVE_QA_BASE_URL || "http://127.0.0.1:5197";
const modelLabels = {
  "gpt-image-2.6": "GPT Image 2.6",
  "gpt-image-2.6-flare": "GPT Image 2.6 Flare",
  "gpt-image-2.6-sunburst": "GPT Image 2.6 Sunburst",
  "doubao-seedream-5-5-261028": "Seedream 5.5",
  "doubao-seedream-5-0-flash-260915": "Seedream Flash",
  "gemini-nano-banana-3": "Nano Banana 3",
  "flux-3.1-image": "FLUX 3.1",
  happywan: "HappyWan",
  "happywan-prime": "HappyWan Prime",
};
fs.mkdirSync(out, { recursive: true });
const ids = [
  "gpt-image-2.6-1k",
  "gpt-image-2.6",
  "gpt-image-2.6-flare",
  "gpt-image-2.6-sunburst",
  "doubao-seedream-5-5-261028",
  "doubao-seedream-5-0-flash-260915",
  "gemini-nano-banana-3",
  "flux-3.1-image",
  "happywan",
  "happywan-prime",
];
(async () => {
  const browser = await chromium.launch({
    headless: true,
    executablePath:
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  });
  const results = [];
  try {
    for (const mode of ["manual", "account"]) {
      const context = await browser.newContext({
        viewport: { width: 1360, height: 900 },
      });
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await context.route("**/*", (route) => {
        const url = new URL(route.request().url());
        return url.hostname === "127.0.0.1" ||
          ["data:", "blob:"].includes(url.protocol)
          ? route.continue()
          : route.abort();
      });
      await page.addInitScript(
        ({ mode, models }) => {
          let requests;
          Object.defineProperty(window, "__creativeRequestFixture", {
            configurable: true,
            get: () => requests,
            set: (value) => {
              requests = value;
              value.responses["GET /v1/models"] = {
                body: {
                  data: models.map((m) => ({
                    id: m.id,
                    supported_endpoint_types: [
                      m.type === "video" ? "openai-video" : "image-generation",
                    ],
                  })),
                },
              };
            },
          });
          if (localStorage.getItem("drawnix_settings")) return;
          const apiKey =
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
              gemini: {
                apiKey,
                baseUrl,
                imageModelName: "gpt-image-2.6-1k",
                videoModelName: "happywan",
              },
              providerProfiles: [
                {
                  id: "legacy-default",
                  name: "Synthetic parity",
                  baseUrl,
                  apiKey,
                  enabled: true,
                  providerType: "openai-compatible",
                  authType: "bearer",
                  capabilities: {
                    supportsModelsEndpoint: true,
                    supportsImage: true,
                    supportsVideo: true,
                  },
                  imageApiCompatibility: "openai-gpt-image",
                },
              ],
              providerCatalogs: [
                {
                  profileId: "legacy-default",
                  discoveredAt: Date.now(),
                  discoveredModels: models.map((m) => ({
                    id: m.id,
                    label: m.id,
                    type: m.type,
                    vendor: "GPT",
                    supportedEndpointTypes: [
                      m.type === "video" ? "openai-video" : "image-generation",
                    ],
                  })),
                  selectedModelIds: models.map((m) => m.id),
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
          localStorage.setItem(
            "tuzi-creative-model-refresh-v1",
            JSON.stringify({ "legacy-default": Date.now() }),
          );
        },
        { mode, models: fixture.models.filter((m) => ids.includes(m.id)) },
      );
      try {
        await page.goto(`${base}/ui04.html?canvas=1&page=creative&media-qa=1`);
        await page
          .getByRole("button", { name: "新建项目", exact: true })
          .click();
        await page.locator(".plait-board-container").waitFor();
        const intro = page.getByText("不再提示", { exact: true });
        if (await intro.isVisible()) await intro.click();
        let type = "image";
        for (const id of ids) {
          console.log(`Checking ${mode}/${id}`);
          const model = fixture.models.find((m) => m.id === id);
          if (model.type !== type) {
            await page.locator(".generation-type-dropdown__trigger").click();
            await page
              .locator(".generation-type-dropdown__item")
              .filter({ hasText: "视频" })
              .click();
            type = model.type;
          }
          await page.locator(".model-dropdown__trigger").click();
          await page.locator(".model-dropdown__search-input").fill(id);
          await page
            .locator(".model-dropdown__item")
            .filter({
              has: page
                .locator(".model-dropdown__item-label")
                .filter({
                  hasText: new RegExp(
                    `^(${[id, modelLabels[id] || id].map((value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})$`,
                  ),
                }),
            })
            .click();
          await page.locator(".parameters-dropdown__trigger").click();
          const menu = page.locator(".parameters-dropdown__menu");
          await menu.waitFor();
          await page.waitForTimeout(350);
          const labels = await menu
            .locator(".parameters-dropdown__section-title")
            .allTextContents();
          if (id === "gemini-nano-banana-3") {
            for (const label of ["背景", "操作"]) {
              assert.equal(labels.includes(label), mode === "account", mode + " " + label);
            }
            if (mode === "account") {
              const choose = async (name) => {
                await menu.getByRole("button", { name, exact: true }).click();
                await page.waitForTimeout(250);
                if (!(await menu.isVisible())) await page.locator(".parameters-dropdown__trigger").click();
              };
              await choose("放大");
              const selected = menu.locator(".parameters-dropdown__option--selected");
              await selected.filter({ hasText: "2K" }).waitFor({ timeout: 3000 });
              await selected.filter({ hasText: "放大" }).waitFor({ timeout: 3000 });
              await choose("1K");
              assert.equal(await selected.filter({ hasText: "放大" }).count(), 0);
            }
          }
          // Conditional GPT controls are checked by dedicated component tests; all ordinary fields must render.
          const expected = model.params.filter(
            (p) => !p.advanced && !["frame_count", "svg_model"].includes(p.id),
          );
          for (const param of expected)
            assert(
              labels.includes(param.label),
              `${mode}/${id}: missing ${param.label}`,
            );
          const box = await menu.boundingBox();
          assert(
            box.width <= 322 &&
              box.x >= 0 &&
              box.y >= 0 &&
              box.x + box.width <= 1360,
            `${id}: menu overflow`,
          );
          const sections = await menu
            .locator(".parameters-dropdown__section")
            .evaluateAll((nodes) =>
              nodes.map((n) => ({
                x: n.getBoundingClientRect().x,
                y: n.getBoundingClientRect().y,
              })),
            );
          for (let i = 1; i < sections.length; i++)
            assert(
              sections[i].y > sections[i - 1].y &&
                Math.abs(sections[i].x - sections[0].x) < 2,
              `${id}: nonvertical sections`,
            );
          await page.screenshot({ path: `${out}/${mode}-${id}.png` });
          const advanced = menu.getByRole("switch", { name: "高级功能" });
          if (await advanced.count()) {
            const advancedParam = model.params.find(
              (p) =>
                p.advanced &&
                !["output_compression", "frame_count", "svg_model"].includes(
                  p.id,
                ),
            );
            if (advancedParam && !labels.includes(advancedParam.label))
              await advanced.click();
            const allLabels = await menu
              .locator(".parameters-dropdown__section-title")
              .allTextContents();
            for (const p of model.params.filter(
              (p) =>
                p.advanced &&
                !["output_compression", "frame_count", "svg_model"].includes(
                  p.id,
                ),
            ))
              assert(
                allLabels.includes(p.label),
                `${id}: missing advanced ${p.label}`,
              );
          }
          results.push({
            mode,
            id,
            labels,
            width: box.width,
            layout: "vertical",
          });
          await page.locator(".parameters-dropdown__trigger").click();
          await menu.waitFor({ state: "hidden" });
        }
        assert.deepEqual(errors, []);
        assert.equal(
          await page.evaluate(
            () =>
              window.__creativeRequestFixture.requests.filter(
                (r) => r.method === "POST",
              ).length,
          ),
          0,
        );
      } catch (error) {
        await page.screenshot({ path: `${out}/${mode}-failure.png` });
        fs.writeFileSync(
          `${out}/${mode}-failure.txt`,
          await page.locator("body").innerText(),
        );
        throw error;
      } finally {
        await context.close();
      }
    }
    fs.writeFileSync(
      `${out}/report.json`,
      JSON.stringify(
        { source: fixture.commit, results, paidCalls: 0 },
        null,
        2,
      ),
    );
    console.log(
      JSON.stringify({
        checks: results.length,
        pageErrors: 0,
        paidCalls: 0,
        output: out,
      }),
    );
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
