import localforage from "localforage";
import { createEcommerceExecutor } from "../../src/ecommerce-executor";
import {
  EcommerceJobStore,
  type EcommerceBatch,
} from "../../src/ecommerce-jobs";
import { setAssistantAccount } from "../../upstream/packages/drawnix/src/services/assistant-account";

const storage = localforage.createInstance({
  name: "synthetic-image-delivery-qa",
  storeName: "batches",
});
const digest = async (blob: Blob) =>
  [
    ...new Uint8Array(
      await crypto.subtle.digest("SHA-256", await blob.arrayBuffer()),
    ),
  ]
    .map((x) => x.toString(16).padStart(2, "0"))
    .join("");
async function draw(blob: Blob) {
  const img = new Image();
  img.src = URL.createObjectURL(blob);
  try {
    await img.decode();
    document.getElementById("results")!.append(img);
    img.width = Math.min(img.naturalWidth, 400);
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(img, 0, 0);
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    if (!pixels.some((x, i) => i % 4 !== 3 && x !== 0))
      throw new Error("Blank pixels");
    return {
      width: img.naturalWidth,
      height: img.naturalHeight,
      sha256: await digest(blob),
      type: blob.type,
    };
  } finally {
    URL.revokeObjectURL(img.src);
  }
}
(window as any).mediaQA = {
  async recover(resultUrl: string, id: string) {
    // Isolated fixture record, never the user's application database.
    const batch: EcommerceBatch = {
      version: 1,
      id,
      createdAt: Date.now(),
      title: "SYNTHETIC recovery",
      tool: "product-set",
      modelRef: { profileId: null, modelId: "SYNTHETIC" },
      owner: null,
      size: "1024x1024",
      references: [],
      items: [
        {
          id: "image",
          label: id,
          prompt: "SYNTHETIC",
          status: "unknown",
          resultUrl,
          attempts: [
            {
              requestId: "synthetic",
              startedAt: 1,
              stage: "saving",
              httpStatus: 200,
            },
          ],
        },
      ],
    };
    await storage.setItem(`batch:${id}`, batch);
    const jobs = new EcommerceJobStore(storage);
    await jobs.load();
    const calls: string[] = [];
    setAssistantAccount({
      requestManual: async (url: string, init: RequestInit) => {
        calls.push(url);
        return fetch(url, init);
      },
    } as any);
    const executor = createEcommerceExecutor();
    executor.generate = async () => {
      throw new Error("Recovery must not regenerate");
    };
    await jobs.resume(id, executor, null, "image");
    while (jobs.getSnapshot().activeId)
      await new Promise((r) => setTimeout(r, 25));
    const item = jobs.getSnapshot().batches.find((b) => b.id === id)!.items[0];
    if (item.status !== "complete" || !item.image)
      return { status: item.status, error: item.error, calls: calls.length };
    return {
      status: item.status,
      ...(await draw(item.image)),
      calls: calls.length,
    };
  },
  async reload(id: string) {
    const jobs = new EcommerceJobStore(storage);
    await jobs.load();
    const item = jobs.getSnapshot().batches.find((b) => b.id === id)!.items[0];
    if (!item.image) throw new Error("Persisted image missing");
    return { status: item.status, ...(await draw(item.image)) };
  },
  async oldFetchFails(data: string) {
    try {
      await fetch(data);
      return false;
    } catch {
      return true;
    }
  },
};
