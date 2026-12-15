import { CreativeWriteQueue } from "./creative-write-queue";
import { HistoryPager, type HistoryIndex } from "./history-reader";
import {
  renderPoster,
  validatePosterLayout,
  type PosterLayout,
} from "./ecommerce-poster";
import localforage from "localforage";
import type { PhotoRecipe } from "./id-photo/catalog";
import { OutputMediaError } from "./output-media";
import {
  ecommerceImageBrief,
  ecommerceVariantBrief,
} from "./ecommerce-image-brief";
import { ecommerceImageDigest } from "./ecommerce-image-digest";

const boundedOutputCount = (value: number) =>
  Number.isFinite(value) ? Math.max(1, Math.min(4, Math.floor(value))) : 1;

export const ECOMMERCE_ITEM_TIMEOUT_MS = 10 * 60 * 1000;
export type ImageStage =
  | "preparing"
  | "submitting"
  | "sending"
  | "receiving"
  | "saving";
export type ImageStatus =
  | "pending"
  | "running"
  | "complete"
  | "failed"
  | "unknown";
export type ImageAttempt = {
  requestId: string;
  startedAt: number;
  endedAt?: number;
  stage: ImageStage;
  httpStatus?: number;
  upstreamId?: string;
  taskId?: string;
};
export type EcommerceItem = {
  posterLayout?: PosterLayout;
  originalImage?: Blob;
  /** Frozen per-result spec for multi-plan ID photos; absent on legacy jobs. */
  photoRecipe?: PhotoRecipe;
  id: string;
  label: string;
  prompt: string;
  status: ImageStatus;
  attempts: ImageAttempt[];
  image?: Blob;
  /** Optional v1 additions; historical records remain readable. */
  imageDigest?: string;
  duplicateOf?: string;
  // Retained if downloading a generated result fails; retrying its download
  // must never resubmit the paid model request.
  resultUrl?: string;
  error?: string;
};
export type EcommerceBatch = {
  /** Only used by the separate ID-photo store; absent on all existing jobs. */
  photoRecipe?: PhotoRecipe;
  version: 1;
  id: string;
  createdAt: number;
  title: string;
  tool: string;
  // Persist only the route identity, independent of runtime provider settings.
  modelRef: { profileId: string | null; modelId: string | null };
  owner: string | null;
  size: string;
  references: File[];
  /** Optional additions preserve readable v1 history. Legacy references have no inferred roles. */
  referenceRoles?: Array<"product" | "style">;
  generationParams?: Record<string, string>;
  /** A single-image replacement retains its source record for duplicate checks. */
  sourceItem?: { batchId: string; itemId: string };
  items: EcommerceItem[];
};
export type ImageProgress = Partial<
  Pick<ImageAttempt, "httpStatus" | "upstreamId" | "taskId">
> & { stage: ImageStage };
export type BatchExecutor = {
  generate: (
    batch: EcommerceBatch,
    item: EcommerceItem,
    signal: AbortSignal,
    report: (progress: ImageProgress) => Promise<void>,
  ) => Promise<string>;
  download: (url: string, signal: AbortSignal) => Promise<Blob>;
};
type Storage = {
  removeItem?(key: string): Promise<void>;
  keys(): Promise<string[]>;
  getItem<T>(key: string): Promise<T | null>;
  setItem<T>(key: string, value: T): Promise<T>;
};
export const imageStageLabels: Record<ImageStage, string> = {
  preparing: "准备素材",
  submitting: "准备提交请求",
  sending: "正在发送 · 等待服务端响应",
  receiving: "已收到服务端响应 · 读取结果",
  saving: "读取并保存图片到本机",
};

