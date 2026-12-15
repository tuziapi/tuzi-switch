import { createPortal } from "react-dom";
import { defaultPlannerModel, plannerImageSupport, readCodexPlanningImages } from "./ecommerce-planner-backend";
import { localCodex, requestCodexEcommerce } from "../upstream/packages/drawnix/src/services/text-chat/local-codex";
import { plannerInputKey, runDesignPlanner, type PlannerInput } from "./ecommerce-planner-run";
import { commercialDesignBrief } from "./ecommerce-commercial-design";
import type { ArtDirection } from "./ecommerce-art-direction";
import { EcommerceDesignReview } from "./EcommerceDesignReview";
import { useEffect, useLayoutEffect, useMemo, useState, useSyncExternalStore } from "react";
import { ecommercePlannerSessions, usePlannerSession, plannerField } from "./ecommerce-planner-session";
import { useConfiguredSelectableModels } from "../upstream/packages/drawnix/src/hooks/use-runtime-models";
import { ecommerceModelSelectionKey } from "./ecommerce-model-capabilities";
import { imagePayloadError } from "./ecommerce-image-input";
import {
  expandDesignDirection,
  type DesignDirection,
} from "./ecommerce-ai-plan";
import { getActiveInvocationPreset } from "../upstream/packages/drawnix/src/utils/settings-manager";
import { createSettingsInvocationPlanResolver } from "../upstream/packages/drawnix/src/services/provider-routing";
import { ASSISTANT_OPEN_SETTINGS } from "../upstream/packages/drawnix/src/services/assistant-account";
import {
  readEcommerceImage,
} from "./ecommerce-request";
export function EcommerceDesignPlanner({
  sessionKey,
  actionContainer,
  active = true,
  onManual,
  facts,
  sourceKey,
  sourceToken,
  context,
  files,
  styleFiles = [],
  artDirection,
  value,
  onChange,
  onGenerate,
  generationBlocked,
  generationError,
  imageModel,
}: {
  sessionKey: string;
  actionContainer?: HTMLElement | null;
  active?: boolean;
  onManual?: () => void;
  onGenerate: () => Promise<boolean | void>;
  generationBlocked: string;
  generationError: string;
  imageModel: string;
  facts: string;
  sourceKey: string;
  sourceToken: string;
  context: string;
  files: File[];
  styleFiles?: File[];
  artDirection?: ArtDirection;
  value: {
    direction: DesignDirection;
    editable: boolean;
    context: string;
    sourceKey?: string;
  } | null;
  onChange: (
    value: {
      direction: DesignDirection;
      editable: boolean;
      context: string;
      sourceKey?: string;
    } | null,
  ) => void;
}) {
  const configuredModels = useConfiguredSelectableModels("text");
  const models = useMemo(() => {
    if (!configuredModels.length) return [];
    const resolve = createSettingsInvocationPlanResolver();
    return configuredModels.filter(m => resolve("text", {
      profileId: m.sourceProfileId || null, modelId: m.id,
    }));
  }, [configuredModels]);
  const session = usePlannerSession(sessionKey);
  const [selected, setSelected] = plannerField(sessionKey, session, "selected");
  const preset = getActiveInvocationPreset()?.text.defaultModelRef;
  const needsImages = (session.includeImages && files.length > 0) || styleFiles.length > 0;
  const explicitModel = models.find(m => ecommerceModelSelectionKey(m) === selected);
  const model = explicitModel || defaultPlannerModel(models, preset, needsImages);
  const modelFallback = Boolean(selected && !explicitModel && model);
  const [source, setSource] = plannerField(sessionKey, session, "source");
  const codex = useSyncExternalStore(localCodex.subscribe, localCodex.getSnapshot);
  const codexModel = codex.models.find(m => m.id === codex.model);
  const ready = source === "supplier" ? Boolean(model) : codex.enabled && !codex.connecting && !codex.error && Boolean(codexModel);
  const [count, setCount] = plannerField(sessionKey, session, "count");
  const [editable, setEditable] = plannerField(sessionKey, session, "editable");
  const [planEditable, setPlanEditable] = plannerField(sessionKey, session, "planEditable");
  const [plan, setPlan] = plannerField(sessionKey, session, "plan");
  const [planContext, setPlanContext] = plannerField(sessionKey, session, "planContext");
  const [progress, setProgress] = plannerField(sessionKey, session, "progress");
  const [error, setError] = plannerField(sessionKey, session, "error");
  const [includeImages, setIncludeImages] = plannerField(sessionKey, session, "includeImages");
  const [allowServingSuggestion, setAllowServingSuggestion] = plannerField(sessionKey, session, "allowServingSuggestion");
  const [reviewOpen, setReviewOpen] = plannerField(sessionKey, session, "reviewOpen");
  const [openModules, setOpenModules] = plannerField(sessionKey, session, "openModules");
  const [settingsOpen, setSettingsOpen] = plannerField(sessionKey, session, "settingsOpen");
  const busy = session.busy;
  const [activeModuleId, setActiveModuleId] = useState("");
  const [showAllModules, setShowAllModules] = useState(false);
  useLayoutEffect(() => {
    ecommercePlannerSessions.bindProduct(sessionKey, sourceToken);
  }, [sessionKey, sourceToken]);
  const capabilityError = needsImages && (source === "codex" ? codexModel?.supportsImages === false : plannerImageSupport(model) === "no")
    ? "所选策划模型明确不支持图片，请选择支持识图的模型；不会自动忽略商品原图。" : "";

  useEffect(() => {
    if (value && value.editable !== editable) setEditable(value.editable);
  }, [value?.editable]);
  const planningInput: PlannerInput = {
    facts, context, moduleCount: count, imageCount: includeImages ? files.length : 0,
    styleImageCount: styleFiles.length, category: artDirection?.category,
    style: artDirection?.style, allowServingSuggestion, editable, textMode: artDirection?.textMode,
  };
  const planningKey = plannerInputKey(planningInput, source === "codex" ? `codex:${codex.model}:${codex.effort || ""}` : `supplier:${model ? ecommerceModelSelectionKey(model) : ""}`, [...(includeImages ? files : []), ...styleFiles]);
  const resumable = session.checkpoint?.key === planningKey && (session.checkpoint.plan.directions.length < 3 || session.checkpoint.plan.directions.some(d => d.modules.length < count));
  const generate = async (fresh = false) => {
    if (ecommercePlannerSessions.get(sessionKey).busy || !ready || !sourceKey) return;
    if (capabilityError) { setError(capabilityError); return; }
    const productFiles = includeImages ? files : [];
    const planningFiles = [...productFiles, ...styleFiles];
    if (imagePayloadError(planningFiles)) {
      setError(imagePayloadError(planningFiles));
      return;
    }
    if (includeImages && !files.length) {
      setError("请先上传商品原图；若只需要文字策划，请主动取消原图分析。");
      return;
    }
    if (!facts.trim() && !includeImages) {
      setError("请先填写商品介绍和已知卖点，避免策划凭空补充商品信息。");
      return;
    }
    const abort = ecommercePlannerSessions.begin(sessionKey);
    if (!abort) return;
    setProgress(
      includeImages
        ? `正在读取 ${files.length} 张商品原图…`
        : "正在准备商品资料…",
    );
    setError("");
    setReviewOpen(false);
    let completedThisRun = false;
    try {
      const codexSelection = source === "codex" ? localCodex.selection() : undefined;
      if (source === "codex" && !codexSelection) throw new Error("请先连接本地 Codex。");
      const references = source === "codex"
        ? await readCodexPlanningImages(planningFiles, abort.signal)
        : planningFiles.length ? await Promise.all(
            planningFiles.map((f) => readEcommerceImage(f, abort.signal)),
          )
        : undefined;
      const { executorFactory } = await import(
        "../upstream/packages/drawnix/src/services/media-executor"
      );
      abort.signal.throwIfAborted();
      setProgress(
        includeImages
          ? "正在理解商品原图并策划多套方案…"
          : "正在根据商品资料策划多套方案…",
      );
      await runDesignPlanner({
        input: planningInput, references, signal: abort.signal,
        previous: !fresh && resumable ? {
          ...session.checkpoint!.plan,
          directions: session.checkpoint!.plan.directions.map(direction =>
            value?.direction.id === direction.id ? value.direction
              : session.plan?.directions.find(d => d.id === direction.id) || direction),
        } : undefined,
        request: (prompt, referenceImages, signal) => codexSelection
          ? requestCodexEcommerce({ selected: codexSelection, prompt, images: referenceImages || [], signal })
          : executorFactory.getFallbackExecutor().generateText({
          model: model!.id,
          modelRef: { profileId: model!.sourceProfileId || null, modelId: model!.id },
          prompt, referenceImages,
          params: { max_tokens: 16384, response_format: { type: "json_object" }, response_mime_type: "application/json" },
        }, { signal }),
        onProgress: message => { ecommercePlannerSessions.renewDeadline(sessionKey, abort); setProgress(message); },
        onCheckpoint: parsed => {
          if (!ecommercePlannerSessions.owns(sessionKey, abort) || abort.signal.aborted) return;
          if (ecommercePlannerSessions.get(sessionKey).productToken !== sourceToken) throw new Error("商品资料或图片已变更，旧策划响应未采用，请重新策划。");
          const current = ecommercePlannerSessions.get(sessionKey);
          const retained = (completedThisRun || (!fresh && resumable)) && current.checkpoint?.key === planningKey
            ? ecommercePlannerSessions.getDrafts()[sessionKey]?.direction : undefined;
          completedThisRun = true;
          setPlan(parsed);
          setPlanEditable(editable);
          const nextContext = `${commercialDesignBrief({ category: artDirection?.category, style: artDirection?.style, allowServingSuggestion })}\n${context}\n风格参考分析（仅视觉方法）：${parsed.styleObservations.join("；")}\n用户商品资料：${facts || "未提供，不得补造"}\n原图观察（仅外观参考，未经用户核实的参数不得用于宣传）：${parsed.imageObservations.join("；")}\n待核对、不得视为已知事实：${parsed.missingFacts.join("；")}`;
          setPlanContext(nextContext);
          ecommercePlannerSessions.patch(sessionKey, { checkpoint: { key: planningKey, plan: parsed }, planSourceKey: sourceKey });
          ecommercePlannerSessions.setDraft(sessionKey, {
            direction: retained ? parsed.directions.find(d => d.id === retained.id) || retained : parsed.directions[0], editable, context: nextContext, sourceKey,
          });
        },
      });
      setOpenModules({});
      setReviewOpen(true);
    } catch (cause) {
      if (!ecommercePlannerSessions.owns(sessionKey, abort)) return;
      if (abort.signal.aborted)
        setError(ecommercePlannerSessions.get(sessionKey).productToken !== sourceToken ? "商品资料或图片已变更，旧策划已停止，请重新策划。" : abort.signal.reason?.name === "TimeoutError"
          ? "本批策划等待已达 10 分钟，现有方案已保留；服务端可能仍在处理，请核对调用记录后再重试。"
          : "策划已停止，现有方案已保留。可重新发起。");
      else
        setError(
          cause instanceof Error
            ? cause.message
            : "策划失败，请检查文字模型配置。",
        );
    } finally {
      if ((completedThisRun || (!fresh && resumable)) && ecommercePlannerSessions.get(sessionKey).productToken === sourceToken) setReviewOpen(true);
      ecommercePlannerSessions.finish(sessionKey, abort);
    }
  };
  const update = (patch: Partial<DesignDirection>) =>
    value &&
    onChange({ ...value, direction: { ...value.direction, ...patch } });
  const total =
    value?.direction.modules
      .filter((m) => m.selected)
      .reduce((n, m) => n + m.count, 0) || 0;
  const currentModuleId = value?.direction.modules.some(module => module.id === activeModuleId)
    ? activeModuleId : value?.direction.modules[0]?.id;
  const actions = <div className="ec-planner-actions">
      <button
        type="button"
        className={value ? "ec-replan" : "ec-ai-primary"}
        disabled={busy || !ready || !sourceKey || !!capabilityError}
        onClick={() => void generate()}
      >
        {busy ? "正在策划设计方向…" : resumable ? "继续策划剩余方向" : value ? "重新策划" : "AI 帮我设计"}
      </button>
      <small>策划来源：{source === "codex" ? `本地 Codex · ${codexModel?.name || "待连接"}` : `供应商 · ${model?.label || model?.id || "待配置"}`}</small>
      {(value || plan) && (
        <div className="ec-ai-review-summary">
          <div>
            <strong>{value?.direction.name || "策划方案已就绪"}</strong>
            <small>
              {value ? `已选 ${total} 张 · 提示词可修改` : "查看方案后确认生成"}
            </small>
          </div>
          <button
            type="button"
            className="ec-ai-primary"
            disabled={busy}
            onClick={() => setReviewOpen(true)}
          >
            查看并编辑提示词
          </button>
        </div>
      )}
      {busy && (
        <button type="button" onClick={() => ecommercePlannerSessions.stop(sessionKey)}>
          停止策划
        </button>
      )}
    {busy && <small role="status">{progress}</small>}
  </div>;
  return (
    <section className="ec-ai-planner" aria-label="AI整套策划">
      {active && (actionContainer ? createPortal(actions, actionContainer) : actions)}
      <details className="ecommerce-advanced ec-planner-settings" open={settingsOpen} onToggle={event => {
        const next = event.currentTarget.open;
        if (ecommercePlannerSessions.get(sessionKey).settingsOpen !== next) setSettingsOpen(next);
      }}>
        <summary>策划设置 <span>{count} 张 · {artDirection?.textMode === "none" ? "无新增文字" : editable ? "可编辑文字" : "商业整图"}</span></summary>
      <label>策划来源
        <select aria-label="策划来源" value={source} disabled={busy} onChange={e => { setSource(e.target.value as "supplier" | "codex"); setError(""); }}>
          <option value="supplier">供应商模型</option><option value="codex">本地 Codex CLI</option>
        </select>
      </label>
      {source === "codex" && <div className="ec-codex-planner">
        <button type="button" disabled={busy || codex.connecting || !!codex.running} onClick={() => void localCodex.connect()}>
          {codex.connecting ? "正在连接…" : codex.enabled ? "重新检测 Codex" : "一键连接 Codex"}
        </button>
        {codex.enabled && <label>Codex 模型<select aria-label="Codex 策划模型" value={codex.model} disabled={busy || !!codex.running} onChange={e => localCodex.select(e.target.value)}>
          {codex.models.map(m => <option key={m.id} value={m.id}>{m.name || m.id}{m.supportsImages ? " · 支持图片" : " · 仅文字"}</option>)}
        </select></label>}
        {!!codexModel?.efforts.length && <label>思考强度<select aria-label="Codex 思考强度" disabled={busy || !!codex.running} value={codex.effort || ""} onChange={e => localCodex.setEffort(e.target.value)}>
          {!codex.effort && <option value="" disabled>默认</option>}
          {codexModel.efforts.map(e => <option key={e} value={e}>{e}</option>)}
        </select></label>}
        <small>使用本机 Codex 的登录与配置，仅用于理解原图和策划。确认后仍使用所选生图模型生成图片。</small>
        {codex.error && <p role="alert">{codex.error}</p>}
      </div>}
      <div className="ecommerce-fields">
        {source === "supplier" && <label>
          策划文字模型
          <select
            aria-label="策划文字模型"
            value={model ? ecommerceModelSelectionKey(model) : selected}
            disabled={busy}
            onChange={(e) => {
              setSelected(e.target.value);
              setError("");
            }}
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
        </label>}
        <label>
          每套模块数
          <select
            value={count}
            disabled={busy}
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
      {artDirection?.textMode !== "none" && <>
      <label>
        文字方式
        <select
          aria-label="文字方式"
          value={editable ? "editable" : "direct"}
          disabled={busy}
          onChange={(e) => {
            const next = e.target.value === "editable";
            setEditable(next);
            if (value) onChange({ ...value, editable: next });
          }}
        >
          <option value="editable">可编辑文字排版</option>
          <option value="direct">商业广告整图设计（推荐）</option>
        </select>
      </label>
      <small>
        {editable
          ? "生成后可调整标题排版；两种模式都支持在策划弹窗中编辑提示词。"
          : "将字体、卖点与商品一起策划生成；成图文字需核对。已有方案切换模式后建议重新策划。"}
      </small>
      </>}
      <label className="ec-ai-check">
        <input
          type="checkbox"
          checked={includeImages}
          disabled={busy}
          onChange={(e) => setIncludeImages(e.target.checked)}
        />
        基于商品原图理解与资料策划（需模型支持识图）
      </label>
      <small>
        {includeImages
          ? `将发送 ${files.length} 张商品原图和商品资料；不会把风格参考图当作商品事实。`
          : "仅依据文字资料策划，不分析商品原图。"}
      </small>
      <small>
        另附 {styleFiles.length}{" "}
        张效果参考，只学习构图、光影和排版。请将目标广告放在“风格参考图”，不要混入商品原图。
      </small>
      {(!artDirection ||
        ["general", "seafood", "food", "produce"].includes(
          artDirection.category,
        )) && (
        <label className="ec-ai-check">
          <input
            type="checkbox"
            checked={allowServingSuggestion}
            disabled={busy}
            onChange={(e) => setAllowServingSuggestion(e.target.checked)}
          />
          允许食品食用场景示意（不改变实际售卖状态）
        </label>
      )}
      </details>
      {!busy && resumable && <button type="button" onClick={() => void generate(true)}>重新策划全部方向</button>}
      {busy && (
        <p role="status" className="ec-ai-progress">
          {progress}
          <small>切换页面会继续策划，返回后可查看方案。可主动停止，每批最长等待 10 分钟，超时不会自动重试。</small>
        </p>
      )}
      {modelFallback && <p role="status">原先选择的模型已不可用，已回到默认模型：{model?.label || model?.id}。点击策划才会发送请求。</p>}
      {capabilityError && <p role="alert">{capabilityError}</p>}
      {source === "supplier" && needsImages && plannerImageSupport(model) === "unknown" && <small>供应商目录未声明此模型的识图能力；请核对返回的原图理解，不会自动改为纯文字请求。</small>}
      {source === "codex" && !ready && !busy && <p>请展开策划设置，连接本地 Codex 并选择可用模型。</p>}
      {error && (
        <div role="alert" className="ec-ai-error">
          <strong>本次策划未完成</strong>
          <p>{error}</p>
          {/策划结果|方案|模块|主体|商品|被截断/.test(error) ? <button type="button" disabled={busy || !ready || !sourceKey || !!capabilityError} onClick={() => void generate()}>重新策划未完成内容</button> : <button type="button" disabled={busy || (source === "codex" && (codex.connecting || !!codex.running))}
            onClick={() => source === "codex" ? void localCodex.connect() : window.dispatchEvent(new CustomEvent(ASSISTANT_OPEN_SETTINGS))}>
            {source === "codex" ? "重新连接 Codex" : "检查模型配置"}
          </button>}
        </div>
      )}
      <small>
        提供 3 个设计方向，修改后再确认生图。策划可能计费，已完成内容自动保留。
      </small>
      {source === "supplier" && !model && <p>请在创作配置中添加文字模型。生图模型不能代替策划模型。</p>}
      {reviewOpen && active && (
        <EcommerceDesignReview
          total={total}
          imageModel={imageModel}
          blocked={(busy ? "正在补齐策划，请完成或停止后再生成。" : "") || generationBlocked || (!value ? "请先选择设计方向。" : "")}
          error={generationError || error}
          onClose={() => setReviewOpen(false)}
          onGenerate={onGenerate}
        >
          {plan && (
            <>
              {!!plan.imageObservations.length && (
                <details className="ec-ai-observations">
                  <summary>原图理解 · 请先核对</summary>
                  <ul>
                    {plan.imageObservations.map((text, index) => (
                      <li key={index}>{text}</li>
                    ))}
                  </ul>
                </details>
              )}
              {!!plan.styleObservations.length && (
                <details className="ec-ai-observations">
                  <summary>风格参考 · 视觉迁移方案</summary>
                  <ul>
                    {plan.styleObservations.map((text, index) => (
                      <li key={index}>{text}</li>
                    ))}
                  </ul>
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
                    onClick={() => {
                      if (value?.direction.id === d.id) return;
                      // Keep each direction's edits while comparing alternatives.
                      setPlan(
                        (current) =>
                          current && {
                            ...current,
                            directions: current.directions.map((item) =>
                              item.id === value?.direction.id
                                ? value.direction
                                : item,
                            ),
                          },
                      );
                      onChange({
                        direction: d,
                        editable: planEditable,
                        context: planContext,
                        sourceKey: session.planSourceKey || undefined,
                      });
                      setOpenModules({});
                      setActiveModuleId("");
                      setShowAllModules(false);
                    }}
                  >
                    <i style={{ background: d.palette || "#e5e7eb" }} title={d.palette || "未指定主色，按视觉规范与提示词生成"} />
                    <strong>{d.name}</strong>
                    <span>{d.description}</span>
                  </button>
                ))}
              </div>
              {!!plan.missingFacts.length && (
                <details>
                  <summary>
                    待核对的商品资料（{plan.missingFacts.length}）
                  </summary>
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
                <button
                  type="button"
                  onClick={() => {
                    if (onManual) onManual();
                    else onChange(null);
                    setReviewOpen(false);
                  }}
                >
                  返回手动规划
                </button>
              </div>
              <p>
                已选 {value.direction.modules.filter((m) => m.selected).length}{" "}
                个模块，共 {total}{" "}
                张。使用策划时的商品资料；资料变更请重新策划。
              </p>
              <small>
                每张提示词均可修改，修改自动保存在本机，并用于下一次生成；已经提交的任务不受影响。
              </small>
              <div className="ec-ai-bulk">
                <label>
                  每模块方案数
                  <select
                    aria-label="统一方案数"
                    value={
                      new Set(value.direction.modules.map((m) => m.count))
                        .size === 1
                        ? value.direction.modules[0]?.count
                        : ""
                    }
                    onChange={(e) =>
                      update({
                        modules: value.direction.modules.map((m) => ({
                          ...m,
                          count: Number(e.target.value),
                        })),
                      })
                    }
                  >
                    <option value="" disabled>
                      分别设置
                    </option>
                    {[1, 2, 3, 4].map((n) => (
                      <option key={n} value={n}>
                        {n} 张
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  onClick={() =>
                    update({
                      modules: value.direction.modules.map((m) => ({
                        ...m,
                        selected: true,
                      })),
                    })
                  }
                >
                  全选模块
                </button>
                <button
                  type="button"
                  onClick={() =>
                    update({
                      modules: value.direction.modules.map((m, i) => ({
                        ...m,
                        selected: i === 0,
                      })),
                    })
                  }
                >
                  仅选首图
                </button>
                <button
                  type="button"
                  onClick={() => { setShowAllModules(true); setOpenModules(Object.fromEntries(value.direction.modules.map(m => [m.id, true]))); }}
                >
                  展开全部提示词
                </button>
                <button
                  type="button"
                  onClick={() => { setShowAllModules(false); setOpenModules({}); }}
                >
                  收起全部
                </button>
              </div>
              <div className="ec-module-workspace">
                <nav className="ec-module-list" aria-label="方案图片清单">
                  {value.direction.modules.map((m, index) => <div key={m.id}>
                    <input type="checkbox" aria-label={`选择${m.label}`} checked={m.selected} onChange={event => update({ modules: value.direction.modules.map(x => x.id === m.id ? { ...x, selected: event.target.checked } : x) })} />
                    <button type="button" aria-pressed={m.id === currentModuleId} onClick={() => { setActiveModuleId(m.id); setShowAllModules(false); setOpenModules(current => ({ ...current, [m.id]: true })); }}>
                      <span>{String(index + 1).padStart(2, "0")} · {m.label}</span><small>{m.selected ? `${m.count} 张` : "不生成"}</small>
                    </button>
                  </div>)}
                </nav>
                <div className="ec-module-editor">
              {value.direction.modules.map((m, index) => (
                <details
                  key={m.id}
                  className="ec-ai-module"
                  hidden={!showAllModules && m.id !== currentModuleId}
                  open={openModules[m.id] ?? index === 0}
                  onToggle={(event) => {
                    const open = event.currentTarget.open;
                    setOpenModules((current) =>
                      current[m.id] === open
                        ? current
                        : { ...current, [m.id]: open },
                    );
                  }}
                >
                  <summary>
                    <span>
                      {m.selected ? "✓" : "○"} {m.label} · {m.count} 张
                    </span>
                    <span className="ec-ai-module__action">
                      查看 / 编辑提示词
                    </span>
                  </summary>
                  <label className="ec-ai-check">
                    <input
                      type="checkbox"
                      checked={m.selected}
                      onChange={(e) =>
                        update({
                          modules: value.direction.modules.map((x, i) =>
                            i === index
                              ? { ...x, selected: e.target.checked }
                              : x,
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
                  {artDirection?.textMode === "none" && <small>已选择无新增文字；本次不添加标题、副标题或本地文字层。</small>}
                  {(["prompt", "title", "subtitle"] as const).filter(key => artDirection?.textMode !== "none" || key === "prompt").map((key) => (
                    <label
                      key={key}
                      className={`ec-ai-field ec-ai-field--${key}`}
                    >
                      {
                        {
                          title: "标题",
                          subtitle: "副标题 / 卖点",
                          prompt: "本张提示词",
                        }[key]
                      }
                      <textarea
                        aria-label={`${m.label} · ${{ title: "标题", subtitle: "副标题", prompt: "提示词" }[key]}`}
                        value={m[key]}
                        rows={key === "prompt" ? 7 : 2}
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
                  <details className="ec-ai-final-prompt">
                    <summary>查看实际发送的完整提示词</summary>
                    <small>
                      包含商品资料、统一风格、当前模块内容与文字模式。上方编辑后，这里同步更新。
                    </small>
                    {m.prompt.trim() ? (
                      expandDesignDirection(
                        {
                          ...value.direction,
                          modules: [{ ...m, selected: true }],
                        },
                        value.context,
                        value.editable,
                        artDirection?.textMode,
                      ).map((item, i) => (
                        <label key={i}>
                          {item.label}
                          <textarea
                            aria-label={`${m.label} · 完整提示词 ${i + 1}`}
                            value={item.prompt}
                            readOnly
                            rows={8}
                          />
                        </label>
                      ))
                    ) : (
                      <p>请先填写本张提示词。</p>
                    )}
                  </details>
                </details>
              ))}
                </div>
              </div>
            </>
          )}
        </EcommerceDesignReview>
      )}
    </section>
  );
}
