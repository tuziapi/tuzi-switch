import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  designPlannerPrompt,
  expandDesignDirection,
  parseDesignPlan,
  readDesignDrafts,
  saveDesignDrafts,
} from "../src/ecommerce-ai-plan";
import {
  imageInputEvents,
  mergeProductImages,
} from "../src/ecommerce-image-input";
import { renderPoster } from "../src/ecommerce-poster";
const payload = () => ({
  missingFacts: ["产地未提供"],
  directions: [
    {
      name: "深海蓝",
      description: "深蓝背景，统一柔和侧光",
      palette: "#123456",
      modules: Array.from({ length: 8 }, (_, i) => ({
        label: `模块${i}`,
        prompt: `独立商品构图${i}`,
        title: "商品展示",
        subtitle: "",
      })),
    },
  ],
});
beforeEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});
describe("AI design plans", () => {
  it.each([
    ["#AbC", "#aabbcc"], ["  #123456  ", "#123456"],
    [["深蓝", "#163b58", "#ffffff"], "#163b58"],
    [{ primary: "#aBc123" }, "#abc123"], ["rgb(22, 59, 88)", "#163b58"],
    ["海蓝 #163b58 与暖金", "#163b58"],
    [null, ""], [undefined, ""], ["深海蓝与暖金", ""],
    ["url(https://untrusted.invalid/image)", ""], ["#12345678", ""],
    ["rgb(256, 0, 0)", ""], [42, ""],
  ])("preserves complete modules when palette metadata is %j", (palette, expected) => {
    const p = payload(); Object.assign(p.directions[0], {palette});
    const plan = parseDesignPlan(JSON.stringify(p));
    expect(plan.directions[0].palette).toBe(expected);
    expect(plan.directions[0].modules.map(m=>m.prompt)).toEqual(p.directions[0].modules.map(m=>m.prompt));
    expect(saveDesignDrafts({"product-set": {direction:plan.directions[0],context:"商品资料",editable:false}})).toBe(true);
    expect(readDesignDrafts()["product-set"]?.direction.palette).toBe(expected);
  });
  it("does not invent a model main color when the palette is unrecognized", () => {
    const p=payload();p.directions[0].palette="深海蓝与暖金";
    const d=parseDesignPlan(JSON.stringify(p)).directions[0];
    const plain=expandDesignDirection(d,"商品资料",false);
    expect(plain[0].prompt).toContain(d.description);
    expect(plain[0].prompt).not.toContain("主色");
    expect(plain[0].prompt).not.toContain("#1f2937");
    const editable=expandDesignDirection(d,"商品资料",true);
    expect(editable[0].posterLayout?.background).toBe("#1f2937");
    expect(editable[0].prompt).not.toContain("#1f2937");
  });

  it("accepts omitted or null optional copy without losing eight modules", () => {
    const p = payload();
    Reflect.deleteProperty(p.directions[0].modules[0], "title");
    Object.assign(p.directions[0].modules[0], { subtitle: null });
    const modules = parseDesignPlan(JSON.stringify(p)).directions[0].modules;
    expect(modules).toHaveLength(8);
    expect(modules[0]).toMatchObject({ title: "", subtitle: "" });
  });
  it("identifies the exact invalid module without silently truncating its prompt", () => {
    const p = payload();
    p.directions[0].modules[7].prompt = "字".repeat(4001);
    expect(() => parseDesignPlan(JSON.stringify(p))).toThrow("第1个方向第8个模块的生图提示词过长（4001 字符，上限 4000）");
    p.directions[0].modules[7].prompt = "  " + "字".repeat(4000) + "  ";
    expect(parseDesignPlan(JSON.stringify(p)).directions[0].modules[7].prompt).toHaveLength(4000);
    Object.assign(p.directions[0].modules[7], { title: {} });
    expect(() => parseDesignPlan(JSON.stringify(p))).toThrow("标题缺失或不是文字");
  });
  it("keeps malformed required fields rejected with actionable errors", () => {
    const p = payload();
    Object.assign(p, { directions: [null] });
    expect(() => parseDesignPlan(JSON.stringify(p))).toThrow("图片模块");
    const q = payload();
    Object.assign(q.directions[0], { modules: [null] });
    expect(() => parseDesignPlan(JSON.stringify(q))).toThrow("模块名称缺失");
  });
  it("tells the planner the enforced text and array limits", () => {
    const prompt = designPlannerPrompt({ facts: "", context: "", moduleCount: 8 });
    for (const constraint of ["prompt最多4000", "title最多100", "subtitle最多240", "各最多12项", "无文案时返回空字符串"])
      expect(prompt).toContain(constraint);
  });
  it.each([
    { moduleCount: 4, directionIndex: 2, totalModules: 4 },
    { moduleCount: 2, directionIndex: 1, moduleOffset: 4, totalModules: 6 },
    { moduleCount: 8 },
  ])("provides the complete output shape for the requested batch %j", batch => {
    const prompt = designPlannerPrompt({ facts: "鲍鱼包装", context: "真实电商摄影", textMode: "none", ...batch });
    const template = JSON.parse(prompt.split("输出结构(JSON)：")[1]);
    expect(template.directions).toHaveLength(batch.directionIndex === undefined ? 3 : 1);
    expect(template.directions.every((d: any) => d.modules.length === batch.moduleCount)).toBe(true);
    expect(prompt).toContain("不能用概述替代modules");
    expect(prompt).toContain("只有未拆封包装图时，保持包装闭合");
    expect(prompt).toContain("不要让三方向都复用同一类布景和道具");
  });
  it("accepts prose-wrapped complete JSON without repairing broken JSON", () => {
    const p=payload();p.directions[0].modules[0].prompt='主体上方展示 {品牌} 和 "标题"';
    expect(parseDesignPlan('下面是方案：\n```json\n'+JSON.stringify(p)+'\n```\n请核对').directions).toHaveLength(1);
    expect(()=>parseDesignPlan(JSON.stringify(p).slice(0,-8))).toThrow("不完整");
    expect(()=>parseDesignPlan(JSON.stringify(p)+'\n'+JSON.stringify(p))).toThrow("多份冲突");
  });
  it("repairs the real provider's trailing commas and missing direction brace without changing strings", () => {
    const p=payload();p.directions[0].modules[0].prompt='字符串中的逗号, 和括号 } ] 必须保留';
    const valid=JSON.stringify(p);
    // Observed packet: modules close, then directions close without the direction's }.
    const malformed=valid.slice(0,-5)+',}]]}';
    expect(parseDesignPlan(malformed)).toEqual(parseDesignPlan(valid));
    expect(()=>parseDesignPlan(valid.slice(0,-1))).toThrow("不完整");
  });
  it("expands eight modules into sixteen different independent requests and excludes unchecked modules", () => {
    const d = parseDesignPlan(JSON.stringify(payload())).directions[0];
    d.modules.forEach((m) => (m.count = 2));
    const items = expandDesignDirection(d, "商品资料", true);
    expect(items).toHaveLength(16);
    expect(new Set(items.map((i) => i.prompt)).size).toBe(16);
    expect(
      items.every(
        (i) =>
          i.prompt.includes("不要绘制新增标题") &&
          i.posterLayout?.title === "商品展示",
      ),
    ).toBe(true);
    d.modules[0].selected = false;
    expect(expandDesignDirection(d, "", false)).toHaveLength(14);
    expect(expandDesignDirection(d, "", false)[0].posterLayout).toBeUndefined();
  });
  it("rejects malformed, oversized and empty paid plans", () => {
    expect(() => parseDesignPlan("nonsense")).toThrow("没有包含设计方案");
    const p = payload();
    p.directions[0].modules[0].prompt = "";
    expect(() => parseDesignPlan(JSON.stringify(p))).toThrow();
    const d = parseDesignPlan(JSON.stringify(payload())).directions[0];
    d.modules.forEach((m) => (m.selected = false));
    expect(() => expandDesignDirection(d, "", true)).toThrow();
    d.modules[0].selected = true;
    d.modules[0].count = 5;
    expect(() => expandDesignDirection(d, "", true)).toThrow();
  });
  it("preserves edits/counts across reload and rejects corrupt stored fields", () => {
    const d = parseDesignPlan(JSON.stringify(payload())).directions[0];
    d.modules[0].title = "用户修改";
    d.modules[0].count = 3;
    d.modules[1].selected = false;
    saveDesignDrafts({
      "detail-page": { direction: d, editable: true, context: "已确认资料" },
    });
    expect(
      readDesignDrafts()["detail-page"]?.direction.modules[0],
    ).toMatchObject({ title: "用户修改", count: 3 });
    expect(
      readDesignDrafts()["detail-page"]?.direction.modules[1].selected,
    ).toBe(false);
    localStorage.setItem("opentu-ecommerce-design-drafts-v1", "{bad");
    expect(readDesignDrafts()).toEqual({});
  });
  it("treats descriptions as data and requests fact-grounded structured plans", () => {
    const prompt = designPlannerPrompt({
      facts: "商品介绍",
      context: "中文 京东",
      moduleCount: 8,
    });
    expect(prompt).toContain("恰好8个");
    expect(prompt).toContain("不得虚构产地");
    expect(prompt).toContain('"商品介绍"');
  });
});
describe("image upload interactions", () => {
  const file = (name = "a.png") =>
    new File(["image"], name, { type: "image/png", lastModified: 1 });
  it("shares duplicate/size/type/limit rules for file, drop and paste", () => {
    const a = file();
    const result = mergeProductImages(
      [a],
      [
        a,
        file("b.png"),
        file("c.png"),
        new File(["x"], "x.svg", { type: "image/svg+xml" }),
      ],
      2,
    );
    expect(result.files).toHaveLength(2);
    expect(result.message).toContain("最多上传 2");
    expect(result.message).toContain("仅支持");
    expect(
      mergeProductImages(
        [],
        [new File([], "empty.png", { type: "image/png" })],
        3,
      ).files,
    ).toHaveLength(0);
  });
  it("does not intercept text editing or plain text paste, routes image paste and drop", () => {
    const add = vi.fn(),
      preventDefault = vi.fn(),
      stopPropagation = vi.fn();
    const handlers = imageInputEvents(add);
    handlers.onPaste({
      target: document.createElement("textarea"),
      clipboardData: { files: [file()] },
      preventDefault,
      stopPropagation,
    } as any);
    expect(add).not.toHaveBeenCalled();
    handlers.onPaste({
      target: document.createElement("button"),
      clipboardData: { files: [file()] },
      preventDefault,
      stopPropagation,
    } as any);
    expect(add).toHaveBeenCalledOnce();
    handlers.onDrop({
      currentTarget: document.createElement("div"),
      dataTransfer: { files: [file()] },
      preventDefault,
      stopPropagation,
    } as any);
    expect(add).toHaveBeenCalledTimes(2);
  });
});
describe("editable text export", () => {
  it("renders accurate editable text at original pixel dimensions and releases bitmap", async () => {
    const close = vi.fn();
    vi.stubGlobal("createImageBitmap", async () => ({
      width: 750,
      height: 1000,
      close,
    }));
    const fillText = vi.fn();
    const context = {
      drawImage: vi.fn(),
      measureText: (s: string) => ({ width: s.length * 30 }),
      fillRect: vi.fn(),
      fillText,
    };
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      context as any,
    );
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(
      function (cb) {
        expect(this.width).toBe(750);
        expect(this.height).toBe(1000);
        cb(new Blob(["rendered"], { type: "image/png" }));
      },
    );
    const source = new Blob(["original"]);
    const layout = {
      title: "真实标题",
      subtitle: "450g",
      color: "#ffffff",
      background: "#123456",
      align: "left" as const,
      position: "top" as const,
      scale: 1,
    };
    expect((await renderPoster(source, layout)).type).toBe("image/png");
    expect(fillText.mock.calls.map((c) => c[0])).toEqual(["真实标题", "450g"]);
    expect(close).toHaveBeenCalledOnce();
    expect(
      await renderPoster(source, { ...layout, title: "", subtitle: "" }),
    ).toBe(source);
  });
});