export function planEcommerceImages(input: {
  tool: string;
  structure: string;
  labels: string[];
  apparelTypes: string[];
  counts: Record<string, number>;
  prompt: string;
  outputMode?: "combined" | "separate";
  outputCount?: number;
  perOutputCounts?: Record<string, number>;
}): Array<{ label: string; prompt: string }> {
  let labels: string[];
  if (input.tool === "product-set" && input.structure === "custom") {
    labels = Object.entries({
      whiteBackground: "白底图",
      scene: "场景图",
      sellingPoint: "卖点图",
      other: "其他商品图",
    }).flatMap(([key, label]) =>
      Array.from(
        {
          length: Math.max(0, Math.min(12, Math.floor(input.counts[key] || 0))),
        },
        (_, i) => `${label} ${i + 1}`,
      ),
    );
  } else if (input.tool === "product-set" || input.tool === "detail-page") {
    labels = [...new Set(input.labels)];
    if (input.tool === "detail-page" && !labels.includes("首屏主视觉"))
      labels.unshift("首屏主视觉");
    if (!labels.length) labels.push("首图主视觉");
  } else if (input.tool === "apparel-set") {
    labels = input.apparelTypes.length ? input.apparelTypes : ["白底精修图"];
  } else if (input.outputMode === "separate") {
    labels = [
      ...new Set(
        input.labels.filter(
          (label) => !["平台规范适配", "生成多种变体"].includes(label),
        ),
      ),
    ];
    if (!labels.length) labels = ["商品图片"];
  } else labels = ["商品图片"];
  // Custom module counts are already expanded, never multiply them again.
  if (!(input.tool === "product-set" && input.structure === "custom")) {
    labels = labels.flatMap((label) => {
      const count = boundedOutputCount(
        input.perOutputCounts?.[label] ?? input.outputCount ?? 1,
      );
      return Array.from({ length: count }, (_, index) =>
        count === 1 ? label : `${label} · 方案 ${index + 1}`,
      );
    });
  }
  const directionKey = (label: string) =>
    label.replace(/ · 方案 \d+$| \d+$/g, "");
  return labels.map((label, i) => ({
    label,
    prompt: `${input.prompt}。本次仅生成一张独立的「${label}」，这是整套第 ${i + 1}/${labels.length} 张。只呈现此模块，不要把整套内容拼接到一张图，不要绘制缩略图列表或编号。保持参考商品的形状、颜色、标识和材质一致，各张保持同一视觉风格。商品事实约束：仅使用用户明确提供的商品事实和原图可见的外观信息。不得推断内衬、鞋底底面等不可见结构，不得虚构材质成分、尺寸、耐用性、舒适度、功效、认证、质保或赠品；缺少依据时省略对应文案、图标和特写。没有明确要求时不得改变商品颜色、数量或磨损状态。${label.includes("对比") ? "对比图专项约束：没有提供真实前后素材和效果依据时，只展示原图中已有颜色或角度的中性并列展示，不使用 Before/After、优劣、改善、升级等暗示，不得把任何一款商品画旧、损坏或贬低。" : ""}${label.includes("角度") ? "多角度图不得凭空设计不可见的底纹、标识或内部结构，只展示有参考依据的视角。" : ""}本张画面任务：${ecommerceImageBrief(label).instruction}同套其他方向只用于区分职责，不在本张重复表现；不要将同一主视觉简单更换标题后充当所有方向。${ecommerceVariantBrief(labels.slice(0, i).filter((other) => directionKey(other) === directionKey(label)).length, labels.filter((other) => directionKey(other) === directionKey(label)).length)}`,
  }));
}

function bounded<T>(operation: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () =>
      reject(signal.reason || new DOMException("Aborted", "AbortError"));
    if (signal.aborted) abort();
    else signal.addEventListener("abort", abort, { once: true });
    operation
      .then(resolve, reject)
      .finally(() => signal.removeEventListener("abort", abort));
  });
}

