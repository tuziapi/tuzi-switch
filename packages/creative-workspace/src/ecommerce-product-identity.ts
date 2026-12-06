import { useEffect, useState } from "react";
import { ecommerceImageDigest } from "./ecommerce-image-digest";
import type { DesignDirection, DesignDraft } from "./ecommerce-ai-plan";

const digests = new WeakMap<Blob, Promise<string>>();
const identities = new WeakMap<Blob, number>();
let sequence = 0;
function digest(blob: Blob) {
  let pending = digests.get(blob);
  if (!pending) {
    pending = ecommerceImageDigest(blob).catch(error => { digests.delete(blob); throw error; });
    digests.set(blob, pending);
  }
  return pending;
}
export type ProductInput = { facts: string; context: string; files: File[]; styleFiles: File[] };
/** Roles/order and actual bytes survive reload; names and lastModified are not identity. */
export async function productSourceKey(input: ProductInput): Promise<string> {
  const [product, style] = await Promise.all([
    Promise.all(input.files.map(digest)), Promise.all(input.styleFiles.map(digest)),
  ]);
  return ecommerceImageDigest(new Blob([JSON.stringify(["product-v1", input.facts, input.context, product, style])]));
}
function inputToken(input: ProductInput) {
  const ids = (files: File[]) => files.map(file => {
    if (!identities.has(file)) identities.set(file, ++sequence);
    return identities.get(file);
  });
  return JSON.stringify([input.facts, input.context, ids(input.files), ids(input.styleFiles)]);
}
export function useProductSourceKey(input: ProductInput) {
  const token = inputToken(input);
  const [state, setState] = useState({ token: "", key: "", error: "" });
  useEffect(() => {
    let disposed = false;
    productSourceKey(input).then(key => {
      if (!disposed) setState({ token, key, error: "" });
    }, () => {
      if (!disposed) setState({ token, key: "", error: "无法核对商品图片，请重新上传后策划。" });
    });
    return () => { disposed = true; };
  }, [token]);
  return { token, key: state.token === token ? state.key : "", error: state.token === token ? state.error : "" };
}

// Deliberately conservative: only explicit, mutually different product subjects.
// This is a guard for obvious drift, not a claim of universal semantic validation.
const subjects = [
  { name: "睡衣", pattern: /睡衣|睡袍|家居服|\b(?:pajamas?|pyjamas?|sleepwear|nightgown)\b/i },
  { name: "包", pattern: /手提包|手袋|女包|男包|背包|挎包|钱包|\b(?:handbag|backpack|purse)\b/i },
  { name: "鞋", pattern: /运动鞋|皮鞋|拖鞋|凉鞋|鞋子|\b(?:shoes|sneakers|slippers)\b/i },
  { name: "护肤品", pattern: /面霜|精华液|洗面奶|护肤品|\b(?:moisturizer|serum)\b/i },
  { name: "食品", pattern: /鲍鱼|带鱼|牛肉|零食|饼干|\b(?:abalone|beef|cookies)\b/i },
];
const affirmative = (text: string) => text.split(/[。；;！!？?\n，,]/).filter(part =>
  !/不(?:是|要|得|能|含|画|出现|展示|使用|生成)|禁止|避免|切勿|非本商品|without|\bno\b|\bnot\b/i.test(part));
const explicitSubject = /(?:作为|为)(?:唯一|主要|画面)?主体|主角|主(?:体|商品)(?:为|是|[:：])|商品(?:为|是)|\b(?:main subject|hero product)\b/i;
export function productSubjectConflict(facts: string, directions: DesignDirection[]): string {
  const factsText = affirmative(facts).join("。");
  const expected = subjects.filter(subject => subject.pattern.test(factsText));
  if (expected.length !== 1) return "";
  for (const direction of directions) {
    for (const module of direction.modules.filter(m => m.selected)) {
      const parts = [...affirmative(module.title), ...affirmative(module.prompt).filter((part, index) =>
        explicitSubject.test(part) || index === 0)];
      for (const part of parts) {
        if (expected[0].pattern.test(part) || (!explicitSubject.test(part) && /搭配|配饰|道具|陪衬|背景|旁边|accessor|background|\bprop\b/i.test(part))) continue;
        const other = subjects.find(subject => subject !== expected[0] && subject.pattern.test(part));
        if (other) return `「${module.label}」可能把商品从${expected[0].name}写成了${other.name}。请核对商品原图与提示词，修正或重新策划后再生成。`;
      }
    }
  }
  return "";
}
export function designBindingError(draft: DesignDraft | null, sourceKey: string, facts: string) {
  if (!draft) return "请先完成当前商品的 AI 策划。";
  if (!sourceKey) return "正在核对商品资料与图片，请稍候。";
  if (!draft.sourceKey) return "旧方案未绑定商品资料，已保留供查看和复制；请重新策划后再生成。";
  if (draft.sourceKey !== sourceKey) return "商品资料或图片已变更，当前方案已过期；请重新策划后再生成。";
  return productSubjectConflict(facts, [draft.direction]);
}