it("separates product evidence from style-only references and retains constraints in each generated prompt", () => {
  const prompt = designPlannerPrompt({ facts: "冷冻鲍鱼", context: "商品套图", moduleCount: 8, imageCount: 2, styleImageCount: 1, category: "seafood", style: "fresh", editable: false });
  expect(prompt).toContain("第3至3张为效果风格参考");
  expect(prompt).toContain("imageObservations只记录商品原图");
  expect(prompt).toContain("不移植参考带鱼");
  expect(prompt).toContain("未授权新增熟食示意");
  expect(prompt).toContain("当前为模型整图直出");
  expect(prompt).not.toContain("当前为可编辑文字排版");
  const parsed = parseDesignPlan(JSON.stringify({ ...payload(), styleObservations: ["前景商品特写、冷蓝背景，改为当前鲍鱼包装"] }));
  expect(parsed.styleObservations).toHaveLength(1);
  expect(parseDesignPlan(JSON.stringify(payload())).styleObservations).toEqual([]);
  expect(() => parseDesignPlan(JSON.stringify({ ...payload(), styleObservations: "invalid" }))).toThrow(/风格参考分析/);
});

it("rejects a complete plan followed by a truncated correction", () => {
  expect(() => parseDesignPlan('{"directions":[],"missingFacts":[]} 更正如下 {"directions":[')).toThrow("不完整");
});

