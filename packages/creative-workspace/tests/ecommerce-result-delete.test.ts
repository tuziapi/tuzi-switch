import { Blob as NodeBlob } from "node:buffer";
import { createElement } from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { EcommerceJobStore, type EcommerceBatch } from "../src/ecommerce-jobs";
import { EcommerceBatchPanel } from "../src/EcommerceBatchPanel";
// jsdom Blob is not structured-cloneable by Node; IndexedDB preserves immutable blobs.
const clone = (value: any): any => value instanceof Blob || value instanceof NodeBlob ? value
  : Array.isArray(value) ? value.map(clone)
  : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).map(([key,item])=>[key,clone(item)])) : value;
beforeEach(()=>vi.stubGlobal("structuredClone", clone));
afterEach(()=>vi.unstubAllGlobals());
const batch = (): EcommerceBatch => ({ version:1,id:"batch",createdAt:1,title:"Synthetic",tool:"product-set",owner:"owner",modelRef:{profileId:null,modelId:"synthetic"},size:"auto",references:[],items:[
  { id:"one",label:"主图",prompt:"睡衣",status:"complete",attempts:[],image:new NodeBlob(["one"]) as unknown as Blob,originalImage:new NodeBlob(["original"]) as unknown as Blob },
  { id:"two",label:"细节",prompt:"睡衣",status:"complete",attempts:[],image:new NodeBlob(["two"]) as unknown as Blob,duplicateOf:"one" },
] });
function storage() {
  const data = new Map<string,any>([["batch:batch",batch()]]);
  return { data, keys: async()=>[...data.keys()],getItem:async<T>(key:string)=>data.get(key) as T,
    setItem:vi.fn(async<T>(key:string,value:T)=>{data.set(key,value);return value;}),
    removeItem:vi.fn(async(key:string)=>{data.delete(key);}) };
}
it("removes a single result durably including editable original; reload/export only see survivors",async()=>{
  const db=storage(); const store=new EcommerceJobStore(db);await store.load();
  await store.remove("batch","owner","one");
  expect(store.getSnapshot().batches[0].items.map(i=>i.id)).toEqual(["two"]);
  expect(db.data.get("batch:batch").items[0].duplicateOf).toBeUndefined();
  const reopened=new EcommerceJobStore(db);await reopened.load();
  expect(reopened.getSnapshot().batches[0].items.map(i=>i.id)).toEqual(["two"]);
  await reopened.remove("batch","owner","two");
  const empty=new EcommerceJobStore(db);await empty.load();
  expect(empty.getSnapshot().batches).toEqual([]);
});
it("retains memory and disk on failed item/batch deletion and can retry",async()=>{
  const db=storage();const store=new EcommerceJobStore(db);await store.load();
  db.setItem.mockRejectedValueOnce(new Error("quota"));
  await expect(store.remove("batch","owner","one")).rejects.toThrow("原图片和记录已保留");
  expect(store.getSnapshot().batches[0].items).toHaveLength(2);
  expect(db.data.get("batch:batch").items).toHaveLength(2);
  db.removeItem.mockRejectedValueOnce(new Error("disk"));
  await expect(store.remove("batch","owner")).rejects.toThrow("原图片和记录已保留");
  expect(store.getSnapshot().batches).toHaveLength(1);
  await store.remove("batch","owner");expect(db.data.size).toBe(0);
});
it("reserves deletion before awaiting writes and refuses simultaneous start/resume/delete",async()=>{
  const db=storage();const store=new EcommerceJobStore(db);await store.load();
  let finish!:()=>void;
  db.removeItem.mockImplementationOnce(async key=>{await new Promise<void>(r=>{finish=r;});db.data.delete(key);});
  const deleting=store.remove("batch","owner");
  await vi.waitFor(()=>expect(finish).toBeTypeOf("function"));
  const executor={generate:vi.fn(),download:vi.fn()};
  await expect(store.start({...batch(),items:[{label:"new",prompt:"new"}]},executor)).rejects.toThrow("已有生图任务");
  await expect(store.resume("batch",executor,"owner")).rejects.toThrow("已有生图任务");
  await expect(store.remove("batch","owner")).rejects.toThrow("暂停当前生成");
  finish();await deleting;expect(executor.generate).not.toHaveBeenCalled();
});
it("checks ownership and refuses deletion while a request is running",async()=>{
  const db=storage();const store=new EcommerceJobStore(db);await store.load();
  await expect(store.remove("batch","other","one")).rejects.toThrow("账户");
  const executor={generate:vi.fn(()=>new Promise<string>(()=>{})),download:vi.fn()};
  await store.start({...batch(),items:[{label:"new",prompt:"new"}]},executor);
  await vi.waitFor(()=>expect(executor.generate).toHaveBeenCalled());
  await expect(store.remove("batch","owner")).rejects.toThrow("暂停当前生成");
  store.pause();await vi.waitFor(()=>expect(store.getSnapshot().activeId).toBe(""));
  expect(db.data.get("batch:batch").items).toHaveLength(2);
});
it("requires deletion confirmation and keeps a failed deletion available for retry",async()=>{
  const onDelete=vi.fn().mockRejectedValueOnce(new Error("本地写入失败，图片保留")).mockResolvedValue(undefined);
  render(createElement(EcommerceBatchPanel,{batch:batch(),busy:false,onResume:vi.fn(),onRetry:vi.fn(),onSave:vi.fn(),onDelete}));
  fireEvent.click(screen.getAllByText("删除这一张")[0]);expect(onDelete).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("取消删除"));expect(onDelete).not.toHaveBeenCalled();
  fireEvent.click(screen.getAllByText("删除这一张")[0]);fireEvent.click(screen.getByText("确认删除"));
  await screen.findByText("本地写入失败，图片保留");
  expect(onDelete).toHaveBeenCalledWith("one");
  fireEvent.click(screen.getByText("确认删除"));
  await waitFor(()=>expect(screen.queryByText("确认删除")).toBeNull());
  fireEvent.click(screen.getByText("删除整批"));fireEvent.click(screen.getByText("确认删除"));
  await waitFor(()=>expect(onDelete).toHaveBeenLastCalledWith(undefined));
});

