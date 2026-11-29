// Isolated browser fixture: generated geometry is test data, never a model result.
// Imports the real workbench and viewer; no provider credentials or paid requests.
import { createRoot } from "react-dom/client";
import localforage from "localforage";
import { useState } from "react";
import { EcommerceWorkbench } from "../src/EcommerceWorkbench";
import type { EcommerceBatch } from "../src/ecommerce-jobs";
import "../src/ecommerce-workbench.css";

const realFetch = window.fetch.bind(window);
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
  )
    return Promise.reject(new Error("隔离交互验收不调用模型服务"));
  return realFetch(input, init);
};
async function fixture(label: string, color: string, portrait = false) {
  const canvas = document.createElement("canvas");
  canvas.width = portrait ? 900 : 1800;
  canvas.height = 1800;
  const c = canvas.getContext("2d")!;
  c.fillStyle = color;
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.strokeStyle = "#ffffff40";
  c.lineWidth = 3;
  for (let i = 0; i < 1800; i += 100) {
    c.strokeRect(i, 0, 100, 1800);
    c.strokeRect(0, i, canvas.width, 100);
  }
  c.fillStyle = "white";
  c.font = "bold 70px sans-serif";
  c.fillText(label, 80, 200);
  c.font = "32px sans-serif";
  c.fillText("交互测试图片 · 非模型生成", 80, 270);
  c.fillText("放大后检查文字和网格细节", 80, 350);
  return new Promise<Blob>((resolve) =>
    canvas.toBlob((blob) => resolve(blob!), "image/png"),
  );
}
async function start() {
  const labels = [
    "首图主视觉 · 方案 1",
    "首图主视觉 · 方案 2",
    "核心卖点图",
    "细节特写图",
  ];
  const blobs = await Promise.all(
    labels.map((label, index) =>
      fixture(
        label,
        ["#4c7267", "#536783", "#805e53", "#655985"][index],
        index === 3,
      ),
    ),
  );
  const original = new File(
    [await fixture("商品原图", "#687348")],
    "fixture.png",
    { type: "image/png" },
  );
  const record: EcommerceBatch = {
    version: 1,
    id: "isolated-preview-fixture",
    createdAt: Date.now(),
    title: "交互测试数据（非模型生成）",
    tool: "product-set",
    owner: null,
    modelRef: { profileId: null, modelId: null },
    size: "1024x1024",
    references: [original],
    referenceRoles: ["product"],
    generationParams: {},
    items: [
      ...labels.map((label, index) => ({
        id: `fixture-${index}`,
        label,
        prompt: "SYNTHETIC UI FIXTURE",
        status: "complete" as const,
        attempts: [],
        image: blobs[index],
      })),
      {
        id: "fixture-pending",
        label: "尺寸规格图",
        prompt: "SYNTHETIC UI FIXTURE",
        status: "failed",
        attempts: [],
        error: "交互验收用未完成状态，无模型请求。",
      },
    ],
  };
  const store = localforage.createInstance({
    name: "tuzi-ecommerce",
    storeName: "batches_v1",
    driver: localforage.INDEXEDDB,
  });
  // A dedicated localhost origin is used for this fixture. Never clear other records.
  await store.setItem(`batch:${record.id}`, record);
  function Preview() {
    const [dark, setDark] = useState(false);
    return (
      <div
        className="creative-root"
        data-theme={dark ? "dark" : "light"}
        style={{
          height: "100vh",
          display: "flex",
          flexDirection: "column",
          fontFamily: "system-ui, sans-serif",
        }}
      >
        <div id="creative-portals" />
        <div
          style={{
            padding: "8px 18px",
            background: "#e9eddf",
            display: "flex",
            justifyContent: "space-between",
            gap: 20,
          }}
        >
          <span>隔离交互验收 · 测试图片非模型生成 · 不调用付费服务</span>
          <button onClick={() => setDark(!dark)}>
            切换{dark ? "浅色" : "深色"}
          </button>
        </div>
        <div style={{ flex: 1, minHeight: 0 }}>
          <EcommerceWorkbench />
        </div>
      </div>
    );
  }
  createRoot(document.getElementById("root")!).render(<Preview />);
}
void start();
