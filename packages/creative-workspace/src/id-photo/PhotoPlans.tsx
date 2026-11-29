import { Plus, Pencil, Trash2 } from "lucide-react";
import type { PhotoRecipe } from "./catalog";
import {
  MAX_PHOTO_PLANS,
  photoPlanSummary,
  type PhotoPlan,
  type PhotoOutputMode,
} from "./plans";

export function PhotoPlans({
  mode,
  onMode,
  plans,
  onChange,
  recipe,
  count,
  onCount,
  onEdit,
  editingId,
  onAdd,
  onUpdate,
  error,
}: {
  mode: PhotoOutputMode;
  onMode: (mode: PhotoOutputMode) => void;
  plans: PhotoPlan[];
  onChange: (plans: PhotoPlan[]) => void;
  recipe: PhotoRecipe;
  count: number;
  onCount: (count: number) => void;
  onEdit: (plan: PhotoPlan) => void;
  editingId: string;
  onAdd: (patch?: Partial<PhotoRecipe>, name?: string) => void;
  onUpdate: () => void;
  error: string;
}) {
  const patch = (id: string, changes: Partial<PhotoPlan>) =>
    onChange(plans.map((p) => (p.id === id ? { ...p, ...changes } : p)));
  const total =
    mode === "single"
      ? count
      : plans.filter((p) => p.enabled).reduce((n, p) => n + p.count, 0);
  return (
    <section className="idp-section idp-plans" aria-label="出图方案">
      <h2>
        <span>05</span>选择出图方案
      </h2>
      <div className="idp-output-mode" role="group" aria-label="出图方式">
        <button
          type="button"
          aria-pressed={mode === "single"}
          onClick={() => onMode("single")}
        >
          单一方案
        </button>
        <button
          type="button"
          aria-pressed={mode === "separate"}
          onClick={() => onMode("separate")}
        >
          多方案分别出图
        </button>
      </div>
      <label>
        候选张数
        <select value={count} onChange={(e) => onCount(Number(e.target.value))}>
          {[1, 2, 3, 4].map((n) => (
            <option key={n} value={n}>
              {n} 张{mode === "separate" ? " / 新增方案" : ""}
            </option>
          ))}
        </select>
      </label>
      {mode === "separate" && (
        <>
          <p className="idp-hint">
            将上方尺寸、底色、服装等设置加入方案。勾选的方案分别生成，不会拼成一张图。
          </p>
          <div className="idp-plan-actions">
            <button
              type="button"
              className="idp-secondary"
              disabled={plans.length >= MAX_PHOTO_PLANS}
              onClick={() => onAdd()}
            >
              <Plus size={14} />
              添加当前设置
            </button>
            {!!editingId && (
              <button
                type="button"
                className="idp-secondary"
                onClick={onUpdate}
              >
                保存到正在编辑的方案
              </button>
            )}
          </div>
          <details className="idp-plan-presets">
            <summary>快捷添加常用组合</summary>
            <p className="idp-hint">
              沿用当前尺寸和人像设置，仅更换以下底色及服装。
            </p>
            <div className="idp-plan-actions">
              <button
                type="button"
                disabled={plans.length >= MAX_PHOTO_PLANS}
                onClick={() =>
                  onAdd(
                    { background: "#ffffff", outfit: "original" },
                    "白底原衣",
                  )
                }
              >
                白底原衣
              </button>
              <button
                type="button"
                disabled={plans.length >= MAX_PHOTO_PLANS}
                onClick={() =>
                  onAdd({ background: "#438edb", outfit: "suit" }, "蓝底西装")
                }
              >
                蓝底西装
              </button>
              <button
                type="button"
                disabled={plans.length >= MAX_PHOTO_PLANS}
                onClick={() =>
                  onAdd({ background: "#d9363e", outfit: "shirt" }, "红底衬衫")
                }
              >
                红底衬衫
              </button>
            </div>
          </details>
          <div className="idp-plan-list">
            {plans.map((plan) => (
              <div
                key={plan.id}
                className="idp-plan-card"
                data-editing={editingId === plan.id || undefined}
              >
                <label className="idp-plan-select">
                  <input
                    type="checkbox"
                    checked={plan.enabled}
                    onChange={(e) =>
                      patch(plan.id, { enabled: e.target.checked })
                    }
                  />
                  {plan.name}
                </label>
                <p>{photoPlanSummary(plan.recipe)}</p>
                <div className="idp-plan-row">
                  <label>
                    张数
                    <select
                      aria-label={`${plan.name}张数`}
                      value={plan.count}
                      onChange={(e) =>
                        patch(plan.id, { count: Number(e.target.value) })
                      }
                    >
                      {[1, 2, 3, 4].map((n) => (
                        <option key={n} value={n}>
                          {n} 张
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    className="idp-text-button"
                    aria-label={`编辑${plan.name}`}
                    onClick={() => onEdit(plan)}
                  >
                    <Pencil size={14} />
                    编辑
                  </button>
                  <button
                    type="button"
                    className="idp-text-button"
                    aria-label={`移除${plan.name}`}
                    onClick={() =>
                      onChange(plans.filter((p) => p.id !== plan.id))
                    }
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            ))}
            {!plans.length && (
              <p className="idp-hint">
                还没有方案。添加当前设置，或选择常用组合。
              </p>
            )}
          </div>
          <p className="idp-hint">
            最多 {MAX_PHOTO_PLANS} 个方案，每个 1–4
            张；修改上方设置后，需要重新添加或保存到方案。
          </p>
        </>
      )}
      {mode === "single" && (
        <p className="idp-hint">{photoPlanSummary(recipe)}</p>
      )}
      <strong className="idp-plan-total">
        合计 {total} 张 · 逐张生成并分别计费
      </strong>
      {error && <p className="idp-invalid">{error}</p>}
    </section>
  );
}