it.each(["last", "whole"])("preserves original and style inputs durably when deleting %s results", async mode => {
  const db = storage();
  const original = new File(["synthetic-original"], "original.png", { type: "image/png" });
  const style = new File(["synthetic-style"], "style.png", { type: "image/png" });
  db.data.set("batch:batch", { ...batch(), references: [original, style], referenceRoles: ["product", "style"] });
  const store = new EcommerceJobStore(db); await store.load();
  if (mode === "last") await store.remove("batch", "owner", "one", true);
  db.setItem.mockRejectedValueOnce(new Error("disk"));
  await expect(store.remove("batch", "owner", mode === "last" ? "two" : undefined, true)).rejects.toThrow("原图片和记录已保留");
  expect(store.getSnapshot().batches[0].items).toHaveLength(mode === "last" ? 1 : 2);
  await store.remove("batch", "owner", mode === "last" ? "two" : undefined, true);
  const reopened = new EcommerceJobStore(db); await reopened.load();
  const record = reopened.getSnapshot().batches[0];
  expect(record.items).toEqual([]);
  expect(record.references.map(file => [file.name, file.size])).toEqual([["original.png", original.size], ["style.png", style.size]]);
  expect(record.referenceRoles).toEqual(["product", "style"]);
  expect(db.removeItem).not.toHaveBeenCalled();
});

it("deletes a selection atomically, rejects stale/empty IDs, and preserves inputs on the final selection", async () => {
  const db = storage();
  db.data.set("batch:batch", { ...batch(), references: [new File(["original"], "p.png")], referenceRoles: ["product"] });
  const store = new EcommerceJobStore(db); await store.load();
  await expect(store.remove("batch", "owner", [], true)).rejects.toThrow("图片已不存在");
  await expect(store.remove("batch", "owner", ["one", "missing"], true)).rejects.toThrow("图片已不存在");
  expect(db.setItem).not.toHaveBeenCalled();
  db.setItem.mockRejectedValueOnce(new Error("disk"));
  await expect(store.remove("batch", "owner", ["one", "two"], true)).rejects.toThrow("原图片和记录已保留");
  expect(store.getSnapshot().batches[0].items).toHaveLength(2);
  await store.remove("batch", "owner", ["one", "two"], true);
  const reopened = new EcommerceJobStore(db); await reopened.load();
  expect(reopened.getSnapshot().batches[0].items).toEqual([]);
  expect(reopened.getSnapshot().batches[0].references).toHaveLength(1);
  expect(db.removeItem).not.toHaveBeenCalled();
});
it("exports only selected saved results and snapshots bulk deletion for retry", async () => {
  const onSaveSelected = vi.fn();
  const onDeleteSelected = vi.fn().mockRejectedValueOnce(new Error("synthetic disk failure")).mockResolvedValue(undefined);
  render(createElement(EcommerceBatchPanel, { batch: batch(), busy: false, onResume: vi.fn(), onRetry: vi.fn(), onSave: vi.fn(), onDelete: vi.fn(), onSaveSelected, onDeleteSelected }));
  fireEvent.click(screen.getByLabelText("选择成果：主图"));
  fireEvent.click(screen.getByText("下载选中 1 张"));
  expect(onSaveSelected).toHaveBeenCalledWith(["one"]);
  fireEvent.click(screen.getByText("全选成果"));
  fireEvent.click(screen.getByText("删除选中"));
  expect(onDeleteSelected).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("确认删除"));
  await screen.findByText("synthetic disk failure");
  expect(onDeleteSelected).toHaveBeenCalledWith(["one", "two"]);
  fireEvent.click(screen.getByText("确认删除"));
  await waitFor(() => expect(screen.queryByText("确认删除")).toBeNull());
  expect(screen.getByText("已选 0 张")).toBeTruthy();
});
