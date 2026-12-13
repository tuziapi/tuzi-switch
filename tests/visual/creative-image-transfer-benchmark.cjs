// Offline FileReader microbenchmark, excluding IPC, image decoding and native operations.
// Use the same pre-IPC conversions as the legacy and binary image actions.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
(async () => {
  const browser = await chromium.launch({
    headless: true,
    executablePath:
      process.env.CHROME_PATH ||
      (process.platform === "darwin"
        ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
        : undefined),
  });
  try {
    const page = await browser.newPage();
    await page.route("**/*", (r) => r.abort());
    console.log(browser.version());
    for (const size of [8, 32, 64]) {
      const results = await page.evaluate(async (size) => {
        const blob = new Blob([new Uint8Array(size * 1024 * 1024)], {
          type: "image/png",
        });
        const run = async (binary) => {
          const start = performance.now();
          const data = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onerror = () => reject(reader.error);
            reader.onload = () =>
              resolve(
                binary ? reader.result : String(reader.result).split(",")[1],
              );
            if (binary) reader.readAsArrayBuffer(blob);
            else reader.readAsDataURL(blob);
          });
          const elapsed = performance.now() - start;
          if (
            (binary ? data.byteLength : data.length) !==
            (binary ? blob.size : 4 * Math.ceil(blob.size / 3))
          )
            throw Error("size mismatch");
          return +elapsed.toFixed(2);
        };
        await run(false);
        await run(true);
        let binary = [],
          legacy = [];
        for (let i = 0; i < 8; i++) {
          if (i % 2) {
            binary.push(await run(true));
            legacy.push(await run(false));
          } else {
            legacy.push(await run(false));
            binary.push(await run(true));
          }
        }
        return { legacy, binary };
      }, size);
      console.log(JSON.stringify({ size, ...results }));
    }
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
