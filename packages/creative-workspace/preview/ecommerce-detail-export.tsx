// Isolated synthetic fixture: real canvas export, no model requests or credentials.
import { createRoot } from "react-dom/client";
import { EcommerceDetailExport } from "../src/EcommerceDetailExport";
import type { EcommerceBatch } from "../src/ecommerce-jobs";
import "../src/ecommerce-workbench.css";
async function tile(color: string, width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, width, height);
  return new Promise<Blob>((resolve) =>
    canvas.toBlob((b) => resolve(b!), "image/png"),
  );
}
async function run() {
  const images = await Promise.all([
    tile("#ff0000", 1000, 500),
    tile("#00ff00", 400, 800),
    tile("#0000ff", 800, 800),
  ]);
  const batch: EcommerceBatch = {
    version: 1,
    id: "synthetic-detail",
    createdAt: 1,
    title: "SYNTHETIC",
    tool: "detail-page",
    owner: null,
    size: "auto",
    modelRef: { profileId: null, modelId: "synthetic" },
    references: [],
    items: images.map((image, i) => ({
      id: `synthetic-${i}`,
      label: ["首屏主视觉", "食材质感特写", "食用场景图"][i],
      prompt: "SYNTHETIC",
      status: "complete",
      attempts: [],
      image,
    })),
  };
  createRoot(document.getElementById("root")!).render(
    <main
      className="creative-root"
      style={{ maxWidth: 900, margin: "40px auto", fontFamily: "sans-serif" }}
    >
      <h1>详情页导出合成验收</h1>
      <p>
        红色横图、绿色竖图、蓝色方图。仅验证真实导出与排序，不代表模型生成效果。
      </p>
      <EcommerceDetailExport
        batch={batch}
        batches={[batch]}
        onSave={async (blob, name) => {
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url;
          a.download = name;
          a.click();
          setTimeout(() => URL.revokeObjectURL(url), 60000);
        }}
      />
    </main>,
  );
}
void run();
