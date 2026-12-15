import { isHappyWanModel } from "../upstream/packages/drawnix/src/constants/happywan-video-models";
import type { ParamConfig } from "../upstream/packages/drawnix/src/constants/model-config";
import { getCompatibleParams } from "../upstream/packages/drawnix/src/constants/model-config";
import {
  getViduDurationOptions,
  getViduVideoContract,
  resolveViduVideoAction,
  VIDU_ACTION_LABELS,
  VIDU_MIX_MODEL,
} from "../upstream/packages/drawnix/src/constants/vidu-video-models";
import { isPublicVideoMediaUrl } from "../upstream/packages/drawnix/src/services/tuzi-video-media";

/** Reuse the canvas contract; credentials and arbitrary provider fields never enter jobs. */
export function ecommerceVideoParameters(model: string): ParamConfig[] {
  const happy = isHappyWanModel(model);
  if (!happy && !getViduVideoContract(model)) return [];
  const params = getCompatibleParams(model.toLowerCase()).filter(
    (p) => !["duration", "size", "aspect_ratio", "ratio"].includes(p.id),
  );
  if (happy) {
    for (const [id, label] of [["reference_videos", "参考视频"], ["reference_audio", "参考音频"]]) {
      params.push({
        id, label, modelType: "video", compatibleModels: [model],
        valueType: "string", control: "textarea",
        description: "每行一个公开 HTTP(S) 地址，最多 10 条。请勿填写含密钥的链接。",
      });
    }
  }
  return params;
}

function mediaList(text = "") {
  return text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
}

export function happyWanInputError(
  model: string, values: Record<string, string>, images: number, ratio: string, duration: string,
) {
  if (!isHappyWanModel(model)) return "";
  const videos = mediaList(values.reference_videos);
  const audio = mediaList(values.reference_audio);
  if (videos.length > 10 || audio.length > 10) return "参考视频和音频各最多 10 条。";
  if ([...videos, ...audio].some((url) => !isPublicVideoMediaUrl(url)))
    return "请填写公开可访问的参考视频或音频地址。";
  const action = values.reference_task_type;
  if (action === "reference" && !images && !videos.length && !audio.length)
    return "参考生成需要参考素材。";
  if (action === "edit" || action === "extend") {
    if (!videos.length || ratio !== "adaptive") return "编辑或延长请提供参考视频，并选择自适应比例。";
    if (action === "edit" && duration !== "-1") return "编辑视频需要智能时长，按 45 秒预扣。";
    if (action === "extend" && (images || audio.length)) return "延长视频只能使用参考视频。";
  }
  return "";
}

export function videoRequestParameters(model: string, values: Record<string, string>) {
  if (!isHappyWanModel(model)) return values;
  const { reference_videos, reference_audio, ...rest } = values;
  return { ...rest, reference_videos: mediaList(reference_videos), reference_audio: mediaList(reference_audio) };
}

export function resolveEcommerceVideoParameters(
  model: string,
  values: Record<string, string> = {},
) {
  return Object.fromEntries(
    ecommerceVideoParameters(model).flatMap((p) => {
      const value = values[p.id] ?? p.defaultValue;
      return typeof value === "string" && value !== "" ? [[p.id, value]] : [];
    }),
  );
}

export function ecommerceViduInput(
  model: string,
  values: Record<string, string>,
  imageCount: number,
) {
  const contract = getViduVideoContract(model);
  if (!contract) return { durations: undefined, error: "" };
  try {
    const action = resolveViduVideoAction(
      model,
      values.vidu_action,
      imageCount,
    );
    const durations = getViduDurationOptions(model, action);
    const count =
      action === "textGenerate"
        ? 0
        : action === "generate"
          ? 1
          : action === "firstTailGenerate"
            ? 2
            : undefined;
    if (count !== undefined && imageCount !== count)
      return {
        durations,
        error: `${VIDU_ACTION_LABELS[action]}需要 ${count} 张图片，请调整模式或素材数量。`,
      };
    if (
      action === "referenceGenerate" &&
      (imageCount < 1 || imageCount > contract.maxImages)
    )
      return {
        durations,
        error: `参考生视频需要 1–${contract.maxImages} 张图片。`,
      };
    if (model.toLowerCase() === VIDU_MIX_MODEL) {
      const sounds = (values.vidu_sound_urls || "")
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (sounds.length > 3)
        return { durations, error: "最多添加 3 段参考音频。" };
      if (sounds.some((s) => !isPublicVideoMediaUrl(s)))
        return {
          durations,
          error: "参考音频需要可公开访问的 HTTP(S) 地址，每行一个。",
        };
    }
    return { durations, error: "" };
  } catch (cause) {
    return {
      durations: getViduDurationOptions(model),
      error: cause instanceof Error ? cause.message : "视频参数无效。",
    };
  }
}
