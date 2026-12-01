import { useEffect, useMemo, useState } from "react";
import type { EcommerceBatch } from "./ecommerce-jobs";
import {
  detailExportSections,
  stitchDetailImages,
} from "./ecommerce-detail-export";
export function EcommerceDetailExport({
  batch,
  batches,
  onSave,
}: {
  batch: EcommerceBatch;
  batches: EcommerceBatch[];
  onSave: (blob: Blob, name: string) => Promise<void>;
}) {
  const sections = useMemo(
    () => detailExportSections(batch, batches),
    [batch, batches],
  );
  const [order, setOrder] = useState(() => sections.map((s) => s.label));
  const [excluded, setExcluded] = useState<string[]>([]);
  const [choices, setChoices] = useState<Record<string, string>>({});
  const [width, setWidth] = useState(750);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(
    () =>
      setOrder((old) => [
        ...old.filter((label) => sections.some((s) => s.label === label)),
        ...sections.filter((s) => !old.includes(s.label)).map((s) => s.label),
      ]),
    [sections],
  );
  const arranged = order
    .map((label) => sections.find((s) => s.label === label))
    .filter((s): s is (typeof sections)[number] => Boolean(s));
  const selected = arranged
    .filter((s) => !excluded.includes(s.label))
    .flatMap((s) => {
      const candidate =
        s.candidates.find((c) => c.id === choices[s.label]) || s.candidates[0];
      return candidate ? [candidate.image] : [];
    });
  const move = (index: number, delta: number) =>
    setOrder((old) => {
      const next = [...old];
      [next[index], next[index + delta]] = [next[index + delta], next[index]];
      return next;
    });
  async function save() {
    setBusy(true);
    setMessage("");
    try {
      const result = await stitchDetailImages(selected, width);
      await onSave(
        result.blob,
        `商品详情-${result.width}x${result.height}.jpg`,
      );
      setMessage(
        `已交给保存流程：${result.width} × ${result.height} 像素，${selected.length} 个模块。请检查保存位置。`,
      );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "长图导出失败");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="ec-detail-export" aria-label="详情页整页导出">
      <details>
        <summary>
          详情页整页导出{" "}
          <small>{selected.length} 个已选模块 · 不额外调用模型</small>
        </summary>
        <p>
          选好每段图片与顺序，统一宽度、等比拼接；原图保留。单段重做后可在对应模块选择新结果。
        </p>
        {sections.some((s) => !s.candidates.length) && (
          <p role="status">尚有未完成模块，导出只包含已选的已保存图片。</p>
        )}
        <ol>
          {arranged.map((section, index) => (
            <li key={section.label}>
              <label>
                <input
                  type="checkbox"
                  aria-label={`导出${section.label}`}
                  disabled={busy || !section.candidates.length}
                  checked={
                    !excluded.includes(section.label) &&
                    Boolean(section.candidates.length)
                  }
                  onChange={(e) =>
                    setExcluded((old) =>
                      e.target.checked
                        ? old.filter((l) => l !== section.label)
                        : [...old, section.label],
                    )
                  }
                />
                {section.label}
              </label>
              {section.candidates.length > 1 && (
                <select
                  aria-label={`${section.label}导出版本`}
                  disabled={busy}
                  value={choices[section.label] || section.candidates[0]?.id}
                  onChange={(e) =>
                    setChoices((c) => ({
                      ...c,
                      [section.label]: e.target.value,
                    }))
                  }
                >
                  {section.candidates.map((c, i) => (
                    <option value={c.id} key={c.id}>
                      {c.replacement ? "重做" : "原方案"} · {i + 1}
                    </option>
                  ))}
                </select>
              )}
              <button
                type="button"
                aria-label={`上移${section.label}`}
                disabled={busy || index === 0}
                onClick={() => move(index, -1)}
              >
                ↑
              </button>
              <button
                type="button"
                aria-label={`下移${section.label}`}
                disabled={busy || index === arranged.length - 1}
                onClick={() => move(index, 1)}
              >
                ↓
              </button>
            </li>
          ))}
        </ol>
        <div className="ec-detail-export__actions">
          <label>
            导出宽度{" "}
            <select
              aria-label="详情长图宽度"
              disabled={busy}
              value={width}
              onChange={(e) => setWidth(Number(e.target.value))}
            >
              {[750, 1080, 1500].map((w) => (
                <option value={w} key={w}>
                  {w} px
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            disabled={busy || !selected.length}
            onClick={() => void save()}
          >
            {busy ? "正在拼接…" : "导出已选模块长图"}
          </button>
        </div>
        {message && <p role="status">{message}</p>}
      </details>
    </section>
  );
}
