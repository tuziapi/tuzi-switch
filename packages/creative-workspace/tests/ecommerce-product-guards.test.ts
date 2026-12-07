import { beforeEach, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { productSourceKey, useProductSourceKey, productSubjectConflict, designBindingError } from "../src/ecommerce-product-identity";
import { parseDesignPlan, readDesignDrafts, saveDesignDrafts } from "../src/ecommerce-ai-plan";
import { ecommercePlannerSessions as sessions } from "../src/ecommerce-planner-session";
import { runDesignPlanner } from "../src/ecommerce-planner-run";
const input = () => ({ facts: "商品是纯棉睡衣", context: "中文，自然光", files: [new File(["synthetic-pajamas"], "product.png")], styleFiles: [] as File[] });
const payload = (prompt = "纯棉睡衣作为唯一主体，柔光摄影。", description = "自然柔光") => ({ missingFacts: [], directions: [{ name: "自然光", description, palette: "#123456", modules: [{ label: "主图", prompt, title: "", subtitle: "" }] }] });
const direction = (prompt?: string) => parseDesignPlan(JSON.stringify(payload(prompt))).directions[0];
beforeEach(() => { localStorage.clear(); sessions.reset(); });
it("keeps 551-character visual direction intact, bounds pathological output, and reloads the draft", () => {
  const text = "光".repeat(551);
  const d = parseDesignPlan(JSON.stringify(payload(undefined, text))).directions[0];
  expect(d.description).toBe(text);
  saveDesignDrafts({ "product-set": { direction: d, context: "睡衣", editable: false, sourceKey: "a".repeat(64) } });
  expect(readDesignDrafts()["product-set"]).toMatchObject({ sourceKey: "a".repeat(64), direction: { description: text } });
  expect(() => parseDesignPlan(JSON.stringify(payload(undefined, "字".repeat(2001))))).toThrow("上限 2000");
});
it("binds bytes, roles, order and text, while accepting identical restored files", async () => {
  const a = input(); const key = await productSourceKey(a);
  expect(await productSourceKey({ ...a, files: [new File(["synthetic-pajamas"], "renamed.png", {lastModified: 5})] })).toBe(key);
  expect(await productSourceKey({ ...a, files: [new File(["synthetic-handbag"], "product.png")] })).not.toBe(key);
  expect(await productSourceKey({ ...a, facts: "皮革手提包" })).not.toBe(key);
  expect(await productSourceKey({ ...a, styleFiles: a.files, files: [] })).not.toBe(key);
  const pair = { ...a, files: [...a.files, new File(["other"], "two.png")] };
  expect(await productSourceKey(pair)).not.toBe(await productSourceKey({...pair,files:[...pair.files].reverse()}));
});
it("blocks immediately while new inputs are being hashed; ignores an obsolete hash", async () => {
  const a = input();
  const { result, rerender } = renderHook(props => useProductSourceKey(props), { initialProps: a });
  await waitFor(() => expect(result.current.key).toMatch(/^[a-f0-9]{64}$/));
  const old = result.current.key;
  const b = { ...a, facts: "新商品手提包" };
  rerender(b);
  expect(result.current.key).toBe("");
  rerender({ ...b, facts: "另一套睡衣" });
  await waitFor(() => expect(result.current.key).not.toBe(""));
  expect(result.current.key).not.toBe(old);
  expect(result.current.key).toBe(await productSourceKey({...b,facts:"另一套睡衣"}));
});
it("retains legacy drafts without manufacturing a trusted binding", () => {
  const draft = { direction: direction(), context: "旧商品", editable: false };
  saveDesignDrafts({ "product-set": draft });
  const restored = readDesignDrafts()["product-set"]!;
  expect(restored.direction.modules[0].prompt).toBe(draft.direction.modules[0].prompt);
  expect(designBindingError(restored, "a".repeat(64), "睡衣")).toContain("旧方案未绑定");
  expect(designBindingError({...restored,sourceKey:"b".repeat(64)},"a".repeat(64),"睡衣")).toContain("已过期");
  expect(designBindingError({...restored,sourceKey:"a".repeat(64)},"a".repeat(64),"睡衣")).toBe("");
});
it("catches the screenshot's handbag subject, but allows props, negation and unknown/mixed products", () => {
  const bag = direction("商业摄影质感，真皮手提包作为唯一主体置于画面右下方，包身呈现皮革纹理。");
  expect(productSubjectConflict("我的商品是睡衣", [bag])).toContain("从睡衣写成了包");
  expect(productSubjectConflict("睡衣，不要手提包", [bag])).toContain("从睡衣写成了包");
  for (const prompt of ["睡衣作为唯一主体，手提包仅为道具。", "睡衣作为主体，不要生成手提包。", "手提包仅为搭配道具，主体是睡衣。"])
    expect(productSubjectConflict("睡衣", [direction(prompt)])).toBe("");
  for (const prompt of ["真皮手提包作为唯一主体置于纯色背景中。", "The main subject is a handbag against a plain background."])
    expect(productSubjectConflict("纯棉睡衣", [direction(prompt)])).toContain("从睡衣写成了包");
  expect(productSubjectConflict("睡衣和手提包组合套装", [bag])).toBe("");
  expect(productSubjectConflict("商品资料未提供", [bag])).toBe("");
});
it("rejects wrong-subject model output before any checkpoint or additional request", async () => {
  const request = vi.fn(async () => ({ content: JSON.stringify(payload("真皮手提包作为唯一主体。")) }));
  const onCheckpoint = vi.fn();
  await expect(runDesignPlanner({input:{facts:"纯棉睡衣",context:"服饰鞋包",moduleCount:1},signal:new AbortController().signal,request,onCheckpoint,onProgress:vi.fn()})).rejects.toThrow("从睡衣写成了包");
  expect(request).toHaveBeenCalledOnce(); expect(onCheckpoint).not.toHaveBeenCalled();
});
it("session binding cancels obsolete work across page remounts, but permits same-product navigation", () => {
  sessions.bindProduct("product-set", "product-a");
  const controller = sessions.begin("product-set")!;
  sessions.bindProduct("product-set", "product-a");
  expect(controller.signal.aborted).toBe(false);
  sessions.bindProduct("product-set", "product-b");
  expect(controller.signal.aborted).toBe(true);
  expect(controller.signal.reason.message).toContain("商品资料或图片已变更");
  sessions.finish("product-set", controller);
});
