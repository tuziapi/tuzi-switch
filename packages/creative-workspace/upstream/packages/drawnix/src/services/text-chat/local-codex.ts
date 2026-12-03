import type { CreativeCodexModel } from "../../../../../../src/bridge-types";
import { getAssistantAccount } from "../assistant-account";
import type { TextChatRequest } from "./request";
import { readTextAttachment } from "./attachments";
import { normalizeImageUrlForMultimodalInput } from "../../utils/gemini-api/message-utils";

export type CodexSelection = {
  model: string;
  effort?: string;
  connectionId: number;
};
type State = {
  enabled: boolean;
  connecting: boolean;
  models: CreativeCodexModel[];
  model: string;
  effort?: string;
  error: string;
  running: number;
};
const initial: State = {
  enabled: false,
  connecting: false,
  models: [],
  model: "",
  error: "",
  running: 0,
};
let state: State = initial;
let epoch = 0;
const listeners = new Set<() => void>();
const active = new Set<AbortController>();
const update = (patch: Partial<State>) => {
  state = { ...state, ...patch };
  listeners.forEach((fn) => fn());
};
export const localCodex = {
  getSnapshot: () => state,
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  async connect() {
    if (state.connecting || state.running) return;
    const generation = ++epoch;
    update({ connecting: true, error: "" });
    try {
      const bridge = getAssistantAccount()?.localCodex;
      if (!bridge) throw new Error("本地 Codex 连接仅在兔子助手桌面端可用。");
      const result = await bridge.probe();
      if (generation !== epoch) return;
      const model =
        result.models.find((m) => m.id === state.model) ||
        result.models.find((m) => m.id === result.defaultModel) ||
        result.models[0];
      if (!model) throw new Error("本地 Codex 没有可用文本模型。");
      update({
        enabled: true,
        connecting: false,
        models: result.models,
        model: model.id,
        effort: model.defaultEffort || undefined,
      });
    } catch (error) {
      if (generation === epoch)
        update({ connecting: false, error: (error as Error).message });
    }
  },
  disconnect() {
    epoch++;
    active.forEach((c) => c.abort());
    update({ enabled: false, connecting: false, error: "" });
  },
  select(modelId: string) {
    if (state.running) return;
    const model = state.models.find((m) => m.id === modelId);
    if (model)
      update({
        model: model.id,
        effort: model.defaultEffort || undefined,
        error: "",
      });
  },
  setEffort(effort: string) {
    if (
      !state.running &&
      state.models.find((m) => m.id === state.model)?.efforts.includes(effort)
    )
      update({ effort });
  },
  selection(): CodexSelection | undefined {
    if (!state.enabled) return undefined;
    if (state.connecting) throw new Error("正在连接 Codex，请稍候。");
    if (state.error) throw new Error(state.error);
    return { model: state.model, effort: state.effort, connectionId: epoch };
  },
};

type PreparedRequest = { prompt: string; images: string[]; purpose?: "discussion" | "ecommerce" };
async function requestCodex(
  selected: CodexSelection | undefined,
  signal: AbortSignal,
  prepare: (signal: AbortSignal) => Promise<PreparedRequest>,
  onUpdate: (value: { content: string; reasoning: string }) => void,
) {
  const bridge = getAssistantAccount()?.localCodex;
  if (!selected || !bridge) throw new Error("本地 Codex 连接不可用，请重新连接。");
  if (!state.enabled || selected.connectionId !== epoch)
    throw new DOMException("Codex 连接已切换，本次未发送。", "AbortError");
  signal.throwIfAborted();
  const controller = new AbortController();
  const stop = () => controller.abort(signal.reason);
  signal.addEventListener("abort", stop, { once: true });
  active.add(controller);
  update({ running: active.size });
  let submitted = false;
  try {
    const input = await prepare(controller.signal);
    controller.signal.throwIfAborted();
    if (!state.enabled || selected.connectionId !== epoch)
      throw new DOMException("Codex 连接已切换，本次未发送。", "AbortError");
    const model = state.models.find(m => m.id === selected.model);
    if (!model) throw new Error("所选 Codex 模型已不可用，请重新连接。");
    if (input.images.length && !model.supportsImages)
      throw new Error("当前 Codex 模型不支持图片，请选择支持图片的模型。");
    submitted = true;
    const result = await bridge.request({ ...input, model: selected.model, effort: selected.effort,
      signal: controller.signal, onUpdate });
    controller.signal.throwIfAborted();
    return { ...result, finishReason: "stop" };
  } catch (error) {
    if (submitted && !controller.signal.aborted && state.enabled && selected.connectionId === epoch)
      update({ error: (error as Error).message });
    throw error;
  } finally {
    signal.removeEventListener("abort", stop);
    active.delete(controller);
    update({ running: active.size });
  }
}

export async function requestCodexDiscussion(request: TextChatRequest) {
  return requestCodex(request.codex, request.signal, async signal => {
    const images: string[] = [];
    const turns: { role: string; content: string; imageCount: number }[] = [];
    for (const turn of request.turns) {
      const documents: string[] = [];
      const turnImages = [...(turn.images || [])];
      for (const ref of turn.attachments || []) {
        const attachment = await readTextAttachment(ref);
        if (attachment.sessionId !== request.sessionId)
          throw new Error("附件不属于当前会话。");
        if (ref.kind === "image" && attachment.dataUrl)
          turnImages.push(attachment.dataUrl);
        else documents.push(`[附件：${ref.name}]\n${attachment.text || ""}`);
      }
      for (const url of turnImages) {
        const image = await normalizeImageUrlForMultimodalInput(url);
        if (!/^data:image\/(png|jpeg|webp|gif);base64,/.test(image))
          throw new Error(
            "这张参考图尚未保存为可读取的本地图片，请重新上传后讨论。",
          );
        images.push(image);
      }
      signal.throwIfAborted();
      turns.push({
        role: turn.role,
        content: [turn.content, ...documents].join("\n"),
        imageCount: turnImages.length,
      });
    }
    if (
      images.length > 6 ||
      images.reduce((n, image) => n + image.length, 0) > 16 * 1024 ** 2
    )
      throw new Error("图片引用过多，请减少到 6 张以内。");
    const prompt =
      "请根据下面的会话上下文回复最后一个用户请求。图片按各轮 imageCount 的顺序附在本条消息中。返回 JSON：content 是答复；next 是待用户确认的生成计划，普通讨论请返回空数组。\n" +
      JSON.stringify(turns);
    if (prompt.length > 800000)
      throw new Error("对话上下文过长，请新建讨论或缩短内容。");
    return { prompt, images };
  }, request.onUpdate);
}

/** Uses the same connection epoch, disconnect and cancellation lifecycle as canvas discussion. */
export function requestCodexEcommerce(input: {
  selected: CodexSelection; prompt: string; images: string[]; signal: AbortSignal;
}) {
  return requestCodex(input.selected, input.signal, async () => {
    if (input.images.length > 12 || input.images.reduce((n, image) => n + image.length, 0) > 16 * 1024 ** 2)
      throw new Error("商品原图最多九张，策划图片合计最多十二张，数据总量不得超过 16 MB。");
    if (input.images.some(image => !/^data:image\/(png|jpeg|webp|gif);base64,/.test(image)))
      throw new Error("策划图片无法读取，请重新上传。");
    if (!input.prompt || input.prompt.length > 800000) throw new Error("策划资料过长，请缩短后重试。");
    return { purpose: "ecommerce", prompt: input.prompt, images: input.images };
  }, () => {});
}
