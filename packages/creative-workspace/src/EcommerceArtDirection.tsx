import {
  PRODUCT_CATEGORIES,
  VISUAL_STYLES,
  type ArtDirection,
} from "./ecommerce-art-direction";
export function EcommerceArtDirection({
  value,
  onChange,
  detail,
}: {
  value: ArtDirection;
  onChange: (next: ArtDirection) => void;
  detail: boolean;
}) {
  return (
    <section className="ec-art-direction" aria-label="商品品类与视觉效果">
      <details className="ecommerce-advanced ec-product-facts">
        <summary>
          商品资料<span>仅填写已确认的信息</span>
        </summary>
        <label>
          商品信息
          <textarea
            aria-label="已确认的商品资料"
            value={value.facts}
            maxLength={6000}
            onChange={(e) => onChange({ ...value, facts: e.target.value })}
            placeholder="名称、品牌、真实卖点、产地、规格/SKU、成分、工艺、储存或使用方式。请仅填写已确认的内容。"
          />
        </label>
      </details>
      <details className="ecommerce-advanced ec-visual-settings">
        <summary>
          品类与视觉效果{" "}
          <span>
            {PRODUCT_CATEGORIES.find((c) => c.id === value.category)?.label} ·{" "}
            {VISUAL_STYLES.find((s) => s.id === value.style)?.label}
          </span>
        </summary>
        <div className="ec-art-direction__fields">
          <label>
            商品品类
            <select
              aria-label="商品品类"
              value={value.category}
              onChange={(e) => onChange({ ...value, category: e.target.value })}
            >
              {PRODUCT_CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            视觉风格
            <select
              aria-label="视觉风格"
              value={value.style}
              onChange={(e) => onChange({ ...value, style: e.target.value })}
            >
              {VISUAL_STYLES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <p>
          {VISUAL_STYLES.find((s) => s.id === value.style)?.hint} ·
          以商品原色与包装为准{detail ? "，整套统一、每张独立构图。" : "。"}
        </p>
        <details className="ecommerce-advanced">
          <summary>文字与配色（选填）</summary>
          <div className="ec-art-direction__fields">
            <label>
              辅助色
              <input
                aria-label="详情页辅助色"
                type="color"
                value={value.brandColor}
                onChange={(e) =>
                  onChange({ ...value, brandColor: e.target.value })
                }
              />
            </label>
            <label>
              画面文字
              <select
                aria-label="画面文字"
                value={value.textMode}
                onChange={(e) =>
                  onChange({
                    ...value,
                    textMode: e.target.value as ArtDirection["textMode"],
                  })
                }
              >
                <option value="short">短标题与真实卖点</option>
                <option value="none">无新增文字，留白后期排版</option>
              </select>
            </label>
          </div>
          <p>
            生成效果取决于模型。上传商品包装及风格参考可提高一致性；文案和参数请逐张核对。
          </p>
        </details>
      </details>
    </section>
  );
}
