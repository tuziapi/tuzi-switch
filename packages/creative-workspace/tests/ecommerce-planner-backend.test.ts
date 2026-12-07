import { beforeEach, expect, it, vi } from "vitest";
import { plannerImageSupport, defaultPlannerModel, readPlannerPreferences, savePlannerPreferences, readCodexPlanningImages } from "../src/ecommerce-planner-backend";
import { ecommercePlannerSessions as sessions } from "../src/ecommerce-planner-session";
beforeEach(() => { localStorage.clear(); sessions.reset(); vi.restoreAllMocks(); });
it("prefers only actually configured DeepSeek, then the explicit preset", () => {
  const models = [{id:"gpt",sourceProfileId:"a"},{id:"deepseek-v4-flash",sourceProfileId:"b"}];
  expect(defaultPlannerModel(models,{modelId:"gpt"})?.id).toBe("deepseek-v4-flash");
  expect(defaultPlannerModel(models.slice(0,1),{modelId:"gpt"})?.id).toBe("gpt");
  expect(defaultPlannerModel([])).toBeUndefined();
});
it("defaults to the requested exact Flash revision only when configured and eligible", () => {
  const requested = {id:"deepseek-v4.1-flash-1017",sourceProfileId:"b"};
  const old = {id:"deepseek-v4-flash",sourceProfileId:"a",recommendedScore:100};
  for (const needsImages of [false,true]) {
    expect(defaultPlannerModel([old,requested],{modelId:old.id},needsImages)).toBe(requested);
    expect(defaultPlannerModel([requested,old],null,needsImages)).toBe(requested);
  }
  expect(plannerImageSupport(requested)).toBe("unknown");
  expect(defaultPlannerModel([old])).toBe(old);
  expect(defaultPlannerModel([old,{...requested,tags:["no-vision"]}],null,true)).toBe(old);
  const otherRoute = {...requested,sourceProfileId:"c"};
  expect(defaultPlannerModel([otherRoute,requested],{modelId:requested.id,profileId:"c"},true)).toBe(otherRoute);
  expect(defaultPlannerModel([otherRoute,requested],null,true)).toBe(requested);
});
it("persists explicit source and model reference across session recreation without drafts or credentials", () => {
  sessions.set("a","source","codex"); sessions.set("a","selected","provider:model"); sessions.reset();
  expect(sessions.get("a")).toMatchObject({source:"codex",selected:"provider:model",busy:false});
  expect(readPlannerPreferences()).toEqual({source:"codex",selected:"provider:model"});
});
it("old, malformed and inaccessible preferences fall back safely", () => {
  expect(readPlannerPreferences()).toEqual({source:"supplier",selected:""});
  localStorage.setItem("tuzi-ecommerce-planner-preferences-v1",'{"source":"execute","selected":23}');
  expect(readPlannerPreferences()).toEqual({source:"supplier",selected:""});
  vi.spyOn(Storage.prototype,"setItem").mockImplementation(()=>{throw new Error("quota");});
  expect(savePlannerPreferences({source:"codex",selected:"x"})).toBe(false);
});
it("retains twelve small images in order and respects cancellation", async () => {
  const files = Array.from({length:12},(_,i)=>new File([String(i)],`${i}.png`,{type:"image/png"}));
  const result = await readCodexPlanningImages(files,new AbortController().signal);
  expect(result).toHaveLength(12); expect(new Set(result).size).toBe(12);
  const controller = new AbortController(); controller.abort();
  await expect(readCodexPlanningImages(files,controller.signal)).rejects.toMatchObject({name:"AbortError"});
  await expect(readCodexPlanningImages([...files,files[0]],new AbortController().signal)).rejects.toThrow("九张");
});
it("prefers a configured DeepSeek preset, otherwise uses stable recommendation order", () => {
  const models=[{id:"deepseek-z",sourceProfileId:"a",recommendedScore:1},{id:"gpt",recommendedScore:100},{id:"deepseek-a",sourceProfileId:"b",recommendedScore:5}];
  expect(defaultPlannerModel(models)?.id).toBe("deepseek-a");
  expect(defaultPlannerModel([...models].reverse())?.id).toBe("deepseek-a");
  expect(defaultPlannerModel(models,{modelId:"deepseek-z",profileId:"a"})?.id).toBe("deepseek-z");
  expect(defaultPlannerModel([{id:"deepseek-text",tags:["text-only"]},{id:"vision-model",tags:["vision"]}],null,true)?.id).toBe("vision-model");
  expect(defaultPlannerModel([{id:"deepseek-unknown"}],null,true)?.id).toBe("deepseek-unknown");
});

it("uses exact official DeepSeek capabilities when the provider omits metadata", () => {
  expect(plannerImageSupport({id:"deepseek-v4-pro"})).toBe("no");
  expect(plannerImageSupport({id:"deepseek-v4-flash"})).toBe("yes");
  expect(plannerImageSupport({id:"deepseek-flash"})).toBe("yes");
  expect(plannerImageSupport({id:"deepseek-v4-flash-vision-exp"})).toBe("yes");
  expect(plannerImageSupport({id:"custom-deepseek-v4-pro"})).toBe("unknown");
  expect(plannerImageSupport({id:"deepseek-v4-pro",tags:["vision"]})).toBe("yes");
  expect(plannerImageSupport({id:"deepseek-v4-flash",tags:["text-only"]})).toBe("no");
  const models=[{id:"deepseek-v4-pro",recommendedScore:100},{id:"deepseek-unknown",recommendedScore:99},{id:"deepseek-v4-flash",recommendedScore:1}];
  expect(defaultPlannerModel(models,{modelId:"deepseek-v4-pro"},true)?.id).toBe("deepseek-v4-flash");
  expect(defaultPlannerModel(models,{modelId:"deepseek-unknown"},true)?.id).toBe("deepseek-v4-flash");
  expect(defaultPlannerModel(models,{modelId:"deepseek-v4-pro"},false)?.id).toBe("deepseek-v4-pro");
  expect(defaultPlannerModel(models.slice(0,1),null,true)).toBeUndefined();
});
