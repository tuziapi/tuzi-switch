import { expect, it, vi } from "vitest";
import { runDesignPlanner, plannerInputKey } from "../src/ecommerce-planner-run";
import type { DesignPlan } from "../src/ecommerce-ai-plan";
const input = { facts: "真实商品", context: "英文", moduleCount: 4, imageCount: 8 };
function response(index: number, count = 4) {
  return { content: JSON.stringify({ imageObservations: ["深蓝色鲍鱼包装"], missingFacts: [`核实${index}`], directions: [{
    name: `方向${index}`, description: `第${index}种构图`, palette: "#123456",
    modules: Array.from({ length: count }, (_, i) => ({ label: `模块${i}`, prompt: `方向${index}模块${i}商品摄影`, title: "商品", subtitle: "" })),
  }] }) };
}
function args() { return { input, references: Array(8).fill("synthetic-image"), signal: new AbortController().signal, onProgress: vi.fn(), onCheckpoint: vi.fn() }; }
it("requests three complete directions separately with all originals, preserving each checkpoint", async () => {
  const request = vi.fn().mockResolvedValueOnce(response(1)).mockResolvedValueOnce(response(2)).mockResolvedValueOnce(response(3));
  const a = args(); const plan = await runDesignPlanner({ ...a, request });
  expect(plan.directions.map(d=>d.modules.length)).toEqual([4,4,4]);
  expect(plan.directions.map(d=>d.id)).toEqual(["direction-0","direction-1","direction-2"]);
  expect(a.onCheckpoint).toHaveBeenCalledTimes(3);
  expect(request.mock.calls.every(c=>c[1].length===8)).toBe(true);
  expect(request.mock.calls[1][0]).toContain("第2/3个设计方向");
  expect(request.mock.calls[1][0]).toContain("方向1：第1种构图");
});
it("retains completed directions and resumes only missing ones after an upstream failure", async () => {
  let checkpoint: DesignPlan | undefined;
  const request = vi.fn().mockResolvedValueOnce(response(1)).mockRejectedValueOnce(new Error("HTTP 503"));
  await expect(runDesignPlanner({ ...args(), request, onCheckpoint: p => { checkpoint = p; } })).rejects.toThrow("503");
  expect(request).toHaveBeenCalledTimes(2); expect(checkpoint!.directions).toHaveLength(1);
  const resume = vi.fn().mockResolvedValueOnce(response(2)).mockResolvedValueOnce(response(3));
  const plan = await runDesignPlanner({ ...args(), request: resume, previous: checkpoint });
  expect(resume).toHaveBeenCalledTimes(2); expect(plan.directions[0].name).toBe("方向1");
  expect(plan.missingFacts).toEqual(["核实1","核实2","核实3"]);
});
it("rejects incomplete output even if its JSON is syntactically valid", async () => {
  const a=args(); const request=vi.fn().mockResolvedValue({...response(1),incomplete:true});
  await expect(runDesignPlanner({...a,request})).rejects.toThrow("被截断");
  expect(a.onCheckpoint).not.toHaveBeenCalled(); expect(request).toHaveBeenCalledOnce();
});
it("does not silently accept fewer modules than requested", async () => {
  const a=args(); await expect(runDesignPlanner({...a,request:vi.fn().mockResolvedValue(response(1,2))})).rejects.toThrow("完整的 4 个模块");
  expect(a.onCheckpoint).not.toHaveBeenCalled();
});
it("retains eight usable modules when the last response omits modules, then resumes only that direction", async () => {
  let checkpoint: DesignPlan | undefined;
  const request = vi.fn().mockResolvedValueOnce(response(1)).mockResolvedValueOnce(response(2))
    .mockResolvedValueOnce({ content: JSON.stringify({ imageObservations: ["鲍鱼包装"], missingFacts: [], directions: [{ name: "只返回概述", description: "未返回任何模块" }] }) });
  await expect(runDesignPlanner({ ...args(), request, onCheckpoint: p => { checkpoint = p; } }))
    .rejects.toThrow("第 3 个方向未完成：每个方向需要 1–12 个图片模块。 已完成内容已保留；请继续策划剩余方向");
  expect(request).toHaveBeenCalledTimes(3);
  expect(checkpoint!.directions.map(d => d.modules.length)).toEqual([4, 4]);
  checkpoint!.directions[0].modules[0].prompt = "用户已确认的鲍鱼原包装构图";
  const resume = vi.fn().mockResolvedValue(response(3));
  const plan = await runDesignPlanner({ ...args(), request: resume, previous: checkpoint });
  expect(resume).toHaveBeenCalledOnce();
  expect(resume.mock.calls[0][0]).toContain("第3/3个设计方向");
  expect(plan.directions.map(d => d.modules.length)).toEqual([4, 4, 4]);
  expect(plan.directions[0].modules[0].prompt).toBe("用户已确认的鲍鱼原包装构图");
});
it("rejects late responses after cancellation without scheduling another direction", async () => {
  const abort=new AbortController(); let done!:(x:any)=>void;
  const request=vi.fn(()=>new Promise<{content:string}>(r=>{done=r;}));const a=args();
  const pending=runDesignPlanner({...a,request,signal:abort.signal});abort.abort();
  await expect(pending).rejects.toThrow(); done(response(1)); await Promise.resolve();
  expect(a.onCheckpoint).not.toHaveBeenCalled();expect(request).toHaveBeenCalledOnce();
});
it("invalidates continuation when facts, model or file identity changes", () => {
  const f=new File(["one"],"one.png");const key=plannerInputKey(input,"model-a",[f]);
  expect(plannerInputKey({...input},"model-a",[f])).toBe(key);
  expect(plannerInputKey({...input,facts:"新商品"},"model-a",[f])).not.toBe(key);
  expect(plannerInputKey(input,"model-b",[f])).not.toBe(key);
  expect(plannerInputKey(input,"model-a",[new File(["two"],"one.png")])).not.toBe(key);
});