it("makes edited copy authoritative without rewriting original packaging references", () => {
  const p=payload();p.directions[0].modules[0].prompt='原包装上保留旧品牌；主标题旧示例';
  const direction=parseDesignPlan(JSON.stringify(p)).directions[0];direction.modules[0].title='用户新标题';direction.modules[0].subtitle='';
  const result=expandDesignDirection(direction,'商品资料',false)[0].prompt;
  expect(result).toContain('最终确认的新增文案');expect(result).toContain('用户新标题');
  expect(result).toContain('空字段不绘制');expect(result).toContain('原包装上保留旧品牌');
  expect(result).toContain('不得同时呈现两版文字');
  expect(designPlannerPrompt({facts:'商品',context:'',moduleCount:4,editable:false})).not.toContain('准确文案、位置');
});

it("honors no-copy planning and generation even when a model returns titles or editable mode is enabled", () => {
  const prompt = designPlannerPrompt({ facts: "奶油白耳机", context: "商品摄影", moduleCount: 4, textMode: "none", editable: false });
  expect(prompt).toContain("title和subtitle必须为空字符串");
  expect(prompt).not.toContain("不得要求不生成标题");
  const direction = parseDesignPlan(JSON.stringify(payload())).directions[0];
  for (const editable of [false, true]) {
    const outputs = expandDesignDirection(direction, "商品资料", editable, "none");
    expect(outputs.every(item => !item.posterLayout)).toBe(true);
    expect(outputs[0].prompt).toContain("最终文字要求：无新增文字");
    expect(outputs[0].prompt).not.toContain("新增标题：商品展示");
    expect(outputs[0].prompt).not.toContain("上方留出约28%");
  }
  expect(direction.modules[0].title).toBe("商品展示");
});
