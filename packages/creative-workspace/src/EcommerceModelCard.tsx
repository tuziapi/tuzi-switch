import { Check } from "lucide-react";

// Short capability copy from the existing model catalog, not a quality ranking.
export function EcommerceModelCard({ modelId, providerName, selected, onSelect }: {
  modelId: string; providerName?: string; selected: boolean; onSelect: () => void;
}) {
  const match = modelId.match(/^gpt-image-(2\.[56])(?:-(.+))?$/i);
  const variant = match?.[2]?.toLowerCase();
  const description = modelId === "gpt-image-2.5-sunburst"
    ? "精细生成 · 商品精修"
    : modelId === "gpt-image-2.5-flare"
      ? "快速出图 · 日常创作"
      : "图像生成 · 原图编辑";
  const variantLabel = variant === "1k" ? "1K 版" : variant ? variant[0].toUpperCase() + variant.slice(1) : "标准版";
  return <button type="button" className="ec-model-card"
    title={`${modelId} · ${providerName || "当前供应商"}`}
    aria-label={`选择 ${modelId}，${description}`} aria-pressed={selected} onClick={onSelect}>
    <span className="ec-model-card__heading">
      <strong>{match ? `GPT Image ${match[1]}` : modelId}</strong>
      <span className="ec-model-card__check" aria-hidden="true">{selected && <Check size={10} strokeWidth={2.5} />}</span>
    </span>
    <span className="ec-model-card__variant">{variantLabel}</span>
    <span className="ec-model-card__description">{description}</span>
  </button>;
}