it("checkpoints within a direction and resumes after the last completed module without overwriting edits", async () => {
  let checkpoint: DesignPlan | undefined;
  const a = { ...args(), input: { ...input, moduleCount: 8 } };
  await expect(runDesignPlanner({ ...a, request: vi.fn().mockResolvedValueOnce(response(1)).mockRejectedValueOnce(new Error("interrupted")), onCheckpoint: p => { checkpoint = p; } })).rejects.toThrow("interrupted");
  expect(checkpoint!.directions[0].modules).toHaveLength(4);
  checkpoint!.directions[0].modules[0].prompt = "用户编辑已保存";
  const request = vi.fn().mockResolvedValue(response(2));
  const plan = await runDesignPlanner({ ...a, previous: checkpoint, request });
  expect(request).toHaveBeenCalledTimes(5);
  expect(request.mock.calls[0][0]).toContain("仅输出第5至8张");
  expect(request.mock.calls[0][0]).toContain('"prompt":"用户编辑已保存"');
  expect(request.mock.calls[0][0]).toContain('"product":["深蓝色鲍鱼包装"]');
  expect(request.mock.calls[0][0]).toContain('"missingFacts":["核实1"]');
  expect(plan.directions.map(d => d.modules.length)).toEqual([8,8,8]);
  expect(plan.directions[0].modules[0].prompt).toBe("用户编辑已保存");
  expect(plan.directions[0].modules.map(m => m.id)).toEqual(Array.from({length:8},(_,i)=>`module-${i}`));
});

it('review regression: six-module directions batch as four plus two and preserve ids',async()=>{
 const request=vi.fn(async(prompt:string)=>response(1,Number(prompt.match(/恰好(\d+)个独立图片模块/)![1])));
 const plan=await runDesignPlanner({...args(),input:{...input,moduleCount:6},request});
 expect(request.mock.calls.map(([p])=>Number(p.match(/恰好(\d+)个独立图片模块/)![1]))).toEqual([4,2,4,2,4,2]);
 for(const d of plan.directions) expect(d.modules.map(m=>m.id)).toEqual(['module-0','module-1','module-2','module-3','module-4','module-5']);
});
it('review regression: cancellation after checkpoint does not request next batch and can resume',async()=>{
 const controller=new AbortController();let checkpoint:DesignPlan|undefined;
 const request=vi.fn().mockResolvedValue(response(1));
 await expect(runDesignPlanner({...args(),input:{...input,moduleCount:8},signal:controller.signal,request,onCheckpoint:p=>{checkpoint=p;controller.abort();}})).rejects.toThrow();
 expect(request).toHaveBeenCalledOnce();expect(checkpoint!.directions[0].modules).toHaveLength(4);
 const resumed=await runDesignPlanner({...args(),input:{...input,moduleCount:8},previous:checkpoint,request});
 expect(resumed.directions.map(d=>d.modules.length)).toEqual([8,8,8]);
 expect(request).toHaveBeenCalledTimes(6);
});
