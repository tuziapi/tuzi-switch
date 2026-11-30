import { useEffect, useState } from "react";
import { renderPoster, type PosterLayout } from "./ecommerce-poster";
import type { EcommerceItem } from "./ecommerce-jobs";
export function EcommercePosterEditor({
  item,
  onSave,
  onClose,
}: {
  item: EcommerceItem;
  onSave: (layout: PosterLayout, image: Blob) => Promise<void>;
  onClose: () => void;
}) {
  const [layout, setLayout] = useState<PosterLayout>(
    item.posterLayout || {
      title: "",
      subtitle: "",
      color: "#ffffff",
      background: "#163b58",
      position: "top",
      align: "left",
      scale: 1,
    },
  );
  const [preview, setPreview] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let live = true,
      url = "";
    const timer = window.setTimeout(() => {
      void renderPoster(item.originalImage || item.image!, layout)
        .then((blob) => {
          if (live) {
            url = URL.createObjectURL(blob);
            setPreview(url);
            setError("");
          }
        })
        .catch((e) => {
          if (live) setError(e.message);
        });
    }, 150);
    return () => {
      live = false;
      window.clearTimeout(timer);
      if (url) URL.revokeObjectURL(url);
    };
  }, [item, layout]);
  return (
    <div className="ec-poster-backdrop">
      <section
        role="dialog"
        aria-modal="true"
        aria-label="编辑图片文字"
        className="ec-poster-editor"
        onKeyDown={(e) => {
          if (e.key === "Escape" && !saving) onClose();
          if (e.key === "Tab") {
            const controls = Array.from(
              e.currentTarget.querySelectorAll<HTMLElement>(
                "button:not(:disabled),input,textarea,select",
              ),
            );
            const first = controls[0],
              last = controls.at(-1);
            if (e.shiftKey && document.activeElement === first) {
              e.preventDefault();
              last?.focus();
            }
            if (!e.shiftKey && document.activeElement === last) {
              e.preventDefault();
              first?.focus();
            }
          }
        }}
      >
        <header>
          <strong>编辑文字 · {item.label}</strong>
          <button autoFocus type="button" disabled={saving} onClick={onClose}>
            关闭
          </button>
        </header>
        <div className="ec-poster-body">
          {preview && <img src={preview} alt="文字排版预览" />}
          <div>
            <p>本地排版，不重新调用生图模型。原始图片保留。</p>
            {!item.posterLayout && <p>原图中已有的文字不能单独修改；此处添加可编辑的新文字层。</p>}
            <label>
              标题
              <textarea
                maxLength={100}
                value={layout.title}
                onChange={(e) =>
                  setLayout({ ...layout, title: e.target.value })
                }
              />
            </label>
            <label>
              副标题 / 参数
              <textarea
                maxLength={240}
                value={layout.subtitle}
                onChange={(e) =>
                  setLayout({ ...layout, subtitle: e.target.value })
                }
              />
            </label>
            <label>
              位置
              <select
                value={layout.position}
                onChange={(e) =>
                  setLayout({
                    ...layout,
                    position: e.target.value as "top" | "bottom",
                  })
                }
              >
                <option value="top">顶部</option>
                <option value="bottom">底部</option>
              </select>
            </label>
            <label>
              对齐
              <select
                value={layout.align}
                onChange={(e) =>
                  setLayout({
                    ...layout,
                    align: e.target.value as "left" | "center",
                  })
                }
              >
                <option value="left">左对齐</option>
                <option value="center">居中</option>
              </select>
            </label>
            <label>
              字号
              <input
                type="range"
                min="0.6"
                max="1.5"
                step="0.05"
                value={layout.scale}
                onChange={(e) =>
                  setLayout({ ...layout, scale: Number(e.target.value) })
                }
              />
            </label>
            <label>
              文字颜色
              <input
                type="color"
                value={layout.color}
                onChange={(e) =>
                  setLayout({ ...layout, color: e.target.value })
                }
              />
            </label>
            <label>
              底色
              <input
                type="color"
                value={layout.background}
                onChange={(e) =>
                  setLayout({ ...layout, background: e.target.value })
                }
              />
            </label>
            {error && <p role="alert">{error}</p>}
            <button
              type="button"
              disabled={saving}
              onClick={async () => {
                setSaving(true);
                try {
                  const image = await renderPoster(
                    item.originalImage || item.image!,
                    layout,
                  );
                  await onSave(layout, image);
                  onClose();
                } catch (e) {
                  setError(e instanceof Error ? e.message : "保存失败");
                } finally {
                  setSaving(false);
                }
              }}
            >
              保存排版
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => setLayout({ ...layout, title: "", subtitle: "" })}
            >
              移除文字层
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
