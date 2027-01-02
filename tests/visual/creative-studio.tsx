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
const palettes = [
  ["#dedace", "#f2efe3"],
  ["#cad0c2", "#edeee1"],
  ["#c9b9a7", "#faf4e8"],
  ["#c8ced1", "#e9ece8"],
];
async function artwork(index: number) {
  const canvas = document.createElement("canvas");
  canvas.width = 900;
  canvas.height = 900;
  const ctx = canvas.getContext("2d")!;
  const [background, ceramic] = palettes[index];
  const backdrop = ctx.createLinearGradient(0, 0, 900, 900);
  backdrop.addColorStop(0, "#f3f1e9");
  backdrop.addColorStop(1, background);
  ctx.fillStyle = backdrop;
  ctx.fillRect(0, 0, 900, 900);
  ctx.fillStyle = background;
  ctx.fillRect(0, 625, 900, 275);
  ctx.save();
  ctx.translate(100 + index * 20, 145);
  ctx.scale(7, 7);
  ctx.fillStyle = "#514c3e1c";
  ctx.beginPath();
  ctx.ellipse(48, 82, 33, 6, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = ceramic;
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.moveTo(67, 36);
  ctx.lineTo(74, 36);
  ctx.bezierCurveTo(92, 36, 92, 65, 74, 65);
  ctx.lineTo(67, 65);
  ctx.stroke();
  ctx.fillStyle = ceramic;
  ctx.beginPath();
  ctx.moveTo(23, 29);
  ctx.lineTo(69, 29);
  ctx.lineTo(69, 69);
  ctx.quadraticCurveTo(69, 82, 46, 82);
  ctx.quadraticCurveTo(23, 82, 23, 69);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#c3b8a3";
  ctx.beginPath();
  ctx.ellipse(46, 29, 23, 7, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#ebe5d8";
  ctx.beginPath();
  ctx.ellipse(46, 30, 19, 4, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.fillStyle = "#756f62";
  ctx.font = "17px sans-serif";
  ctx.fillText("SYNTHETIC / UI TEST", 40, 857);
  return new Promise<Blob>((resolve) =>
    canvas.toBlob((blob) => resolve(blob!), "image/png"),
  );
}
const images = await Promise.all(palettes.map((_, index) => artwork(index)));
const labels = ["首图主视觉", "生活场景图", "材质细节图", "包装展示图"];
const batch: EcommerceBatch = {
  version: 1,
  id: "synthetic-studio-0102",
  createdAt: Date.UTC(2027, 0, 2, 8),
  title: "工作室界面合成验收",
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