/** Owns work independently of React mounts. Never persists credentials or replays on load. */
export class EcommerceJobStore {
  private batches: EcommerceBatch[] = [];
  private listeners = new Set<() => void>();
  private loading?: Promise<void>;
  private active?: {
    batchId: string;
    controller?: AbortController;
    stopped: boolean;
  };
  private editing = false;
  private writes = new CreativeWriteQueue();
  hasPendingWrites() {
    return this.editing || this.writes.unsettled;
  }
  async flushWrites() {
    const retrying = this.writes.hasFailures;
    try {
      await this.writes.flush();
    } catch {
      throw Error("创作记录未保存，请释放磁盘空间后重试更新。");
    }
    if (retrying) {
      if (!this.writes.hasFailures) this.snapshot.storageError = "";
      this.emit();
    }
  }
  private snapshot = {
    batches: this.batches,
    activeId: "",
    ready: false,
    storageError: "",
    skipped: 0,
    more: [] as string[],
    paging: false,
  };
  constructor(
    private storage: Storage,
    private timeoutMs = ECOMMERCE_ITEM_TIMEOUT_MS,
    index?: HistoryIndex,
  ) {
    this.history = new HistoryPager<EcommerceBatch>(
      (key) => this.storage.getItem<EcommerceBatch>(key),
      (row, key) =>
        row.version === 1 &&
        key === `batch:${row.id}` &&
        Array.isArray(row.references) &&
        Array.isArray(row.items) &&
        row.items.every((item) => item && typeof item.id === "string"),
      index,
    );
  }
  private history: HistoryPager<EcommerceBatch>;
  private append({
    records,
    skipped,
    more,
  }: {
    records: EcommerceBatch[];
    skipped: number;
    more: string[];
  }) {
    for (const batch of records) {
      this.restored.add(batch);
      for (const item of batch.items)
        if (item.status === "running") {
          item.status = "unknown";
          item.error =
            "应用曾中断；请求结果待核对。已有图片已保留，未自动重新提交。";
        }
    }
    this.batches = [...this.batches, ...records].sort(this.history.compare);
    this.snapshot = {
      ...this.snapshot,
      skipped: this.snapshot.skipped + skipped,
      more,
    };
  }
  releaseHistory(selected = new Set<string>()) {
    if (!this.snapshot.ready || this.snapshot.paging || this.active || this.hasPendingWrites())
      return;
    const page = this.history.releaseOlder(this.batches, (batch) =>
      selected.has(batch.id) || batch.items.some((item) => item.status !== "complete"),
    );
    if (!page) return;
    this.batches = page.retained;
    this.snapshot = { ...this.snapshot, more: page.more };
    this.emit();
  }
  async loadMore(tool: string) {
    if (this.snapshot.paging || !this.snapshot.more.includes(tool)) return;
    this.snapshot = { ...this.snapshot, paging: true };
    this.emit();
    try {
      this.append(await this.history.next(tool));
    } finally {
      this.snapshot = { ...this.snapshot, paging: false };
      this.emit();
    }
  }
  getSnapshot = () => this.snapshot;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  private emit() {
    this.snapshot = {
      ...this.snapshot,
      batches: [...this.batches],
      activeId: this.active?.batchId || "",
    };
    this.listeners.forEach((listener) => listener());
  }
  async load() {
    if (this.loading) return this.loading;
    this.loading = (async () => {
      try {
        this.append(
          await this.history.open(
            (await this.storage.keys()).filter((key) =>
              key.startsWith("batch:"),
            ),
          ),
        );
        // Warm only the most recent interrupted batch, never the entire library.
        const latest = this.batches[0];
        if (latest?.items.some((i) => i.status === "pending")) {
          await this.ownMedia(latest).catch(() => {
            this.snapshot.skipped++;
          });
        }
        this.snapshot.ready = true;
      } catch {
        this.snapshot.storageError =
          "无法读取本地任务记录，已阻止生成。请检查磁盘空间后重新打开。";
      }
      this.emit();
    })();
    return this.loading;
  }
  // Blob handles are cheap until read. Before overwriting a WebKit record,
  // detach the retained files so replacing it cannot invalidate their bytes.
  private restored = new WeakSet<EcommerceBatch>();
  private async ownMedia(batch: EcommerceBatch) {
    if (!this.restored.has(batch)) return;
    const references: File[] = [];
    for (const file of batch.references) {
      references.push(
        new File([await readStoredBytes(file)], file.name || "reference.png", {
          type: file.type,
        }),
      );
    }
    for (const item of batch.items) {
      for (const field of ["image", "originalImage"] as const) {
        const blob = item[field];
        if (blob)
          item[field] = new Blob([await readStoredBytes(blob)], {
            type: blob.type,
          });
      }
    }
    batch.references = references;
    this.restored.delete(batch);
  }
  private async save(batch: EcommerceBatch, retry = true) {
    // Serialize writes, snapshot before awaiting, so late stage updates cannot
    // overwrite a newer successful result on disk.
    const snapshot = structuredClone(batch);
    const write = this.writes.write(
      batch.id,
      () => this.storage.setItem(`batch:${batch.id}`, snapshot),
      retry,
    );
    try {
      await write;
      if (!this.writes.hasFailures) this.snapshot.storageError = "";
    } catch {
      this.snapshot.storageError =
        "本地保存失败，已暂停后续生成。请释放磁盘空间，并保留此窗口中的图片。";
      this.emit();
      throw new Error("ecommerce_storage_failed");
    }
  }
  async start(
    input: Omit<EcommerceBatch, "id" | "version" | "createdAt" | "items"> & {
      items: Array<{
        label: string;
        prompt: string;
        photoRecipe?: PhotoRecipe;
        posterLayout?: PosterLayout;
      }>;
    },
    executor: BatchExecutor,
  ) {
    await this.load();
    if (!this.snapshot.ready) throw new Error(this.snapshot.storageError);
    if (this.active || this.editing)
      throw new Error("已有生图任务正在执行，请先等待或暂停。");
    if (!input.items.length || input.items.length > 48)
      throw new Error("请选择 1–48 张图片。");
    input.items.forEach((item) => {
      if (item.posterLayout) validatePosterLayout(item.posterLayout);
    });
    const batch: EcommerceBatch = {
      ...input,
      id: crypto.randomUUID(),
      version: 1,
      createdAt: Date.now(),
      items: input.items.map((item) => ({
        ...item,
        id: crypto.randomUUID(),
        status: "pending",
        attempts: [],
      })),
    };
    this.batches.unshift(batch);
    // run reserves synchronously before its first await.
    void this.run(
      batch,
      batch.items.map((item) => item.id),
      executor,
    );
    return batch.id;
  }
  async resume(
    id: string,
    executor: BatchExecutor,
    owner: string | null,
    itemId?: string,
  ) {
    if (this.active || this.editing) throw new Error("已有生图任务正在执行。");
    const batch = this.batches.find((b) => b.id === id);
    if (!batch || batch.owner !== owner)
      throw new Error("请切回创建此任务时使用的账户。");
    const items = batch.items.filter((item) =>
      itemId
        ? item.id === itemId && item.status !== "complete"
        : item.status === "pending",
    );
    if (!items.length) return;
    void this.run(
      batch,
      items.map((item) => item.id),
      executor,
    );
  }
  pause() {
    if (!this.active) return;
    this.active.stopped = true;
    this.active.controller?.abort(new Error("ecommerce_paused"));
  }
  async remove(
    id: string,
    owner?: string | null,
    itemId?: string | string[],
    preserveInputs = false,
  ) {
    if (!this.snapshot.ready) throw new Error("正在读取本地记录，请稍候。");
    if (this.active || this.editing)
      throw new Error("请先等待或暂停当前生成，再删除记录。");
    const batch = this.batches.find((b) => b.id === id);
    if (!batch) throw new Error("生成记录已不存在。");
    if (owner !== undefined && batch.owner !== owner)
      throw new Error("请切回创建此任务时使用的账户。");
    const removing =
      itemId === undefined
        ? null
        : new Set(Array.isArray(itemId) ? itemId : [itemId]);
    if (
      removing &&
      (!removing.size ||
        [...removing].some((id) => !batch.items.some((item) => item.id === id)))
    )
      throw new Error("图片已不存在，请刷新记录。");
    // Reserve synchronously before awaiting pending writes. start/resume/edit/delete
    // share this lock, so a late write cannot resurrect the deleted result.
    this.editing = true;
    try {
      await this.writes.drain();
      const items = removing
        ? batch.items
            .filter((item) => !removing.has(item.id))
            .map((item) =>
              item.duplicateOf && removing.has(item.duplicateOf)
                ? { ...item, duplicateOf: undefined }
                : item,
            )
        : [];
      // Retain original inputs in the same atomic record when deleting ecommerce results.
      // Empty records are recovery sources, not visible generation history.
      if (items.length || (preserveInputs && batch.references.length)) {
        const next = { ...batch, items };
        if (this.restored.has(batch)) {
          this.restored.add(next);
          await this.ownMedia(next);
        }
        await this.save(next, false);
        this.batches = this.batches.map((b) => (b.id === id ? next : b));
      } else {
        if (!this.storage.removeItem) throw new Error("当前存储不支持删除。");
        await this.storage.removeItem(`batch:${id}`);
        this.writes.forget(id);
        this.batches = this.batches.filter((b) => b.id !== id);
      }
      if (!this.writes.hasFailures) this.snapshot.storageError = "";
      this.emit();
    } catch {
      throw new Error("删除未保存，原图片和记录已保留。请检查本地存储后重试。");
    } finally {
      this.editing = false;
    }
  }
  async savePoster(
    id: string,
    itemId: string,
    layout: PosterLayout,
    image: Blob,
    owner: string | null,
  ) {
    if (this.active || this.editing)
      throw new Error("请等待当前生图任务结束后编辑文字。");
    this.editing = true;
    try {
      validatePosterLayout(layout);
      const batch = this.batches.find((b) => b.id === id);
      const item = batch?.items.find(
        (i) => i.id === itemId && i.status === "complete",
      );
      if (!batch || batch.owner !== owner || !item?.image)
        throw new Error("图片或所属账户不可用。");
      await this.ownMedia(batch);
      const updated = {
        ...item,
        originalImage: item.originalImage || item.image,
        posterLayout: { ...layout },
        image,
        imageDigest: await ecommerceImageDigest(image),
      };
      const next = {
        ...batch,
        items: batch.items.map((i) => (i.id === itemId ? updated : i)),
      };
      await this.save(next, false);
      this.batches = this.batches.map((b) => (b.id === id ? next : b));
      this.emit();
    } finally {
      this.editing = false;
    }
  }
  /** Explicit paid replacement creates a new record; the original is never discarded. */
  async regenerateItem(
    id: string,
    itemId: string,
    executor: BatchExecutor,
    owner: string | null,
    promptOverride?: string,
  ) {
    const batch = this.batches.find((b) => b.id === id);
    if (!batch || batch.owner !== owner)
      throw new Error("请切回创建此任务时使用的账户。");
    const item = batch.items.find(
      (i) => i.id === itemId && i.status === "complete",
    );
    if (!item) throw new Error("请先确认原图片已保存。");
    if (
      promptOverride !== undefined &&
      (!promptOverride.trim() || promptOverride.length > 50000)
    )
      throw new Error("重做提示词为空或过长。");
    return this.start(
      {
        title: batch.title,
        tool: batch.tool,
        modelRef: batch.modelRef,
        owner,
        size: batch.size,
        references: batch.references,
        referenceRoles: batch.referenceRoles,
        generationParams: batch.generationParams,
        sourceItem: { batchId: batch.id, itemId: item.id },
        items: [
          {
            label: item.label,
            posterLayout: item.posterLayout,
            prompt: `${promptOverride?.trim() || item.prompt}。这是用户主动重新生成的独立方案，保持同一商品身份，重新组织构图并严格体现本张用途：${ecommerceImageBrief(item.label).instruction}`,
          },
        ],
      },
      executor,
    );
  }
  private async run(
    batch: EcommerceBatch,
    ids: string[],
    executor: BatchExecutor,
  ) {
    const active = {
      batchId: batch.id,
      stopped: false,
      controller: undefined as AbortController | undefined,
    };
    this.active = active;
    this.emit();
    try {
      try {
        await this.ownMedia(batch);
      } catch {
        this.snapshot.storageError =
          "该组历史素材无法读取，原记录已保留。可另建任务。";
        return;
      }
      await this.save(batch); // Durable intent before any paid request.
      for (const id of ids) {
        if (active.stopped) break;
        const item = batch.items.find((item) => item.id === id)!;
        if (item.status === "complete") continue;
        const controller = new AbortController();
        active.controller = controller;
        const { signal } = controller;
        // A downloaded/persist-failed result is retried locally, never billed again.
        if (!item.resultUrl && !item.image)
          item.attempts.push({
            requestId: crypto.randomUUID(),
            startedAt: Date.now(),
            stage: "preparing",
          });
        const attempt = item.attempts.at(-1)!;
        item.status = "running";
        item.error = undefined;
        this.emit();
        const timer = setTimeout(
          () => controller.abort(new Error("ecommerce_timeout")),
          this.timeoutMs,
        );
        let resultPhase: "generation" | "download" | "storage" = "generation";
        const report = async (progress: ImageProgress) => {
          if (signal.aborted || item.status !== "running") return;
          Object.assign(attempt, progress);
          this.emit();
          await this.save(batch);
        };
        try {
          await this.save(batch);
          signal.throwIfAborted();
          if (!item.resultUrl && !item.image) {
            const result = await bounded(
              executor.generate(batch, item, signal, report),
              signal,
            );
            signal.throwIfAborted();
            item.resultUrl = result;
            resultPhase = "storage";
            await report({ stage: "saving" });
          }
          resultPhase = "download";
          if (!item.image)
            item.image = await bounded(
              executor.download(item.resultUrl!, signal),
              signal,
            );
          signal.throwIfAborted();
          item.imageDigest = await bounded(
            ecommerceImageDigest(item.image!),
            signal,
          );
          item.duplicateOf = undefined;
          const sourceItem =
            batch.sourceItem &&
            (
              this.batches.find((b) => b.id === batch.sourceItem!.batchId) ??
              (await bounded(
                this.storage
                  .getItem<EcommerceBatch>(`batch:${batch.sourceItem.batchId}`)
                  .catch(() => null),
                signal,
              ))
            )?.items?.find((i) => i.id === batch.sourceItem!.itemId);
          for (const other of [
            ...batch.items,
            ...(sourceItem ? [sourceItem] : []),
          ]) {
            if (
              other.id === item.id ||
              other.status !== "complete" ||
              !other.image ||
              other.image.size !== item.image!.size
            )
              continue;
            const digest =
              other.imageDigest ||
              (await bounded(ecommerceImageDigest(other.image), signal));
            if (digest === item.imageDigest) {
              item.duplicateOf = other.id;
              break;
            }
          }
          if (item.posterLayout && !item.originalImage) {
            const original = item.image!;
            const composed = await bounded(
              renderPoster(original, item.posterLayout),
              signal,
            );
            signal.throwIfAborted();
            item.originalImage = original;
            item.image = composed;
            item.imageDigest = await ecommerceImageDigest(composed);
          }
          signal.throwIfAborted();
          attempt.endedAt = Date.now();
          resultPhase = "storage";
          // Only advertise "saved" once the completed snapshot is durable.
          // Keep the in-memory Blob on quota errors so saving can be retried
          // without generating (or charging for) the image again.
          await this.save({
            ...batch,
            items: batch.items.map((current) =>
              current.id === item.id
                ? { ...current, status: "complete", resultUrl: undefined }
                : current,
            ),
          });
          item.status = "complete";
          item.resultUrl = undefined;
          this.emit();
        } catch (error) {
          {
            const rejected =
              attempt.httpStatus !== undefined &&
              attempt.httpStatus >= 400 &&
              attempt.httpStatus < 500;
            item.status =
              rejected || attempt.stage === "preparing" ? "failed" : "unknown";
            item.error =
              item.resultUrl || item.image
                ? `${
                    resultPhase === "storage" || item.image
                      ? "图片已返回，但本地存储失败，请检查可用空间。"
                      : error instanceof OutputMediaError
                        ? error.message
                        : /^data:/i.test(item.resultUrl || "")
                          ? "图片已返回，但内联图片读取失败。"
                          : "图片已返回，但下载未完成，请检查网络或链接是否过期。"
                  }重试只读取并保存已有结果，不会重新生图。`
                : signal.reason?.message === "ecommerce_timeout"
                  ? "单张等待已达 10 分钟，结果待核对；服务端可能仍在处理。"
                  : signal.aborted
                    ? "已暂停，当前请求结果待核对；后续图片尚未发送。"
                    : rejected
                      ? `服务端返回 HTTP ${attempt.httpStatus}，请检查模型配置后重试这一张。`
                      : "生成未完成，请核对调用记录和模型配置后再重试这一张。";
            attempt.endedAt = Date.now();
          }
          this.emit();
          await this.save(batch).catch(() => {});
          break; // No automatic retry or cascade of paid failures.
        } finally {
          clearTimeout(timer);
        }
      }
    } catch {
      /* save() exposes storage errors; no request was issued. */
    } finally {
      this.active = undefined;
      this.emit();
    }
  }
}

function readStoredBytes(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === "function") return blob.arrayBuffer();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });
}

export const ecommerceJobs = new EcommerceJobStore(
  localforage.createInstance({
    name: "tuzi-ecommerce",
    storeName: "batches_v1",
    driver: localforage.INDEXEDDB,
  }),
  undefined,
  localforage.createInstance({
    name: "tuzi-history-order",
    storeName: "images",
  }),
);
