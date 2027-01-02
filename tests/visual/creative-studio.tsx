// Local visual fixture only. Seed one explicitly synthetic record, leaving other
// records intact; never invoke a model or reach an external service.
import localforage from "localforage";
import type { EcommerceBatch } from "../../packages/creative-workspace/src/ecommerce-jobs";

const originalFetch = window.fetch.bind(window);
window.fetch = (input, init) => {
  const url = new URL(
    typeof input === "string"
      ? input
      : input instanceof URL
        ? input.href
        : input.url,
    location.href,
  );
  if (
    url.origin !== location.origin &&
    !["blob:", "data:"].includes(url.protocol)
  ) {
    return Promise.reject(new Error("合成验收不连接外部服务。"));
  }
  return originalFetch(input, init);
};
async function artwork(index: number) {
  const canvas = document.createElement("canvas");
  canvas.width = 900;
  canvas.height = 1125;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = ["#ded8ca", "#c9bdab", "#314738"][index];
  ctx.fillRect(0, 0, 900, 1125);
  ctx.fillStyle = index === 2 ? "#e6e3d8" : "#344738";
  ctx.font = "18px sans-serif";
  ctx.fillText("THE EVERYDAY EDIT / SYNTHETIC", 50, 62);
  ctx.font = "74px Georgia";
  ctx.fillText(
    ["Everyday, elevated.", "Closer to detail.", "Less, but better."][index],
    50,
    172,
  );
  ctx.save();
  ctx.translate(index === 1 ? -45 : 80, index === 1 ? 120 : 235);
  ctx.scale(index === 1 ? 3.1 : 2.5, index === 1 ? 3.1 : 2.5);
  ctx.fillStyle = "#00000018";
  ctx.beginPath();
  ctx.ellipse(150, 286, 105, 14, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#926342";
  ctx.beginPath();
  ctx.moveTo(75, 115);
  ctx.lineTo(63, 279);
  ctx.quadraticCurveTo(150, 306, 237, 279);
  ctx.lineTo(225, 115);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#ab7b53";
  ctx.beginPath();
  ctx.moveTo(107, 125);
  ctx.lineTo(225, 115);
  ctx.lineTo(237, 279);
  ctx.lineTo(100, 290);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = "#593d2b";
  ctx.lineWidth = 12;
  ctx.beginPath();
  ctx.moveTo(112, 152);
  ctx.lineTo(112, 80);
  ctx.bezierCurveTo(112, 21, 191, 21, 191, 80);
  ctx.lineTo(191, 152);
  ctx.stroke();
  ctx.strokeStyle = "#be9167";
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.fillStyle = "#d7bc82";
  ctx.fillRect(150, 159, 24, 12);
  ctx.restore();
  ctx.fillStyle = index === 2 ? "#e6e3d8" : "#344738";
  ctx.font = "18px sans-serif";
  ctx.fillText("SYNTHETIC UI FIXTURE / NOT GENERATED", 50, 1075);
  return new Promise<Blob>((resolve) =>
    canvas.toBlob((blob) => resolve(blob!), "image/png"),
  );
}
const images = await Promise.all([0, 1, 2].map(artwork));
const labels = ["穿搭主视觉", "商品细节", "系列海报"];
const batch: EcommerceBatch = {
  version: 1,
  id: "synthetic-studio-0102",
  createdAt: Date.UTC(2027, 0, 2, 8),
  title: "都市日常 · 鞋包系列（合成验收）",
  tool: "product-set",
  owner: null,
  modelRef: { profileId: null, modelId: "synthetic-no-model-request" },
  size: "1024x1024",
  references: [
    new File([images[0]], "synthetic-product.png", { type: "image/png" }),
  ],
  referenceRoles: ["product"],
  items: images.map((image, i) => ({
    id: `synthetic-studio-${i}`,
    label: labels[i],
    prompt: "SYNTHETIC UI FIXTURE",
    status: "complete",
    image,
    attempts: [],
  })),
};
const storage = localforage.createInstance({
  name: "tuzi-ecommerce",
  storeName: "batches_v1",
  driver: localforage.INDEXEDDB,
});
await storage.setItem(`batch:${batch.id}`, batch);
await import("./ui04");
