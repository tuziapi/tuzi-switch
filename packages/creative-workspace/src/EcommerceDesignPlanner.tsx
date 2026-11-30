import { useEffect, useRef, useState } from "react";
import { useSelectableModels } from "../upstream/packages/drawnix/src/hooks/use-runtime-models";
import { ecommerceModelSelectionKey } from "./ecommerce-model-capabilities";
import {
  designPlannerPrompt,
  parseDesignPlan,
  type DesignDirection,
  type DesignPlan,
} from "./ecommerce-ai-plan";
import { getActiveInvocationPreset } from "../upstream/packages/drawnix/src/utils/settings-manager";
import {
  readEcommerceImage,
  waitForEcommerceRequest,
} from "./ecommerce-request";
export function EcommerceDesignPlanner({
  facts,
  context,
  files,
  value,
  onChange,
}: {
  facts: string;
  context: string;
  files: File[];
  value: {
    direction: DesignDirection;
    editable: boolean;
    context: string;
  } | null;
  onChange: (
    value: {
      direction: DesignDirection;
      editable: boolean;
      context: string;
    } | null,
  ) => void;
}) {
  const models = useSelectableModels("text");
  const [selected, setSelected] = useState("");
  const preset = getActiveInvocationPreset()?.text.defaultModelRef;
  const preferred = models.find(
    (m) =>
      m.id === preset?.modelId &&
      (!preset?.profileId || m.sourceProfileId === preset.profileId),
  );
  const model = selected
    ? models.find((m) => ecommerceModelSelectionKey(m) === selected)
    : preferred || models[0];
  const [count, setCount] = useState(8);
  const [plan, setPlan] = useState<DesignPlan | null>(null);
  const [planContext, setPlanContext] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [includeImages, setIncludeImages] = useState(true);
  const controller = useRef<AbortController>();
  useEffect(() => () => controller.current?.abort(), []);
  const generate = async () => {
    if (controller.current || !model) return;
    if (includeImages && !files.length) {
      setError("请先上传商品原图；若只需要文字策划，请主动取消原图分析。");
      return;
    }
    if (!facts.trim() && !includeImages) {
      setError("请先填写商品介绍和已知卖点，避免策划凭空补充商品信息。");
      return;
    }
    const abort = new AbortController();
    controller.current = abort;
    setBusy(true);
    setError("");
    const timer = window.setTimeout(() => abort.abort(), 120000);
    try {
      const references = includeImages
        ? await Promise.all(
            files.map((f) => readEcommerceImage(f, abort.signal)),
          )
        : undefined;
      const { executorFactory } = await import(
        "../upstream/packages/drawnix/src/services/media-executor"
      );
      abort.signal.throwIfAborted();
      const result = await waitForEcommerceRequest(
        executorFactory.getFallbackExecutor().generateText(
          {
            model: model.id,
            modelRef: {
              profileId: model.sourceProfileId || null,
              modelId: model.id,
            },
            prompt: designPlannerPrompt({ facts, context, moduleCount: count, imageCount: references?.length || 0 }),
            referenceImages: references,
          },
          { signal: abort.signal },
        ),
        abort.signal,
      );
      abort.signal.throwIfAborted();
      const parsed = parseDesignPlan(result.content);
      if (includeImages && !parsed.imageObservations.length)
        throw new Error("策划未返回原图理解，请确认文字模型支持识图后重试；未提交生图任务。");
      setPlan(parsed);
      setPlanContext(`${context}\n用户商品资料：${facts || "未提供，不得补造"}\n原图观察（仅外观参考，未经用户核实的参数不得用于宣传）：${parsed.imageObservations.join("；")}\n待核对、不得视为已知事实：${parsed.missingFacts.join("；")}`);
      // Retain an existing selection until the user explicitly selects a replacement.
    } catch (cause) {
      if (abort.signal.aborted)
        setError("策划已停止或超时；现有方案保留，可重新发起。");
      else
        setError(
          cause instanceof Error
            ? cause.message
            : "策划失败，请检查文字模型配置。",
        );
    } finally {
      window.clearTimeout(timer);
      controller.current = undefined;
      setBusy(false);
    }
  };
  const update = (patch: Partial<DesignDirection>) =>
    value &&
    onChange({ ...value, direction: { ...value.direction, ...patch } });
  const total =
    value?.direction.modules
      .filter((m) => m.selected)
      .reduce((n, m) => n + m.count, 0) || 0;
  return (
    <section className="ec-ai-planner" aria-label="AI整套策划">
      <div className="ec-section-heading">
        <strong>AI 整套策划</strong>
        <small>多条提示词 · 一键批量出图</small>
      </div>
      <div className="ecommerce-fields">
        <label>
          策划文字模型
          <select
            aria-label="策划文字模型"
            value={model ? ecommerceModelSelectionKey(model) : selected}
            onChange={(e) => setSelected(e.target.value)}
          >
            <option value="" disabled>
              请选择可用文字模型
            </option>
            {models.map((m) => (
              <option
                key={ecommerceModelSelectionKey(m)}
                value={ecommerceModelSelectionKey(m)}
              >
                {m.label || m.id} · {m.sourceProfileName || "默认配置"}
              </option>
            ))}
          </select>
        </label>
        <label>
          每套模块数
          <select
            value={count}
            onChange={(e) => setCount(Number(e.target.value))}
          >
            {[4, 6, 8, 10, 12].map((n) => (
              <option key={n} value={n}>
                {n} 张
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="ec-ai-check">
        <input
          type="checkbox"
          checked={includeImages}
          onChange={(e) => setIncludeImages(e.target.checked)}
        />
        基于商品原图理解与资料策划（需模型支持识图）
      </label>
      <small>{includeImages ? `将发送 ${files.length} 张商品原图和商品资料；不会把风格参考图当作商品事实。` : "仅依据文字资料策划，不分析商品原图。"}</small>
      <button
        type="button"
        className="ec-ai-primary"
        disabled={busy || !model}
        onClick={() => void generate()}
      >
        {busy ? "正在策划设计方向…" : "AI 帮我设计"}
      </button>
      {busy && (
        <button type="button" onClick={() => controller.current?.abort()}>
          停止策划
        </button>
      )}
      <small>调用已配置的文字模型，可能计费；选择方案后再点击生成图片。</small>
      {!model && <p>请在创作配置中添加文字模型。生图模型不能代替策划模型。</p>}
      {error && <p role="alert">{error}</p>}
      {plan && (
        <>
          {!!plan.imageObservations.length && (
            <details open className="ec-ai-observations">
              <summary>原图理解 · 请先核对</summary>
              <ul>{plan.imageObservations.map((text, index) => <li key={index}>{text}</li>)}</ul>
            </details>
          )}
          <div className="ec-ai-directions">
            {plan.directions.map((d) => (
              <button
                type="button"
                key={d.id}
                aria-pressed={
                  value?.direction.id === d.id &&
                  value.direction.name === d.name
                }
                onClick={() =>
                  onChange({
                    direction: d,
                    editable: true,
                    context: planContext,
                  })
                }
              >
                <i style={{ background: d.palette }} />
                <strong>{d.name}</strong>
                <span>{d.description}</span>
              </button>
            ))}
          </div>
          {!!plan.missingFacts.length && (
            <details>
              <summary>待核对的商品资料（{plan.missingFacts.length}）</summary>
              <ul>
                {plan.missingFacts.map((f, i) => (
                  <li key={i}>{f}</li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
      {value && (
        <>
          <div className="ec-section-heading">
            <strong>{value.direction.name}</strong>
            <button type="button" onClick={() => onChange(null)}>
              返回手动规划
            </button>
          </div>
          <label>
            文字方式
            <select
              value={value.editable ? "editable" : "direct"}
              onChange={(e) =>
                onChange({ ...value, editable: e.target.value === "editable" })
              }
            >
              <option value="editable">可编辑文字排版</option>
              <option value="direct">模型整图直出</option>
            </select>
          </label>
          <p>
            已选 {value.direction.modules.filter((m) => m.selected).length}{" "}
            个模块，共 {total} 张。使用策划时的商品资料；资料变更请重新策划。
          </p>
          <div className="ec-ai-bulk">
            <label>每模块方案数
              <select aria-label="统一方案数" value={new Set(value.direction.modules.map(m => m.count)).size === 1 ? value.direction.modules[0]?.count : ""}
                onChange={e => update({ modules: value.direction.modules.map(m => ({ ...m, count: Number(e.target.value) })) })}>
                <option value="" disabled>分别设置</option>
                {[1, 2, 3, 4].map(n => <option key={n} value={n}>{n} 张</option>)}
              </select>
            </label>
            <button type="button" onClick={() => update({ modules: value.direction.modules.map(m => ({ ...m, selected: true })) })}>全选模块</button>
            <button type="button" onClick={() => update({ modules: value.direction.modules.map((m, i) => ({ ...m, selected: i === 0 })) })}>仅选首图</button>
          </div>
          {value.direction.modules.map((m, index) => (
            <details key={m.id} className="ec-ai-module">
              <summary>
                {m.selected ? "✓" : "○"} {m.label} · {m.count} 张
              </summary>
              <label className="ec-ai-check">
                <input
                  type="checkbox"
                  checked={m.selected}
                  onChange={(e) =>
                    update({
                      modules: value.direction.modules.map((x, i) =>
                        i === index ? { ...x, selected: e.target.checked } : x,
                      ),
                    })
                  }
                />
                生成此模块
              </label>
              <label>
                方案数
                <select
                  value={m.count}
                  onChange={(e) =>
                    update({
                      modules: value.direction.modules.map((x, i) =>
                        i === index
                          ? { ...x, count: Number(e.target.value) }
                          : x,
                      ),
                    })
                  }
                >
                  {[1, 2, 3, 4].map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
              </label>
              {(["title", "subtitle", "prompt"] as const).map((key) => (
                <label key={key}>
                  {
                    {
                      title: "标题",
                      subtitle: "副标题 / 卖点",
                      prompt: "本张提示词",
                    }[key]
                  }
                  <textarea
                    value={m[key]}
                    maxLength={
                      key === "prompt" ? 4000 : key === "title" ? 100 : 240
                    }
                    onChange={(e) =>
                      update({
                        modules: value.direction.modules.map((x, i) =>
                          i === index ? { ...x, [key]: e.target.value } : x,
                        ),
                      })
                    }
                  />
                </label>
              ))}
            </details>
          ))}
        </>
      )}
    </section>
  );
}
