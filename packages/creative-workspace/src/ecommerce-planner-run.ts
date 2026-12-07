import { productSubjectConflict } from "./ecommerce-product-identity";
import { designPlannerPrompt, parseDesignPlan, type DesignPlan } from "./ecommerce-ai-plan";
import { waitForEcommerceRequest } from "./ecommerce-request";

export type PlannerInput = Parameters<typeof designPlannerPrompt>[0];
export type PlannerCheckpoint = { key: string; plan: DesignPlan };
const fileIds = new WeakMap<File, number>();
let fileSequence = 0;
/** In-memory identity: replacing an image must invalidate continuation, even with the same filename. */
export function plannerInputKey(input: PlannerInput, model: string, files: File[]) {
  return JSON.stringify([input, model, files.map(file => {
    if (!fileIds.has(file)) fileIds.set(file, ++fileSequence);
    return fileIds.get(file);
  })]);
}

export async function runDesignPlanner({ input, references, signal, previous, request, onProgress, onCheckpoint }: {
  input: PlannerInput;
  references?: string[];
  signal: AbortSignal;
  previous?: DesignPlan;
  request: (prompt: string, references: string[] | undefined, signal: AbortSignal) => Promise<{ content: string; incomplete?: boolean }>;
  onProgress: (message: string) => void;
  onCheckpoint: (plan: DesignPlan) => void;
}): Promise<DesignPlan> {
  let plan: DesignPlan = previous || { directions: [], missingFacts: [], imageObservations: [], styleObservations: [] };
  for (let index = 0; index < 3; index++) {
    let existing = plan.directions[index];
    while ((existing?.modules.length || 0) < input.moduleCount) {
      const offset = existing?.modules.length || 0;
      const batchCount = Math.min(4, input.moduleCount - offset);
      signal.throwIfAborted();
      onProgress(`正在策划第 ${index + 1}/3 个方向，第 ${offset + 1}–${offset + batchCount}/${input.moduleCount} 张；已完成内容已保留…`);
      const result = await waitForEcommerceRequest(request(designPlannerPrompt({
        ...input, moduleCount: batchCount, totalModules: input.moduleCount, moduleOffset: offset, directionIndex: index,
        previousDirections: plan.directions.filter((_, i) => i !== index).map(d => `${d.name}：${d.description}`),
        establishedDirection: existing && { name: existing.name, description: existing.description, palette: existing.palette, modules: existing.modules.map(m => ({ label: m.label, prompt: m.prompt.slice(0, 600) })) },
        priorObservations: plan.directions.length ? { product: plan.imageObservations, style: plan.styleObservations, missingFacts: plan.missingFacts } : undefined,
      }), references, signal), signal);
      signal.throwIfAborted();
      if (result.incomplete) throw new Error(`第 ${index + 1} 个方向的模型输出被截断，已完成内容已保留；请继续策划剩余内容或调整模型。`);
      let parsed: DesignPlan;
      try {
        parsed = parseDesignPlan(result.content);
      } catch (error) {
        const detail = error instanceof Error ? error.message : "策划结果格式无效。";
        throw new Error(`第 ${index + 1} 个方向未完成：${detail} 已完成内容已保留；请继续策划剩余方向，未提交生图任务。`);
      }
      const conflict = productSubjectConflict(input.facts, parsed.directions);
      if (conflict) throw new Error(conflict);
      if (input.imageCount && !parsed.imageObservations.length)
        throw new Error("策划未返回原图理解，请确认文字模型支持识图后重试；未提交生图任务。");
      if (input.styleImageCount && !parsed.styleObservations.length)
        throw new Error("策划未返回风格参考分析，请确认文字模型支持识图后重试；未提交生图任务。");
      if (parsed.directions.length !== 1 || parsed.directions[0].modules.length !== batchCount)
        throw new Error(`本批应包含完整的 ${batchCount} 个模块，模型实际返回 ${parsed.directions.length} 个方向、${parsed.directions[0]?.modules.length || 0} 个模块；已完成内容已保留。`);
      const direction = {
        ...(existing || parsed.directions[0]), id: `direction-${index}`,
        modules: [...(existing?.modules || []), ...parsed.directions[0].modules.map((m, i) => ({ ...m, id: `module-${offset + i}` }))],
      };
      plan = {
        directions: [...plan.directions.slice(0, index), direction, ...plan.directions.slice(index + 1)],
        missingFacts: [...new Set([...plan.missingFacts, ...parsed.missingFacts])],
        // Keep the initial observations stable; new factual concerns are retained above.
        imageObservations: plan.imageObservations.length ? plan.imageObservations : parsed.imageObservations,
        styleObservations: plan.styleObservations.length ? plan.styleObservations : parsed.styleObservations,
      };
      signal.throwIfAborted();
      onCheckpoint(plan);
      existing = direction;
    }
  }
  return plan;
}
