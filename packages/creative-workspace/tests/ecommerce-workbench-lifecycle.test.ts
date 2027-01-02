import { ecommercePlannerSessions } from "../src/ecommerce-planner-session";
import { ecommerceInputSession } from "../src/ecommerce-input-session";
import React from "react";
import { Blob as NodeBlob } from "node:buffer";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  generate: vi.fn(),
  plan: vi.fn(),
  videoGenerate: vi.fn(),
  store: null as any,
  videoStore: null as any,
  models: null as Record<string, any[]> | null,
}));
vi.mock("../upstream/packages/drawnix/src/hooks/use-runtime-models", () => ({
  useConfiguredSelectableModels: (type: string) => mocks.models?.[type] || [],
  useSelectableModels: (type: string) =>
    mocks.models?.[type] || [
      { id: "synthetic-image", label: "Synthetic image" },
    ],
}));
vi.mock(
  "../upstream/packages/drawnix/src/utils/runtime-model-discovery",
  () => ({ getFallbackDefaultModelId: () => "synthetic-image" }),
);
vi.mock("../upstream/packages/drawnix/src/utils/settings-manager", () => ({
  getActiveInvocationPreset: () => undefined,
}));
vi.mock("../upstream/packages/drawnix/src/services/provider-routing", () => ({
  createSettingsInvocationPlanResolver: () => () => ({ binding: {}, provider: {} }),
  resolveInvocationPlanFromRoute: () => ({
    provider: { apiKey: "synthetic-key", profileName: "Synthetic" },
    binding: { submitPath: "/images/generations" },
  }),
}));
vi.mock("../upstream/packages/drawnix/src/services/media-executor", () => ({ executorFactory: { getFallbackExecutor: () => ({ generateText: async (...args: any[]) => {
  // UI fixtures describe direction content; emit one complete per-request packet.
  // Strict malformed/count rejection is tested directly in ecommerce-planner-run.
  const result = await mocks.plan(...args);
  if (!result?.content) return result;
  const data = JSON.parse(result.content);
  const index = Number(args[0].prompt.match(/第(\d)\/3个设计方向/)?.[1] || 1) - 1;
  const count = Number(args[0].prompt.match(/恰好(\d+)个独立图片模块/)?.[1] || 8);
  const offset = Number(args[0].prompt.match(/本次仅输出第(\d+)至/)?.[1] || 1) - 1;
  const source = data.directions[index % data.directions.length];
  return { ...result, content: JSON.stringify({ ...data, directions: [{ ...source,
    name: source.name + (index >= data.directions.length ? `备选${index}` : ""),
    modules: Array.from({length: count}, (_, i) => ({ ...source.modules[(offset + i) % source.modules.length], label: source.modules[(offset + i) % source.modules.length].label + (offset + i >= source.modules.length ? `补充${offset + i}` : "") })),
  }] }) };
} }) } }));
vi.mock("../src/ecommerce-generation", () => ({
  generateEcommerceVideo: mocks.videoGenerate,
  supportsEcommerceVideoReference: () => false,
  resolveEcommerceModelRef: (modelId: string) => ({ modelId }),
}));
vi.mock("../upstream/packages/drawnix/src/services/assistant-account", () => ({
  ASSISTANT_OPEN_SETTINGS: "tuzi-assistant-open-creative-settings",
  fetchOutputMedia: async () => ({
    ok: true,
    blob: async () =>
      new NodeBlob(["\0\0\0 ftypisom", new Uint8Array(32)], {
        type: "application/octet-stream",
      }),
  }),
}));
vi.mock("../src/ecommerce-video-jobs", async (importOriginal) => ({
  ...(await importOriginal<any>()),
  ecommerceVideos: {
    releaseHistory: () => mocks.videoStore.releaseHistory(),
    getSnapshot: () => mocks.videoStore.getSnapshot(),
    subscribe: (fn: any) => mocks.videoStore.subscribe(fn),
    load: () => mocks.videoStore.load(),
    start: (...args: any[]) => mocks.videoStore.start(...args),
    resume: (...args: any[]) => mocks.videoStore.resume(...args),
    pause: () => mocks.videoStore.pause(),
  },
}));
vi.mock("../src/ecommerce-executor", () => ({
  createEcommerceExecutor: () => ({
    generate: mocks.generate,
    download: async () => new Blob(["synthetic"], { type: "image/png" }),
  }),
}));
vi.mock("../src/ecommerce-jobs", async (importOriginal) => ({
  ...(await importOriginal<any>()),
  ecommerceJobs: {
    releaseHistory: (ids: Set<string>) => mocks.store.releaseHistory(ids),
    getSnapshot: () => mocks.store.getSnapshot(),
    subscribe: (fn: any) => mocks.store.subscribe(fn),
    load: () => mocks.store.load(),
    start: (...args: any[]) => mocks.store.start(...args),
    resume: (...args: any[]) => mocks.store.resume(...args),
    remove: (...args: any[]) => mocks.store.remove(...args),
    pause: () => mocks.store.pause(),
  },
}));
import { EcommerceWorkbench } from "../src/EcommerceWorkbench";
import { EcommerceJobStore } from "../src/ecommerce-jobs";
import { EcommerceVideoStore } from "../src/ecommerce-video-jobs";

it("restores platform, market and language after leaving the workbench without submitting", () => {
  const ui = renderExpandedWorkbench();
  fireEvent.change(screen.getByLabelText("上架平台"), { target: { value: "淘宝天猫" } });
  fireEvent.change(screen.getByLabelText("市场地区"), { target: { value: "中国" } });
  fireEvent.change(screen.getByLabelText("语言"), { target: { value: "中文" } });
  ui.unmount();
  renderExpandedWorkbench();
  expect((screen.getByLabelText("上架平台") as HTMLSelectElement).value).toBe("淘宝天猫");
  expect((screen.getByLabelText("市场地区") as HTMLSelectElement).value).toBe("中国");
  expect((screen.getByLabelText("语言") as HTMLSelectElement).value).toBe("中文");
  expect(mocks.generate).not.toHaveBeenCalled();
  expect(mocks.plan).not.toHaveBeenCalled();
});

beforeEach(() => {
  ecommercePlannerSessions.reset();
  ecommerceInputSession.current = undefined;
  localStorage.clear();
  let objectUrlId = 0;
  mocks.generate.mockReset();
  mocks.plan.mockReset();
  mocks.videoGenerate.mockReset();
  mocks.models = { text: [{ id: "synthetic-text", sourceProfileId: "synthetic-profile" }] };
  const videoRecords = new Map<string, any>();
  mocks.videoStore = new EcommerceVideoStore({
    keys: async () => [...videoRecords.keys()],
    getItem: async (key) => videoRecords.get(key),
    setItem: async (key, value) => {
      videoRecords.set(key, structuredClone(value));
      return value;
    },
  });
  const records = new Map<string, any>();
  mocks.store = new EcommerceJobStore({
    keys: async () => [...records.keys()],
    getItem: async (key) => records.get(key),
    setItem: async (key, value) => {
      records.set(key, structuredClone(value));
      return value;
    },
  });
  vi.stubGlobal(
    "URL",
    Object.assign(URL, {
      createObjectURL: vi.fn(() => `blob:synthetic-${objectUrlId++}`),
      revokeObjectURL: vi.fn(),
    }),
  );
});
afterEach(() => {
  mocks.store.pause();
  mocks.videoStore.pause();
  cleanup();
  vi.unstubAllGlobals();
});

function renderExpandedWorkbench() {
  const ui = render(React.createElement(EcommerceWorkbench));
  for (const summary of ui.container.querySelectorAll(".ec-creation-settings > summary, .ec-planner-settings > summary, .ec-visual-settings > summary")) fireEvent.click(summary);
  return ui;
}
function taskButton(name: string) {
  const picker = screen.getByLabelText("选择创作任务");
  if (!(picker.parentElement as HTMLDetailsElement).open) fireEvent.click(picker);
  return screen.getByRole("button", { name, exact: true });
}
async function clickPlanner() {
  // Product bytes are fingerprinted before a paid request can be submitted.
  await waitFor(() => expect((screen.getByRole("button", { name: "AI 帮我设计" }) as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(screen.getByRole("button", { name: "AI 帮我设计" }));
}
function manualCreation() {
  fireEvent.click(screen.getByRole("button", { name: "手动创作", exact: true }));
}

async function setup() {
  const ui = renderExpandedWorkbench();
  await waitFor(() => expect(mocks.store.getSnapshot().ready).toBe(true));
  fireEvent.change(ui.container.querySelector('input[type="file"]')!, {
    target: {
      files: [new File(["synthetic"], "product.png", { type: "image/png" })],
    },
  });
  manualCreation();
  fireEvent.click(screen.getByRole("button", { name: "生成 4 张图片" }));
  return ui;
}

describe("sequential image workbench", () => {
  it.each(["happywan", "happywan-prime"])("validates %s edit, freezes its MOV parameters and recovers without resubmitting", async (id) => {
    mocks.models = {video: [{id, label:id}]};
    mocks.videoGenerate.mockImplementation(async params => {
      await params.onSubmitted("synthetic-happywan");
      throw Error("synthetic offline");
    });
    const ui = renderExpandedWorkbench();
    fireEvent.click(taskButton("视频"));
    await waitFor(() => expect(mocks.videoStore.getSnapshot().ready).toBe(true));
    fireEvent.click(taskButton("带货视频"));
    const change = (label:string, value:string) =>
      fireEvent.change(screen.getByLabelText(label), {target:{value}});
    change("生成模型", JSON.stringify([null,id]));
    change("视频动作","edit");
    change("参考视频","https://example.com/synthetic-happywan.mov");
    change("视频格式","mov");
    change("视频比例","21:9");
    const ratio = screen.getByLabelText("视频比例") as HTMLSelectElement;
    expect([...ratio.options].find(o => o.value === "adaptive")?.textContent).toBe("自适应");
    const submit = screen.getByRole("button", {name:"生成 1 条视频"}) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    change("视频比例","adaptive");
    expect(submit.disabled).toBe(true);
    change("视频时长","-1");
    expect(submit.disabled).toBe(false);
    fireEvent.click(submit);
    await waitFor(() => expect(mocks.videoStore.getSnapshot().jobs[0]?.status).toBe("interrupted"));
    const expected = { seconds:"-1", aspectRatio:"adaptive", generationParams:{
      reference_task_type:"edit", output_format:"mov", reference_videos:"https://example.com/synthetic-happywan.mov",
    }};
    expect(mocks.videoGenerate.mock.calls[0][0]).toMatchObject(expected);
    expect(localStorage.getItem("opentu-ecommerce-preferences-v1")).not.toContain("synthetic-happywan.mov");
    ui.unmount();
    mocks.videoStore = new EcommerceVideoStore(mocks.videoStore.storage);
    await mocks.videoStore.load();
    expect(mocks.videoStore.getSnapshot().jobs[0]).toMatchObject({...expected, taskId:"synthetic-happywan"});
    expect(mocks.videoGenerate).toHaveBeenCalledTimes(1);
  });
  it("adapts Vidu modes and Mix audio in the real form and snapshots parameters outside preferences", async () => {
    mocks.models = {
      video: ["viduq4-preview", "viduq3-turbo", "viduq3-mix"].map((id) => ({
        id,
        label: id,
      })),
    };
    mocks.videoGenerate.mockImplementation(async (params) => {
      await params.onSubmitted("synthetic-mix-task");
      return ["https://example.invalid/video.mp4"];
    });
    renderExpandedWorkbench();
    expect(mocks.videoStore.getSnapshot().ready).toBe(false);
    fireEvent.click(taskButton("视频"));
    await waitFor(() =>
      expect(mocks.videoStore.getSnapshot().ready).toBe(true),
    );
    fireEvent.click(
      taskButton("带货视频"),
    );
    const selectModel = (id: string) =>
      fireEvent.change(screen.getByRole("combobox", { name: "生成模型" }), {
        target: { value: `[null,"${id}"]` },
      });
    selectModel("viduq4-preview");
    expect(screen.getByText("点击、拖入或聚焦后粘贴图片，最多 15 张")).toBeTruthy();
    expect(
      (
        screen.getByRole("button", {
          name: "生成 1 条视频",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    expect(
      (screen.getByLabelText("视频比例") as HTMLSelectElement).disabled,
    ).toBe(true);
    selectModel("viduq3-turbo");
    expect(
      (
        screen.getByRole("button", {
          name: "生成 1 条视频",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false);
    fireEvent.change(screen.getByLabelText("视频模式"), {
      target: { value: "referenceGenerate" },
    });
    expect(
      (screen.getByLabelText("视频时长") as HTMLSelectElement).options[0].value,
    ).toBe("3");
    expect(
      (
        screen.getByRole("button", {
          name: "生成 1 条视频",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    selectModel("viduq3-mix");
    fireEvent.change(screen.getByLabelText("选择商品原图文件"), {
      target: {
        files: [new File(["synthetic"], "product.png", { type: "image/png" })],
      },
    });
    fireEvent.change(screen.getByLabelText("参考音频 URL"), {
      target: { value: "https://example.com/synthetic-track.mp3" },
    });
    fireEvent.change(screen.getByLabelText("视频比例"), {
      target: { value: "3:4" },
    });
    expect(screen.getByRole("button", { name: "应用建议比例" })).toBeTruthy();
    expect(
      localStorage.getItem("opentu-ecommerce-preferences-v1"),
    ).not.toContain("synthetic-track");
    fireEvent.click(screen.getByRole("button", { name: "生成 1 条视频" }));
    await waitFor(() => expect(mocks.videoGenerate).toHaveBeenCalledTimes(1));
    expect(mocks.videoGenerate.mock.calls[0][0]).toMatchObject({
      aspectRatio: "3:4",
      generationParams: {
        vidu_sound_urls: "https://example.com/synthetic-track.mp3",
      },
    });
    expect(
      mocks.videoStore.getSnapshot().jobs[0].generationParams.vidu_sound_urls,
    ).toBe("https://example.com/synthetic-track.mp3");
  });
  it("scopes reference controls and drafts to each tool, excluding hidden references from requests", async () => {
    mocks.generate.mockResolvedValue("synthetic-result");
    renderExpandedWorkbench();
    await waitFor(() => expect(mocks.store.getSnapshot().ready).toBe(true));
    const upload = (label: string, name: string) =>
      fireEvent.change(screen.getByLabelText(label), {
        target: {
          files: [new File(["synthetic"], name, { type: "image/png" })],
        },
      });
    const choose = (name: string) =>
      fireEvent.click(screen.queryByRole("button", { name, exact: true }) || taskButton(name));

    expect(screen.queryByLabelText("上传风格参考图")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "风格参考图 选填" }));
    upload("上传风格参考图", "set-style.png");
    choose("A+/详情页");
    expect(
      screen
        .getByRole("button", { name: "风格参考图 选填" })
        .getAttribute("aria-expanded"),
    ).toBe("false");
    expect(screen.queryByAltText("风格参考图 1")).toBeNull();

    choose("爆款复刻");
    manualCreation();
    expect(screen.getByText("必填 · 1–2 张")).toBeTruthy();
    expect(screen.queryByAltText("爆款参考图 1")).toBeNull();
    upload("选择商品原图文件", "product.png");
    expect(
      (
        screen.getByRole("button", {
          name: "生成 1 张图片",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    upload("上传爆款参考图", "viral-style.png");
    expect(
      (
        screen.getByRole("button", {
          name: "生成 1 张图片",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false);

    for (const name of ["白底精修", "产品换色", "产品精修"]) {
      choose(name);
      expect(screen.queryByLabelText("上传爆款参考图")).toBeNull();
      expect(screen.queryByLabelText("上传风格参考图")).toBeNull();
      expect(screen.queryByRole("button", { name: /风格参考图/ })).toBeNull();
    }
    upload("选择商品原图文件", "retouch.png");
    manualCreation();
    choose("生成 1 张图片");
    await waitFor(() => expect(mocks.generate).toHaveBeenCalledTimes(1));
    const retouchBatch = mocks.store.getSnapshot().batches[0];
    expect(retouchBatch.references.map((file: File) => file.name)).toEqual([
      "retouch.png",
    ]);
    expect(retouchBatch.referenceRoles).toEqual(["product"]);
    expect(retouchBatch.items[0].prompt).not.toContain("第2至");
    await waitFor(() => expect(mocks.store.getSnapshot().activeId).toBe(""));

    choose("商品套图");
    expect(screen.getByAltText("风格参考图 1")).toBeTruthy();
    upload("选择商品原图文件", "set-product.png");
    manualCreation();
    choose("生成 4 张图片");
    await waitFor(() => expect(mocks.generate).toHaveBeenCalledTimes(5));
    const setBatch = mocks.store
      .getSnapshot()
      .batches.find((batch: any) => batch.tool === "product-set");
    expect(setBatch.references.map((file: File) => file.name)).toEqual([
      "set-product.png",
      "set-style.png",
    ]);

    choose("爆款复刻");
    expect(screen.getByAltText("爆款参考图 1")).toBeTruthy();
    choose("穿戴");
    expect(screen.queryByLabelText("上传爆款参考图")).toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: "人物 / 姿势参考 选填" }),
    );
    upload("上传人物 / 姿势参考", "person.png");
    choose("模特换姿");
    expect(
      screen
        .getByRole("button", { name: "人物 / 姿势参考 选填" })
        .getAttribute("aria-expanded"),
    ).toBe("false");
    expect(screen.queryByAltText("人物 / 姿势参考 1")).toBeNull();
  });

  it("uses the visible apparel selections as outputs instead of a separate hidden selection", async () => {
    mocks.generate.mockResolvedValue("synthetic-apparel");
    renderExpandedWorkbench();
    await waitFor(() => expect(mocks.store.getSnapshot().ready).toBe(true));
    fireEvent.click(taskButton("穿戴"));
    manualCreation();
    fireEvent.click(screen.getByRole("button", { name: "人台展示图数量增加" }));
    fireEvent.click(
      screen.getByRole("button", { name: /细节特写图 展示面料/ }),
    );
    fireEvent.change(screen.getByLabelText("选择商品原图文件"), {
      target: {
        files: [new File(["synthetic"], "garment.png", { type: "image/png" })],
      },
    });
    manualCreation();
    fireEvent.click(screen.getByRole("button", { name: "生成 5 张图片" }));
    await waitFor(() => expect(mocks.generate).toHaveBeenCalledTimes(5));
    expect(
      mocks.store.getSnapshot().batches[0].items.map((i: any) => i.label),
    ).toEqual([
      "白底精修图",
      "3D 立体效果图",
      "人台展示图 · 方案 1",
      "人台展示图 · 方案 2",
      "细节特写图",
    ]);
  });
  it("submits separate selected directions with explicit quantities and ordered material roles", async () => {
    mocks.generate.mockResolvedValue("synthetic-result");
    renderExpandedWorkbench();
    await waitFor(() => expect(mocks.store.getSnapshot().ready).toBe(true));
    fireEvent.click(
      taskButton("爆款复刻"),
    );
    fireEvent.change(screen.getByLabelText("选择商品原图文件"), {
      target: {
        files: [new File(["product"], "product.png", { type: "image/png" })],
      },
    });
    fireEvent.change(screen.getByLabelText("上传爆款参考图"), {
      target: {
        files: [new File(["style"], "style.png", { type: "image/png" })],
      },
    });
    manualCreation();
    fireEvent.click(screen.getByRole("button", { name: /分别出图 每个方向/ }));
    fireEvent.click(
      screen.getByRole("button", { name: "复刻光影风格数量增加" }),
    );
    manualCreation();
    fireEvent.click(screen.getByRole("button", { name: "生成 4 张图片" }));
    await waitFor(() => expect(mocks.generate).toHaveBeenCalledTimes(4));
    const batch = mocks.store.getSnapshot().batches[0];
    expect(batch.referenceRoles).toEqual(["product", "style"]);
    expect(batch.references.map((f: File) => f.name)).toEqual([
      "product.png",
      "style.png",
    ]);
    expect(batch.items.map((i: any) => i.label)).toEqual([
      "复刻爆款构图",
      "复刻光影风格 · 方案 1",
      "复刻光影风格 · 方案 2",
      "强化商品卖点",
    ]);
    expect(batch.items[0].prompt).toContain("第2至2张为风格参考图");
    expect(batch.items[0].prompt).not.toContain(
      "整体要求：复刻爆款构图、复刻光影风格",
    );
  });
  it("preserves an explicit provider through delayed catalog loading and never submits through another provider", async () => {
    localStorage.setItem(
      "opentu-ecommerce-preferences-v1",
      JSON.stringify({
        version: 1,
        selectedModels: {
          image: '["synthetic-b","gpt-image-2"]',
          video: "MiniMax-H3",
        },
      }),
    );
    mocks.models = {
      image: [
        { id: "gpt-image-2", label: "Image", sourceProfileId: "synthetic-a" },
      ],
      video: [],
    };
    const ui = renderExpandedWorkbench();
    await waitFor(() => expect(mocks.store.getSnapshot().ready).toBe(true));
    fireEvent.change(screen.getByLabelText("选择商品原图文件"), {
      target: {
        files: [new File(["synthetic"], "image.png", { type: "image/png" })],
      },
    });
    manualCreation();
    const generate = screen.getByRole("button", {
      name: "生成 4 张图片",
    }) as HTMLButtonElement;
    expect(generate.disabled).toBe(true);
    expect(
      (screen.getByRole("combobox", { name: "生成模型" }) as HTMLSelectElement)
        .selectedOptions[0].textContent,
    ).toContain("之前选择暂不可用");
    fireEvent.click(generate);
    expect(mocks.generate).not.toHaveBeenCalled();
    mocks.models.image = [
      ...mocks.models.image,
      { id: "gpt-image-2", label: "Image", sourceProfileId: "synthetic-b" },
    ];
    ui.rerender(React.createElement(EcommerceWorkbench));
    expect(
      (screen.getByRole("combobox", { name: "生成模型" }) as HTMLSelectElement)
        .value,
    ).toBe('["synthetic-b","gpt-image-2"]');
    expect(generate.disabled).toBe(false);
    expect(mocks.generate).not.toHaveBeenCalled();
  });
  it("keeps the selected provider, brief, quick options and video settings after remount without submitting", async () => {
    mocks.models = {
      image: [
        { id: "gpt-image-2", label: "Image", sourceProfileId: "synthetic-a" },
        { id: "gpt-image-2", label: "Image", sourceProfileId: "synthetic-b" },
      ],
      video: [{ id: "MiniMax-H3", label: "MiniMax-H3" }],
    };
    const ui = renderExpandedWorkbench();
    await waitFor(() => expect(mocks.store.getSnapshot().ready).toBe(true));
    const model = screen.getByRole("combobox", {
      name: "生成模型",
    }) as HTMLSelectElement;
    const chosen = model.options[1].value;
    fireEvent.change(model, { target: { value: chosen } });
    fireEvent.change(
      screen.getByLabelText("画面要求"),
      {
        target: { value: "Synthetic retained brief" },
      },
    );
    const quick = ui.container.querySelector(
      '.ecommerce-modules__grid button[aria-pressed="true"]',
    )!;
    const quickName = quick.textContent!;
    fireEvent.click(quick);
    fireEvent.click(taskButton("视频"));
    fireEvent.change(screen.getByRole("combobox", { name: "生成模型" }), {
      target: { value: '[null,"MiniMax-H3"]' },
    });
    fireEvent.change(screen.getByRole("combobox", { name: "视频比例" }), {
      target: { value: "9:16" },
    });
    ui.unmount();
    const restored = renderExpandedWorkbench();
    expect(ecommerceInputSession.current?.category).toBe("video");
    fireEvent.click(taskButton("商品"));
    expect(
      (screen.getByRole("combobox", { name: "生成模型" }) as HTMLSelectElement)
        .value,
    ).toBe(chosen);
    expect(
      (
        screen.getByPlaceholderText(
          "例如：卧室晨光、暖色背景、突出面料细节。商品名称与真实卖点请填在商品信息中。",
        ) as HTMLTextAreaElement
      ).value,
    ).toBe("Synthetic retained brief");
    const restoredQuick = [
      ...restored.container.querySelectorAll(".ecommerce-modules__grid button"),
    ].find((button) => button.textContent === quickName)!;
    expect(restoredQuick.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(taskButton("视频"));
    expect(
      (screen.getByRole("combobox", { name: "生成模型" }) as HTMLSelectElement)
        .value,
    ).toBe('[null,"MiniMax-H3"]');
    expect(
      (screen.getByRole("combobox", { name: "视频比例" }) as HTMLSelectElement)
        .value,
    ).toBe("9:16");
    expect(mocks.generate).not.toHaveBeenCalled();
    expect(mocks.videoGenerate).not.toHaveBeenCalled();
  });

  it("locks MiniMax image-to-video to the first frame and restores the chosen text-to-video ratio after removal", async () => {
    mocks.models = { video: [{ id: "MiniMax-H3", label: "MiniMax-H3" }] };
    mocks.videoGenerate.mockImplementation(async (params) => {
      await params.onSubmitted("synthetic-ratio-task");
      return ["https://example.invalid/video.mp4"];
    });
    renderExpandedWorkbench();
    expect(mocks.videoStore.getSnapshot().ready).toBe(false);
    fireEvent.click(taskButton("视频"));
    await waitFor(() =>
      expect(mocks.videoStore.getSnapshot().ready).toBe(true),
    );
    fireEvent.click(
      taskButton("带货视频"),
    );
    const ratio = screen.getByRole("combobox", {
      name: "视频比例",
    }) as HTMLSelectElement;
    fireEvent.change(ratio, { target: { value: "9:16" } });
    fireEvent.change(screen.getByLabelText("选择商品原图文件"), {
      target: {
        files: [new File(["synthetic"], "square.png", { type: "image/png" })],
      },
    });
    expect(ratio.disabled).toBe(true);
    expect(ratio.value).toBe("adaptive");
    expect(ratio.selectedOptions[0].textContent).toBe("跟随首帧图片");
    fireEvent.click(
      screen.getByRole("button", { name: "生成 1 条视频", exact: true }),
    );
    await waitFor(() => expect(mocks.videoGenerate).toHaveBeenCalledTimes(1));
    expect(mocks.videoGenerate.mock.calls[0][0]).toMatchObject({
      aspectRatio: "adaptive",
      prompt: expect.stringContaining("视频比例：跟随首帧图片"),
    });
    fireEvent.click(screen.getByRole("button", { name: "移除素材" }));
    expect(ratio.disabled).toBe(false);
    expect(ratio.value).toBe("9:16");
  });
  it("shares reference uploads across both entries and submits the remaining selection", async () => {
    mocks.generate.mockResolvedValue("synthetic-result");
    renderExpandedWorkbench();
    await waitFor(() => expect(mocks.store.getSnapshot().ready).toBe(true));
    const input = screen.getByLabelText("选择商品原图文件") as HTMLInputElement;
    const picker = vi.spyOn(input, "click");
    const first = new File(["first"], "first.png", { type: "image/png" });
    const second = new File(["second"], "second.png", { type: "image/png" });
    const third = new File(["third"], "third.png", { type: "image/png" });
    const fourth = new File(["fourth"], "fourth.png", { type: "image/png" });
    const choose = (files: File[]) =>
      fireEvent.change(input, { target: { files } });
    fireEvent.click(
      screen.getByRole("button", { name: "从预览区上传商品原图", exact: true }),
    );
    expect(picker).toHaveBeenCalledTimes(1);
    choose([first]);
    expect(screen.getByAltText("上传素材 1")).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: /已选择 1\/9 张商品原图/ }),
    );
    expect(picker).toHaveBeenCalledTimes(2);
    choose([first, second]);
    expect(screen.getAllByAltText(/上传素材/)).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "继续添加商品原图" }));
    expect(picker).toHaveBeenCalledTimes(3);
    choose([]); // Cancelling the picker keeps existing references.
    expect(screen.getAllByAltText(/上传素材/)).toHaveLength(2);
    choose([third, fourth]);
    expect(screen.getAllByAltText(/上传素材/)).toHaveLength(4);
    expect(screen.queryByText(/多余图片未添加/)).toBeNull();
    expect(screen.getByRole("button", { name: /已选择 4\/9 张商品原图/ }).hasAttribute("disabled")).toBe(false);
    expect(screen.getByRole("button", { name: "继续添加商品原图" })).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button", { name: "移除素材" })[1]);
    choose([new File(["video"], "clip.mp4", { type: "video/mp4" })]);
    expect(screen.getAllByAltText(/上传素材/)).toHaveLength(3);
    expect(screen.getByText("仅支持 PNG、JPEG、WebP 图片。")).toBeTruthy();
    choose([second]);
    expect(input.value).toBe("");
    fireEvent.click(screen.getAllByRole("button", { name: "移除素材" })[0]);
    manualCreation();
    fireEvent.click(screen.getByRole("button", { name: "生成 4 张图片" }));
    await waitFor(() => expect(mocks.generate).toHaveBeenCalledTimes(4));
    for (const [batch] of mocks.generate.mock.calls) {
      expect(batch.references).toEqual([third, fourth, second]);
    }
  });

  it("removes all image options when switching to video with multiple provider entries", async () => {
    const images = [
      {
        id: "gpt-image-2",
        label: "gpt-image-2",
        sourceProfileId: "synthetic-a",
      },
      {
        id: "gpt-image-2",
        label: "gpt-image-2",
        sourceProfileId: "synthetic-b",
      },
      {
        id: "gpt-image-2.6",
        label: "gpt-image-2.6",
        sourceProfileId: "synthetic-a",
      },
      {
        id: "gpt-image-2.6",
        label: "gpt-image-2.6",
        sourceProfileId: "synthetic-b",
      },
    ];
    mocks.models = {
      image: images,
      video: [...images, { id: "MiniMax-H3", label: "MiniMax-H3" }],
    };
    renderExpandedWorkbench();
    const imageSelect = screen.getByRole("combobox", {
      name: "生成模型",
    }) as HTMLSelectElement;
    const chosen = [...imageSelect.options].find(
      (option) => option.textContent === "gpt-image-2 · synthetic-b",
    )!;
    expect(chosen).toBeTruthy();
    fireEvent.change(imageSelect, { target: { value: chosen.value } });
    expect(imageSelect.value).toBe(chosen.value);
    fireEvent.click(taskButton("视频"));
    const select = screen.getByRole("combobox", {
      name: "生成模型",
    }) as HTMLSelectElement;
    expect([...select.options].map((option) => option.textContent)).toEqual([
      "MiniMax-H3",
    ]);
    fireEvent.click(taskButton("商品"));
    expect(
      (screen.getByRole("combobox", { name: "生成模型" }) as HTMLSelectElement)
        .value,
    ).toBe(chosen.value);
  });
  it("submits video parameters and restores a saved video after leaving the page", async () => {
    mocks.videoGenerate.mockImplementation(async (params) => {
      await params.onSubmitted("synthetic-task");
      return ["https://example.invalid/video.mp4"];
    });
    let ui = renderExpandedWorkbench();
    expect(mocks.videoStore.getSnapshot().ready).toBe(false);
    fireEvent.click(taskButton("视频"));
    await waitFor(() =>
      expect(mocks.videoStore.getSnapshot().ready).toBe(true),
    );
    fireEvent.click(
      taskButton("带货视频"),
    );
    fireEvent.change(ui.container.querySelector('input[type="file"]')!, {
      target: {
        files: [new File(["synthetic"], "product.png", { type: "image/png" })],
      },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "生成 1 条视频", exact: true }),
    );
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "保存视频" })).toBeTruthy(),
    );
    expect(mocks.videoGenerate).toHaveBeenCalledTimes(1);
    expect(mocks.videoGenerate.mock.calls[0][0].size).not.toBe("1024x1024");
    expect(mocks.videoGenerate.mock.calls[0][0].seconds).toBeTruthy();
    ui.unmount();
    ui = renderExpandedWorkbench();
    fireEvent.click(taskButton("视频"));
    fireEvent.click(
      taskButton("带货视频"),
    );
    expect(screen.getByRole("button", { name: "保存视频" })).toBeTruthy();
    expect(mocks.videoGenerate).toHaveBeenCalledTimes(1);
  });
  it("hides unimplemented processors without deleting existing video records or billing", async () => {
    const legacyRecords = [
      "video-remove-background",
      "video-4k",
      "video-enhance",
      "video-remove-watermark",
    ].map((tool) => ({
      version: 1,
      id: `synthetic-legacy-${tool}`,
      tool,
      owner: null,
      createdAt: 1,
      modelRef: { modelId: "synthetic-video" },
      prompt: "SYNTHETIC",
      size: "768P",
      seconds: "5",
      aspectRatio: "16:9",
      status: "complete",
    }));
    const write = vi.fn();
    mocks.videoStore = new EcommerceVideoStore({
      keys: async () => legacyRecords.map((record) => record.id),
      getItem: async (id) =>
        structuredClone(
          legacyRecords.find((record) => record.id === id),
        ) as any,
      setItem: write,
    });
    renderExpandedWorkbench();
    expect(mocks.videoStore.getSnapshot().ready).toBe(false);
    fireEvent.click(taskButton("视频"));
    await waitFor(() =>
      expect(mocks.videoStore.getSnapshot().ready).toBe(true),
    );
    const records = mocks.videoStore.getSnapshot().jobs;
    for (const name of [
      "视频背景移除",
      "视频4K超分",
      "视频变清晰",
      "视频去水印",
    ]) {
      expect(screen.queryByRole("button", { name, exact: true })).toBeNull();
    }
    for (const name of ["视频复刻", "带货视频", "视频压缩"]) {
      expect(screen.getByRole("button", { name, exact: true })).toBeTruthy();
    }
    fireEvent.click(taskButton("商品"));
    fireEvent.click(taskButton("视频"));
    expect(mocks.videoStore.getSnapshot().jobs).toEqual(records);
    expect(records).toHaveLength(4);
    expect(write).not.toHaveBeenCalled();
    expect(mocks.videoGenerate).not.toHaveBeenCalled();
  });
  it("shows first image while the next is running, and keeps working across page remounts", async () => {
    let finish!: (url: string) => void;
    mocks.generate
      .mockResolvedValueOnce("first")
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          }),
      )
      .mockResolvedValue("next");
    const ui = await setup();
    await waitFor(() => expect(mocks.generate).toHaveBeenCalledTimes(2));
    expect(screen.getByRole("region", { name: "系列作品" }).querySelector("img")).toBeTruthy();
    expect(screen.getByText("已完成 1 / 4 张")).toBeTruthy();
    const signal = mocks.generate.mock.calls[1][2];
    ui.unmount();
    renderExpandedWorkbench();
    expect(signal.aborted).toBe(false);
    expect(screen.getByText("已完成 1 / 4 张")).toBeTruthy();
    await act(async () => {
      finish("second");
    });
    await waitFor(() =>
      expect(screen.getByText("已保存 4 / 4 张")).toBeTruthy(),
    );
    expect(mocks.generate).toHaveBeenCalledTimes(4);
    const thumbnail = screen.getByRole("button", { name: "查看核心卖点图" });
    fireEvent.click(thumbnail);
    expect(thumbnail.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByAltText("生成结果").getAttribute("src")).toBe(
      thumbnail.querySelector("img")?.getAttribute("src"),
    );
    expect(mocks.generate).toHaveBeenCalledTimes(4);
    expect(screen.queryByRole("button", { name: "暂停生成" })).toBeNull();
  });
  it("pause preserves completed results; explicit retry only retries that image", async () => {
    mocks.generate
      .mockResolvedValueOnce("first")
      .mockImplementationOnce(async (_batch, _item, _signal, report) => {
        await report({ stage: "sending" });
        return new Promise(() => {});
      });
    await setup();
    await waitFor(() => expect(mocks.generate).toHaveBeenCalledTimes(2));
    fireEvent.click(screen.getByRole("button", { name: "暂停生成" }));
    await waitFor(() => expect(screen.getByText("结果待核对")).toBeTruthy());
    expect(screen.getByRole("region", { name: "系列作品" }).querySelector("img")).toBeTruthy();
    mocks.generate.mockResolvedValueOnce("second");
    fireEvent.click(screen.getByRole("button", { name: "重试这一张" }));
    expect(mocks.generate).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole("button", { name: "确认重试这一张" }));
    await waitFor(() =>
      expect(screen.getByText("已保存 2 / 4 张")).toBeTruthy(),
    );
    expect(mocks.generate).toHaveBeenCalledTimes(3);
    expect(
      screen.getByRole("button", { name: "继续未发送的图片" }),
    ).toBeTruthy();
  });
});

it("keeps exactly one detail exporter when a new detail batch replaces the prior result", async () => {
  mocks.generate.mockResolvedValue("synthetic-result");
  renderExpandedWorkbench();
  await waitFor(() => expect(mocks.store.getSnapshot().ready).toBe(true));
  fireEvent.click(
    taskButton("A+/详情页"),
  );
  fireEvent.change(screen.getByLabelText("选择商品原图文件"), {
    target: {
      files: [new File(["synthetic"], "product.png", { type: "image/png" })],
    },
  });
  manualCreation();
  fireEvent.click(screen.getByRole("button", { name: "生成 5 张图片" }));
  await waitFor(() => expect(mocks.store.getSnapshot().activeId).toBe(""));
  await waitFor(() => expect(mocks.generate).toHaveBeenCalledTimes(5));
  await waitFor(() => expect(mocks.store.getSnapshot().activeId).toBe(""));
  const nextGeneration = await screen.findByRole("button", {
    name: "生成 5 张图片",
  });
  expect(
    screen.getAllByRole("region", { name: "详情页整页导出", exact: true }),
  ).toHaveLength(1);
  fireEvent.click(nextGeneration);
  await waitFor(() => expect(mocks.generate).toHaveBeenCalledTimes(10));
  await waitFor(() => expect(mocks.store.getSnapshot().activeId).toBe(""));
  expect(
    screen.getAllByRole("region", { name: "详情页整页导出", exact: true }),
  ).toHaveLength(1);
});

it("turns a selected AI direction into sixteen independently queued image prompts", async () => {
  mocks.plan.mockResolvedValue({ content: JSON.stringify({ imageObservations: ["蓝色包装"], missingFacts: [], directions: [{ name: "测试设计方向", description: "统一蓝色", palette: "#123456", modules: Array.from({ length: 8 }, (_, i) => ({ label: `模块${i}`, prompt: `独立画面${i}`, title: `标题${i}`, subtitle: "" })) }] }) });
  mocks.generate.mockImplementation(() => new Promise(() => {}));
  renderExpandedWorkbench();
  await waitFor(() => expect(mocks.store.getSnapshot().ready).toBe(true));
  fireEvent.change(screen.getByLabelText("选择商品原图文件"), { target: { files: [new File(["image"], "product.png", { type: "image/png" })] } });
  fireEvent.change(screen.getByLabelText("画面要求"), { target: { value: "蓝色包装鲍鱼，用户提供的商品资料" } });
  fireEvent.change(screen.getByLabelText("文字方式"), { target: { value: "direct" } });
  await clickPlanner();
  await waitFor(() => expect(mocks.plan).toHaveBeenCalledTimes(6));
  expect(mocks.plan.mock.calls[0][0].referenceImages).toHaveLength(1);
  expect(mocks.plan.mock.calls[0][0].referenceImages[0]).toMatch(/^data:image\/png/);
  fireEvent.click(await screen.findByRole("button", { name: /测试设计方向 统一蓝色/ }));
  fireEvent.change(screen.getByLabelText("模块0 · 提示词"), { target: { value: "用户修改：包装在右后方，前景商品特写" } });
  expect((screen.getByLabelText("模块0 · 完整提示词 1") as HTMLTextAreaElement).value).toContain("用户修改：包装在右后方");
  fireEvent.change(screen.getByLabelText("统一方案数"), { target: { value: "2" } });
  fireEvent.click(screen.getByRole("button", { name: "仅选首图" }));
  expect(screen.getByRole("button", { name: "确认生成 2 张图片" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "全选模块" }));
  expect(screen.getByRole("dialog", { name: "确认你的图片方案" })).toBeTruthy();
  expect(mocks.generate).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "确认生成 16 张图片" }));
  await waitFor(() => expect(mocks.generate).toHaveBeenCalledOnce());
  const items = mocks.store.getSnapshot().batches[0].items;
  expect(items).toHaveLength(16);
  expect(new Set(items.map((i: any) => i.prompt)).size).toBe(16);
  expect(items[0].prompt).toContain("蓝色包装鲍鱼");
  expect(items[0].prompt).toContain("用户修改：包装在右后方");
  expect(items.every((i: any) => !i.posterLayout)).toBe(true);
});

 it("shows only fetched models without filling missing recommendation slots", () => {
  mocks.models = { image: [{ id: "gpt-image-2.5-sunburst", label: "GPT", tags: ["runtime"] }] };
  renderExpandedWorkbench();
  const cards = within(screen.getByLabelText("常用生图模型")).getAllByRole("button");
  expect(cards).toHaveLength(1);
  expect(cards.filter(b => !(b as HTMLButtonElement).disabled)).toHaveLength(1);
  expect(cards[0].getAttribute("aria-label")).toContain("gpt-image-2.5-sunburst");
  expect(cards[0].textContent).toContain("精细生成");
  expect(cards[0].textContent).not.toContain("待实测");
 });
 it("lets four configured recommendations select their exact model", () => {
  const ids = ["gpt-image-2.5", "gpt-image-2.5-sunburst", "gpt-image-2.6-flare", "gpt-image-2.6-sunburst", "gpt-image-2.5-1k"];
  mocks.models = { image: ids.map(id => ({ id, label: id, tags: ["runtime"] })) };
  renderExpandedWorkbench();
  const cards = within(screen.getByLabelText("常用生图模型")).getAllByRole("button");
  expect(cards).toHaveLength(4);
  for (let i = 0; i < cards.length; i++) {
    expect((cards[i] as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(cards[i]);
    expect((screen.getByLabelText("生成模型") as HTMLSelectElement).value).toBe(JSON.stringify([null, ids[i]]));
    expect(cards[i].getAttribute("aria-pressed")).toBe("true");
  }
 });

it("does not recommend static fallback or manually entered model IDs", () => {
  mocks.models = { image: [
    { id: "gpt-image-2.5", label: "static" },
    { id: "gpt-image-2.6-flare", label: "manual", tags: ["runtime", "manual"] },
  ] };
  renderExpandedWorkbench();
  expect(within(screen.getByLabelText("常用生图模型")).queryAllByRole("button")).toHaveLength(0);
});

it("requires a product image for the default image-led planner and never silently drops it", async () => {
  renderExpandedWorkbench();
  fireEvent.change(screen.getByLabelText("画面要求"), { target: { value: "蓝色包装" } });
  await clickPlanner();
  expect(await screen.findByText(/请先上传商品原图；/)).toBeTruthy();
  expect(mocks.plan).not.toHaveBeenCalled();
  fireEvent.click(screen.getByLabelText("基于商品原图理解与资料策划（需模型支持识图）"));
  fireEvent.change(screen.getByLabelText("文字方式"), { target: { value: "direct" } });
  mocks.plan.mockResolvedValue({ content: JSON.stringify({ missingFacts: [], directions: [{ name: "文字策划", description: "仅文字", palette: "#123456", modules: [{ label: "首图", prompt: "蓝色商品包装", title: "商品", subtitle: "" }] }] }) });
  await clickPlanner();
  expect(await screen.findByRole("button", { name: /文字策划 仅文字/ })).toBeTruthy();
  expect(mocks.plan.mock.calls[0][0].referenceImages).toBeUndefined();
  expect(mocks.plan.mock.calls[0][0].prompt).toContain("当前为模型整图直出");
  expect(mocks.plan.mock.calls[0][0].prompt).not.toContain("当前为可编辑文字排版");
  fireEvent.click(screen.getByRole("button", { name: /文字策划 仅文字/ }));
  expect((screen.getByLabelText("文字方式") as HTMLSelectElement).value).toBe("direct");
});
it("rejects image-led planning responses that omit image observations", async () => {
  mocks.plan.mockResolvedValue({ content: JSON.stringify({ missingFacts: [], directions: [{ name: "未识图", description: "无依据", palette: "#123456", modules: [{ label: "首图", prompt: "商品", title: "商品", subtitle: "" }] }] }) });
  renderExpandedWorkbench();
  fireEvent.change(screen.getByLabelText("选择商品原图文件"), { target: { files: [new File(["image"], "product.png", { type: "image/png" })] } });
  await clickPlanner();
  expect(await screen.findByText(/策划未返回原图理解/)).toBeTruthy();
  expect(mocks.generate).not.toHaveBeenCalled();
});

it("keeps removed originals dismissed after remount without altering retry history", async () => {
  mocks.generate.mockResolvedValue("synthetic-result");
  const ui = await setup();
  await waitFor(() => expect(mocks.generate).toHaveBeenCalledTimes(4));
  await waitFor(() => expect(mocks.store.getSnapshot().activeId).toBe(""));
  expect(screen.getAllByRole("button", { name: "移除素材" })).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: "移除素材" }));
  expect(screen.queryByRole("button", { name: "移除素材" })).toBeNull();
  expect(mocks.store.getSnapshot().batches[0].references).toHaveLength(1);
  ui.unmount();
  renderExpandedWorkbench();
  await waitFor(() => expect(screen.getByText("已保存 4 / 4 张")).toBeTruthy());
  expect(screen.queryByRole("button", { name: "移除素材" })).toBeNull();
  expect(mocks.store.getSnapshot().batches[0].references).toHaveLength(1);
});

it("accepts nine original images for planning and generation without dropping references", async () => {
  mocks.plan.mockRejectedValue(new Error("synthetic provider error"));
  mocks.generate.mockImplementation(() => new Promise(() => {}));
  renderExpandedWorkbench();
  await waitFor(() => expect(mocks.store.getSnapshot().ready).toBe(true));
  fireEvent.change(screen.getByLabelText("选择商品原图文件"), { target: { files: Array.from({ length: 10 }, (_, i) => new File([`image-${i}`], `product-${i}.png`, { type: "image/png" })) } });
  expect(screen.getAllByRole("button", { name: "移除素材" })).toHaveLength(9);
  expect(screen.getByText(/最多上传 9 张图片/)).toBeTruthy();
  await clickPlanner();
  await waitFor(() => expect(mocks.plan).toHaveBeenCalledOnce());
  expect(mocks.plan.mock.calls[0][0].referenceImages).toHaveLength(9);
  expect(mocks.plan.mock.calls[0][0].modelRef).toEqual({ profileId: "synthetic-profile", modelId: "synthetic-text" });
  expect(await screen.findByText("本次策划未完成")).toBeTruthy();
  expect(screen.getByRole("button", { name: "检查模型配置" })).toBeTruthy();
  expect(mocks.generate).not.toHaveBeenCalled();
  manualCreation();
  fireEvent.click(screen.getByRole("button", { name: "生成 4 张图片" }));
  await waitFor(() => expect(mocks.generate).toHaveBeenCalledOnce());
  expect(mocks.store.getSnapshot().batches[0].references).toHaveLength(9);
});

it("retains nine unsubmitted originals across leaving and returning, including explicit removals", async () => {
  let ui = renderExpandedWorkbench();
  await waitFor(() => expect(mocks.store.getSnapshot().ready).toBe(true));
  const files = Array.from({ length: 9 }, (_, i) => new File([`original-${i}`], `original-${i}.png`, { type: "image/png" }));
  fireEvent.change(screen.getByLabelText("选择商品原图文件"), { target: { files } });
  fireEvent.change(screen.getByLabelText("画面要求"), { target: { value: "保留我的商品说明" } });
  ui.unmount();
  ui = renderExpandedWorkbench();
  expect(screen.getAllByRole("button", { name: "移除素材" })).toHaveLength(9);
  expect(ecommerceInputSession.current?.files).toEqual(files);
  expect((screen.getByLabelText("画面要求") as HTMLTextAreaElement).value).toBe("保留我的商品说明");
  fireEvent.click(screen.getAllByRole("button", { name: "移除素材" })[3]);
  ui.unmount();
  ui = renderExpandedWorkbench();
  expect(screen.getAllByRole("button", { name: "移除素材" })).toHaveLength(8);
  expect(ecommerceInputSession.current?.files).toEqual(files.filter((_, i) => i !== 3));
  expect(mocks.generate).not.toHaveBeenCalled();
});

it("does not overwrite a newly uploaded draft with an older generated batch on return", async () => {
  mocks.generate.mockResolvedValue("synthetic-result");
  let ui = await setup();
  await waitFor(() => expect(mocks.store.getSnapshot().activeId).toBe(""));
  fireEvent.click(screen.getByRole("button", { name: "移除素材" }));
  const fresh = new File(["fresh bytes"], "fresh.png", { type: "image/png" });
  fireEvent.change(screen.getByLabelText("选择商品原图文件"), { target: { files: [fresh] } });
  expect(screen.queryByText("已保存 4 / 4 张")).toBeNull();
  ui.unmount();
  ui = renderExpandedWorkbench();
  await waitFor(() => expect(screen.queryByText("已保存 4 / 4 张")).toBeNull());
  expect(ecommerceInputSession.current?.files).toEqual([fresh]);
  expect(mocks.store.getSnapshot().batches[0].references[0].name).toBe("product.png");
  expect(screen.getByRole("button", { name: "新建创作" })).toBeTruthy();
});

it("keeps a fresh task empty while allowing explicit history recovery", async () => {
  const makeRecord = (id: string, createdAt: number, filename: string) => ({
    version: 1, id, createdAt, title: "Synthetic", tool: "product-set", owner: null,
    modelRef: { modelId: "synthetic-image", profileId: null }, size: "auto",
    references: [new File([filename], filename, { type: "image/png" })], referenceRoles: ["product"],
    items: [{ id: `${id}-item`, label: "旧结果", prompt: "旧商品", status: "complete", attempts: [], image: new Blob(["image"], { type: "image/png" }) }],
  });
  const records = new Map<string, any>([
    ["batch:older", makeRecord("older", 1, "old.png")],
    ["batch:latest", makeRecord("latest", 2, "latest.png")],
  ]);
  const db = {
    keys: async () => [...records.keys()],
    getItem: async <T,>(key: string) => records.get(key) as T,
    setItem: async <T,>(key: string, value: T) => { records.set(key, value); return value; },
  };
  mocks.store = new EcommerceJobStore(db);
  let ui = renderExpandedWorkbench();
  await waitFor(() => expect(screen.getByRole("button", { name: "新建创作" })).toBeTruthy());
  // Loading persisted records must not select a previous product on a cold start.
  expect((screen.getByLabelText("生成记录") as HTMLSelectElement).value).toBe("");
  expect(screen.queryByText(/1 张已保存/)).toBeNull();
  fireEvent.change(screen.getByLabelText("生成记录"), { target: { value: "latest" } });
  await waitFor(() => expect(ecommerceInputSession.current?.files[0]?.name).toBe("latest.png"));
  fireEvent.click(screen.getByRole("button", { name: "新建创作" }));
  expect(screen.queryByText("已保存 1 / 1 张")).toBeNull();
  expect(screen.getByRole("region", { name: "开始创作" })).toBeTruthy();
  ui.unmount();
  ecommerceInputSession.current = undefined;
  mocks.store = new EcommerceJobStore(db);
  ui = renderExpandedWorkbench();
  await waitFor(() => expect(mocks.store.getSnapshot().ready).toBe(true));
  expect((screen.getByLabelText("生成记录") as HTMLSelectElement).value).toBe("");
  expect(screen.queryByText(/1 张已保存/)).toBeNull();
  expect(ecommerceInputSession.current?.files).toEqual([]);
  const history = screen.getByLabelText("生成记录") as HTMLSelectElement;
  fireEvent.change(history, { target: { value: "older" } });
  await waitFor(() => expect(screen.getByText("1 / 1 张作品 · 保存在本机")).toBeTruthy());
  await waitFor(() => expect(ecommerceInputSession.current?.files[0]?.name).toBe("old.png"));
  ui.unmount();
  renderExpandedWorkbench();
  expect((screen.getByLabelText("生成记录") as HTMLSelectElement).value).toBe("older");
  expect(ecommerceInputSession.current?.files[0]?.name).toBe("old.png");
  expect(mocks.generate).not.toHaveBeenCalled();
});

it("keeps originals and the selected category when switching tools and returning to the page", async () => {
  let ui = renderExpandedWorkbench();
  await waitFor(() => expect(mocks.store.getSnapshot().ready).toBe(true));
  const file = new File(["product"], "product.png", { type: "image/png" });
  fireEvent.change(screen.getByLabelText("选择商品原图文件"), { target: { files: [file] } });
  fireEvent.click(taskButton("穿戴"));
  expect(ecommerceInputSession.current?.files).toEqual([]);
  ui.unmount();
  ui = renderExpandedWorkbench();
  expect(ecommerceInputSession.current?.category).toBe("apparel");
  expect(ecommerceInputSession.current?.files).toEqual([]);
  fireEvent.click(taskButton("商品"));
  expect(screen.getAllByRole("button", { name: "移除素材" })).toHaveLength(1);
});

function reviewPlan() {
  return { content: JSON.stringify({ imageObservations: ["蓝色包装"], missingFacts: [], directions: [
    { name: "自然摄影", description: "柔光白底", palette: "#123456", modules: [{ label: "首图", prompt: "蓝色包装置于白色桌面", title: "商品展示", subtitle: "" }] },
    { name: "生活场景", description: "自然窗光", palette: "#654321", modules: [{ label: "场景图", prompt: "蓝色包装置于窗边", title: "场景展示", subtitle: "" }] },
  ] }) };
}
it("continues planning across page unmount and restores all directions, settings and edits", async () => {
  let complete!: (value: any) => void;
  mocks.plan.mockImplementation(() => new Promise(resolve => { complete = resolve; }));
  let ui = renderExpandedWorkbench();
  fireEvent.change(screen.getByLabelText("每套模块数"), { target: { value: "4" } });
  fireEvent.click(screen.getByLabelText("允许食品食用场景示意（不改变实际售卖状态）"));
  fireEvent.change(screen.getByLabelText("选择商品原图文件"), { target: { files: [new File(["p"], "p.png", { type: "image/png" })] } });
  await clickPlanner();
  await waitFor(() => expect(mocks.plan).toHaveBeenCalledOnce());
  const signal = mocks.plan.mock.calls[0][1].signal;
  ui.unmount();
  expect(signal.aborted).toBe(false);
  ui = renderExpandedWorkbench();
  expect((screen.getByRole("button", { name: "正在策划设计方向…" }) as HTMLButtonElement).disabled).toBe(true);
  expect(mocks.plan).toHaveBeenCalledOnce();
  ui.unmount();
  mocks.plan.mockResolvedValue(reviewPlan());
  await act(async () => complete(reviewPlan()));
  expect(mocks.generate).not.toHaveBeenCalled();
  ui = renderExpandedWorkbench();
  expect(await screen.findByRole("dialog", { name: "确认你的图片方案" })).toBeTruthy();
  expect(screen.getByText("原图理解 · 请先核对")).toBeTruthy();
  expect(screen.getByRole("button", { name: /生活场景 自然窗光/ })).toBeTruthy();
  fireEvent.change(screen.getByLabelText("首图 · 提示词"), { target: { value: "离开页面也保留这条编辑" } });
  fireEvent.click(screen.getByRole("button", { name: "关闭提示词编辑" }));
  ui.unmount();
  ui = renderExpandedWorkbench();
  expect((screen.getByLabelText("每套模块数") as HTMLSelectElement).value).toBe("4");
  expect((screen.getByLabelText("允许食品食用场景示意（不改变实际售卖状态）") as HTMLInputElement).checked).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "查看并编辑提示词" }));
  fireEvent.click(screen.getByRole("button", { name: /生活场景 自然窗光/ }));
  fireEvent.click(screen.getByRole("button", { name: /自然摄影 柔光白底/ }));
  expect((screen.getByLabelText("首图 · 提示词") as HTMLTextAreaElement).value).toBe("离开页面也保留这条编辑");
});

it("isolates background plans by tool and lets the returned page stop without accepting late responses", async () => {
  let complete!: (value: any) => void;
  mocks.plan.mockImplementation(() => new Promise(resolve => { complete = resolve; }));
  renderExpandedWorkbench();
  fireEvent.change(screen.getByLabelText("选择商品原图文件"), { target: { files: [new File(["p"], "p.png", { type: "image/png" })] } });
  await clickPlanner();
  await waitFor(() => expect(mocks.plan).toHaveBeenCalledOnce());
  const signal = mocks.plan.mock.calls[0][1].signal;
  fireEvent.click(taskButton("A+/详情页"));
  expect(signal.aborted).toBe(false);
  await waitFor(() => expect((screen.getByRole("button", { name: "AI 帮我设计" }) as HTMLButtonElement).disabled).toBe(false));
  expect(screen.queryByRole("button", { name: "停止策划" })).toBeNull();
  fireEvent.click(taskButton("商品套图"));
  fireEvent.click(screen.getByRole("button", { name: "停止策划" }));
  await screen.findByText(/策划已停止/);
  expect(signal.aborted).toBe(true);
  mocks.plan.mockResolvedValue(reviewPlan());
  await act(async () => complete(reviewPlan()));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(ecommercePlannerSessions.getDrafts()["product-set"]).toBeUndefined();
  expect(mocks.generate).not.toHaveBeenCalled();
  mocks.plan.mockResolvedValue(reviewPlan());
  await clickPlanner();
  expect(await screen.findByRole("dialog")).toBeTruthy();
  expect(mocks.plan).toHaveBeenCalledTimes(7);
});

it("opens an editable review automatically, retains edits across directions and closing, and submits only on confirmation", async () => {
  mocks.plan.mockResolvedValue(reviewPlan());
  mocks.generate.mockImplementation(() => new Promise(() => {}));
  renderExpandedWorkbench();
  await waitFor(() => expect(mocks.store.getSnapshot().ready).toBe(true));
  fireEvent.change(screen.getByLabelText("选择商品原图文件"), { target: { files: [new File(["image"], "product.png", { type: "image/png" })] } });
  await clickPlanner();
  const modal = await screen.findByRole("dialog", { name: "确认你的图片方案" });
  expect(mocks.generate).not.toHaveBeenCalled();
  fireEvent.change(within(modal).getByLabelText("首图 · 提示词"), { target: { value: "修改后的蓝色包装特写" } });
  fireEvent.click(within(modal).getByRole("button", { name: /生活场景 自然窗光/ }));
  fireEvent.click(within(modal).getByRole("button", { name: /自然摄影 柔光白底/ }));
  expect((screen.getByLabelText("首图 · 提示词") as HTMLTextAreaElement).value).toBe("修改后的蓝色包装特写");
  fireEvent.click(within(modal).getByRole("button", { name: "稍后生成" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(mocks.generate).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "查看并编辑提示词" }));
  expect((screen.getByLabelText("首图 · 提示词") as HTMLTextAreaElement).value).toBe("修改后的蓝色包装特写");
  fireEvent.click(screen.getByRole("button", { name: "仅选首图" }));
  fireEvent.change(screen.getByLabelText("首图 · 提示词"), { target: { value: " " } });
  expect((screen.getByRole("button", { name: "确认生成 1 张图片" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(screen.getByLabelText("首图 · 提示词"), { target: { value: "修改后的蓝色包装特写" } });
  fireEvent.change(screen.getByLabelText("统一方案数"), { target: { value: "2" } });
  const confirm = screen.getByRole("button", { name: "确认生成 2 张图片" });
  fireEvent.click(confirm);
  fireEvent.click(confirm);
  await waitFor(() => expect(mocks.generate).toHaveBeenCalledOnce());
  expect(mocks.store.getSnapshot().batches).toHaveLength(1);
  expect(mocks.store.getSnapshot().batches[0].items).toHaveLength(2);
  expect(mocks.store.getSnapshot().batches[0].items[0].prompt).toContain("修改后的蓝色包装特写");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});
it("keeps the review and edited prompts when task submission fails", async () => {
  mocks.plan.mockResolvedValue(reviewPlan());
  renderExpandedWorkbench();
  await waitFor(() => expect(mocks.store.getSnapshot().ready).toBe(true));
  vi.spyOn(mocks.store, "start").mockRejectedValueOnce(new Error("合成存储失败"));
  fireEvent.change(screen.getByLabelText("选择商品原图文件"), { target: { files: [new File(["image"], "product.png", { type: "image/png" })] } });
  await clickPlanner();
  const modal = await screen.findByRole("dialog", { name: "确认你的图片方案" });
  fireEvent.click(within(modal).getByRole("button", { name: "仅选首图" }));
  fireEvent.click(within(modal).getByRole("button", { name: "确认生成 1 张图片" }));
  await within(modal).findByText("合成存储失败");
  expect(screen.getByRole("dialog")).toBeTruthy();
  expect((screen.getByLabelText("首图 · 提示词") as HTMLTextAreaElement).value).toBe("蓝色包装置于白色桌面");
  expect(mocks.generate).not.toHaveBeenCalled();
});

it("sends separate product and style images to planning and carries commercial requirements into real queued items", async () => {
  const response = JSON.parse(reviewPlan().content);
  response.styleObservations = ["暖侧光、主体特写和后景包装，迁移到当前商品，不搬用参考品牌"];
  mocks.plan.mockResolvedValue({ content: JSON.stringify(response) });
  mocks.generate.mockImplementation(() => new Promise(() => {}));
  renderExpandedWorkbench();
  await waitFor(() => expect(mocks.store.getSnapshot().ready).toBe(true));
  expect((screen.getByLabelText("文字方式") as HTMLSelectElement).value).toBe("direct");
  const product = new File(["product bytes"], "product.png", { type: "image/png" });
  const style = new File(["style bytes"], "style.png", { type: "image/png" });
  fireEvent.change(screen.getByLabelText("选择商品原图文件"), { target: { files: [product] } });
  fireEvent.click(screen.getByRole("button", { name: "风格参考图 选填" }));
  fireEvent.change(screen.getByLabelText("上传风格参考图"), { target: { files: [style] } });
  fireEvent.change(screen.getByLabelText("商品品类"), { target: { value: "seafood" } });
  fireEvent.click(screen.getByLabelText("允许食品食用场景示意（不改变实际售卖状态）"));
  await clickPlanner();
  const modal = await screen.findByRole("dialog");
  const request = mocks.plan.mock.calls[0][0];
  expect(request.referenceImages).toHaveLength(2);
  expect(atob(request.referenceImages[0].split(",")[1])).toBe("product bytes");
  expect(atob(request.referenceImages[1].split(",")[1])).toBe("style bytes");
  expect(request.prompt).toContain("第2至2张为效果风格参考");
  expect(request.prompt).toContain("用户允许食品食用场景示意");
  expect(within(modal).getByText("风格参考 · 视觉迁移方案")).toBeTruthy();
  fireEvent.click(within(modal).getByRole("button", { name: "仅选首图" }));
  fireEvent.click(within(modal).getByRole("button", { name: "确认生成 1 张图片" }));
  await waitFor(() => expect(mocks.generate).toHaveBeenCalledOnce());
  const batch = mocks.store.getSnapshot().batches[0];
  expect(batch.referenceRoles).toEqual(["product", "style"]);
  expect(batch.items[0].posterLayout).toBeUndefined();
  expect(batch.items[0].prompt).toContain("商业广告设计前置要求");
  expect(batch.items[0].prompt).toContain(response.styleObservations[0]);
  expect(batch.items[0].prompt).not.toContain("画面上方留出约28%");
});

it("does not silently accept a plan which ignored the uploaded style reference", async () => {
  mocks.plan.mockResolvedValue(reviewPlan());
  renderExpandedWorkbench();
  await waitFor(() => expect(mocks.store.getSnapshot().ready).toBe(true));
  fireEvent.change(screen.getByLabelText("选择商品原图文件"), { target: { files: [new File(["p"], "p.png", { type: "image/png" })] } });
  fireEvent.click(screen.getByRole("button", { name: "风格参考图 选填" }));
  fireEvent.change(screen.getByLabelText("上传风格参考图"), { target: { files: [new File(["s"], "s.png", { type: "image/png" })] } });
  await clickPlanner();
  await screen.findByText(/策划未返回风格参考分析/);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(mocks.generate).not.toHaveBeenCalled();
});


it("defaults to a compact AI path and preserves drafts and uploads across mode changes and remount", async () => {
  mocks.plan.mockResolvedValue(reviewPlan());
  mocks.generate.mockResolvedValue("synthetic-manual");
  let ui = render(React.createElement(EcommerceWorkbench));
  await waitFor(() => expect(mocks.store.getSnapshot().ready).toBe(true));
  expect(screen.getByRole("button", { name: "AI 策划", exact: true }).getAttribute("aria-pressed")).toBe("true");
  expect(ui.container.querySelector(".ec-creation-settings")?.hasAttribute("open")).toBe(false);
  expect(ui.container.querySelector(".ec-planner-settings")?.hasAttribute("open")).toBe(false);
  expect(screen.queryByRole("button", { name: "生成 4 张图片" })).toBeNull();
  const file = new File(["product"], "draft.png", { type: "image/png" });
  fireEvent.change(screen.getByLabelText("选择商品原图文件"), { target: { files: [file] } });
  await clickPlanner();
  const modal = await screen.findByRole("dialog");
  fireEvent.change(within(modal).getByLabelText("首图 · 提示词"), { target: { value: "AI专属的蓝色包装特写" } });
  fireEvent.click(within(modal).getByRole("button", { name: "稍后生成" }));
  manualCreation();
  expect(screen.queryByRole("button", { name: "AI 帮我设计" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "生成 4 张图片" }));
  await waitFor(() => expect(mocks.generate).toHaveBeenCalledTimes(4));
  expect(mocks.store.getSnapshot().batches[0].items.every((item: any) => !item.prompt.includes("AI专属的"))).toBe(true);
  ui.unmount();
  ui = render(React.createElement(EcommerceWorkbench));
  expect(screen.getByRole("button", { name: "手动创作", exact: true }).getAttribute("aria-pressed")).toBe("true");
  expect(ecommerceInputSession.current?.files).toEqual([file]);
  fireEvent.click(screen.getByRole("button", { name: "AI 策划", exact: true }));
  fireEvent.click(screen.getByRole("button", { name: "查看并编辑提示词" }));
  expect((screen.getByLabelText("首图 · 提示词") as HTMLTextAreaElement).value).toBe("AI专属的蓝色包装特写");
  expect(mocks.plan).toHaveBeenCalledTimes(6);
  fireEvent.click(screen.getByRole("button", { name: "返回手动规划" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "AI 策划", exact: true }));
  fireEvent.click(screen.getByRole("button", { name: "查看并编辑提示词" }));
  expect((screen.getByLabelText("首图 · 提示词") as HTMLTextAreaElement).value).toBe("AI专属的蓝色包装特写");
});

it("keeps an in-flight plan when switching modes and shows its review only in AI mode", async () => {
  let complete!: (value: any) => void;
  mocks.plan.mockImplementation(() => new Promise(resolve => { complete = resolve; }));
  render(React.createElement(EcommerceWorkbench));
  fireEvent.change(screen.getByLabelText("选择商品原图文件"), { target: { files: [new File(["p"], "p.png", { type: "image/png" })] } });
  await clickPlanner();
  await waitFor(() => expect(mocks.plan).toHaveBeenCalledOnce());
  manualCreation();
  mocks.plan.mockResolvedValue(reviewPlan());
  await act(async () => complete(reviewPlan()));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(mocks.generate).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "AI 策划", exact: true }));
  expect(await screen.findByRole("dialog", { name: "确认你的图片方案" })).toBeTruthy();
});


it("accepts a plan taking longer than the old two-minute limit", async () => {
  let complete!: (value: any) => void;
  mocks.plan.mockImplementation(() => new Promise(resolve => { complete = resolve; }));
  renderExpandedWorkbench();
  fireEvent.change(screen.getByLabelText("选择商品原图文件"), { target: { files: [new File(["p"], "p.png", { type: "image/png" })] } });
  await waitFor(() => expect((screen.getByRole("button", { name: "AI 帮我设计" }) as HTMLButtonElement).disabled).toBe(false));
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    fireEvent.click(screen.getByRole("button", { name: "AI 帮我设计" }));
    // FileReader uses real event delivery, while only the deadline is accelerated.
    await act(async () => { for (let i = 0; i < 20 && !mocks.plan.mock.calls.length; i++) await new Promise(resolve => setImmediate(resolve)); });
    expect(mocks.plan).toHaveBeenCalledOnce();
    await act(async () => { await vi.advanceTimersByTimeAsync(180000); });
    expect(mocks.plan.mock.calls[0][1].signal.aborted).toBe(false);
    mocks.plan.mockResolvedValue(reviewPlan());
  await act(async () => complete(reviewPlan()));
    expect(screen.getByRole("dialog", { name: "确认你的图片方案" })).toBeTruthy();
    expect(mocks.plan).toHaveBeenCalledTimes(6);
  } finally { vi.useRealTimers(); }
});

it('review regression: resumed batches retain edits in both selected and other directions and append new modules', async () => {
  mocks.plan.mockResolvedValueOnce(reviewPlan()).mockResolvedValueOnce(reviewPlan()).mockResolvedValueOnce(reviewPlan()).mockRejectedValueOnce(new Error('synthetic fourth batch failure'));
  renderExpandedWorkbench();
  fireEvent.change(screen.getByLabelText('选择商品原图文件'), {target:{files:[new File(['p'],'p.png',{type:'image/png'})]}});
  await clickPlanner();
  await screen.findByRole('dialog');
  expect(ecommercePlannerSessions.get('product-set').plan!.directions.map(d=>d.modules.length)).toEqual([8,4]);
  fireEvent.change(screen.getByLabelText('首图 · 提示词'),{target:{value:'edited first'}});
  fireEvent.click(screen.getByRole('button',{name:'仅选首图'}));
  fireEvent.click(screen.getByRole('button',{name:/生活场景 自然窗光/}));
  fireEvent.change(screen.getByLabelText('场景图 · 提示词'),{target:{value:'edited second'}});
  fireEvent.click(screen.getByRole('button',{name:'仅选首图'}));
  fireEvent.click(screen.getByRole('button',{name:'稍后生成'}));
  mocks.plan.mockResolvedValue(reviewPlan());
  fireEvent.click(screen.getByRole('button',{name:'继续策划剩余方向'}));
  await screen.findByRole('dialog');
  const state=ecommercePlannerSessions.get('product-set');
  expect(state.plan!.directions.map(d=>d.modules.length)).toEqual([8,8,8]);
  expect(state.plan!.directions[0].modules[0].prompt).toBe('edited first');
  expect(state.plan!.directions[0].modules.slice(1).every(m=>!m.selected)).toBe(true);
  const draft=ecommercePlannerSessions.getDrafts()['product-set']!;
  expect(draft.direction.id).toBe('direction-1');
  expect(draft.direction.modules).toHaveLength(8);
  expect(draft.direction.modules[0].prompt).toBe('edited second');
  expect(draft.direction.modules.slice(1,4).every(m=>!m.selected)).toBe(true);
  expect(mocks.plan).toHaveBeenCalledTimes(7);
});

it("blocks a finished plan after changing product facts, without dropping edited prompts", async () => {
  mocks.plan.mockResolvedValue(reviewPlan());
  renderExpandedWorkbench();
  fireEvent.change(screen.getByLabelText("选择商品原图文件"), { target: { files: [new File(["p"], "p.png", {type:"image/png"})] } });
  fireEvent.change(screen.getByLabelText("画面要求"), {target:{value:"纯棉睡衣"}});
  await clickPlanner();
  await screen.findByRole("dialog");
  fireEvent.change(screen.getByLabelText("首图 · 提示词"), {target:{value:"纯棉睡衣作为主体，床边自然柔光"}});
  fireEvent.click(screen.getByRole("button",{name:"关闭提示词编辑"}));
  fireEvent.change(screen.getByLabelText("画面要求"), {target:{value:"新的商品：皮革手提包"}});
  await waitFor(()=>expect(screen.getAllByText(/当前方案已过期/).length).toBeGreaterThan(0));
  fireEvent.click(screen.getByRole("button",{name:"查看并编辑提示词"}));
  expect((screen.getByLabelText("首图 · 提示词") as HTMLTextAreaElement).value).toContain("纯棉睡衣");
  expect((screen.getByRole("button",{name:"确认生成 8 张图片"}) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole("button",{name:"确认生成 8 张图片"}));
  expect(mocks.generate).not.toHaveBeenCalled();
});
it("rejects an old in-flight response after remount and replacement with a same-name product image", async () => {
  let complete!: (value:any)=>void;
  mocks.plan.mockImplementation(()=>new Promise(resolve=>{complete=resolve;}));
  const ui=renderExpandedWorkbench();
  fireEvent.change(screen.getByLabelText("选择商品原图文件"),{target:{files:[new File(["pajamas"],"product.png",{type:"image/png"})]}});
  await clickPlanner();await waitFor(()=>expect(mocks.plan).toHaveBeenCalledOnce());
  const signal=mocks.plan.mock.calls[0][1].signal;
  ui.unmount();renderExpandedWorkbench();
  fireEvent.click(screen.getByRole("button",{name:"移除素材"}));
  fireEvent.change(screen.getByLabelText("选择商品原图文件"),{target:{files:[new File(["handbag"],"product.png",{type:"image/png"})]}});
  await waitFor(()=>expect(signal.aborted).toBe(true));
  await act(async()=>complete(reviewPlan()));
  expect(ecommercePlannerSessions.getDrafts()["product-set"]).toBeUndefined();
  expect(screen.queryByRole("dialog")).toBeNull();expect(mocks.generate).not.toHaveBeenCalled();
});
it("refuses a handbag plan for sleepwear before exposing a usable design", async () => {
  const result=reviewPlan();const payload=JSON.parse(result.content);
  payload.directions[0].modules[0].prompt="商业摄影质感，真皮手提包作为唯一主体置于画面右下方。";
  mocks.plan.mockResolvedValue({content:JSON.stringify(payload)});
  renderExpandedWorkbench();
  fireEvent.change(screen.getByLabelText("选择商品原图文件"),{target:{files:[new File(["p"],"p.png",{type:"image/png"})]}});
  fireEvent.change(screen.getByLabelText("画面要求"),{target:{value:"睡衣"}});
  await clickPlanner();await screen.findByText(/从睡衣写成了包/);
  expect(ecommercePlannerSessions.getDrafts()["product-set"]).toBeUndefined();
  expect(mocks.plan).toHaveBeenCalledOnce();expect(mocks.generate).not.toHaveBeenCalled();
  expect(screen.queryByRole("button",{name:"检查模型配置"})).toBeNull();
});
it("defaults to DeepSeek, persists manual choice, and visibly recovers from an unavailable selection", () => {
  mocks.models={text:[{id:"gpt-synthetic",sourceProfileId:"a"},{id:"deepseek-synthetic",sourceProfileId:"b"}]};
  let ui=renderExpandedWorkbench();
  const selection=()=>screen.getByLabelText("策划文字模型") as HTMLSelectElement;
  expect(selection().value).toContain("deepseek-synthetic");
  const other=Array.from(selection().options).find(o=>o.value.includes("gpt-synthetic"))!.value;
  fireEvent.change(selection(),{target:{value:other}});
  ui.unmount();ui=renderExpandedWorkbench();expect(selection().value).toBe(other);
  ui.unmount();mocks.models.text=mocks.models.text.slice(1);renderExpandedWorkbench();
  expect(selection().value).toContain("deepseek-synthetic");
  expect(screen.getByText(/原先选择的模型已不可用/)).toBeTruthy();expect(mocks.plan).not.toHaveBeenCalled();
});

it("defaults to the requested Flash revision for product planning and retains a manual override", async () => {
  mocks.models={text:[{id:"deepseek-v4-flash",sourceProfileId:"a",recommendedScore:100},{id:"deepseek-v4.1-flash-1017",sourceProfileId:"b"}]};
  let ui=renderExpandedWorkbench();
  fireEvent.change(screen.getByLabelText("选择商品原图文件"),{target:{files:[new File(["synthetic"],"product.png",{type:"image/png"})]}});
  const selection=()=>screen.getByLabelText("策划文字模型") as HTMLSelectElement;
  await waitFor(()=>expect(selection().value).toContain("deepseek-v4.1-flash-1017"));
  expect(mocks.plan).not.toHaveBeenCalled();
  mocks.plan.mockRejectedValue(new Error("Synthetic planning failure"));
  await clickPlanner();
  await screen.findByText(/Synthetic planning failure/);
  expect(mocks.plan).toHaveBeenCalledOnce();
  expect(mocks.plan.mock.calls[0][0]).toMatchObject({
    model:"deepseek-v4.1-flash-1017",
    modelRef:{modelId:"deepseek-v4.1-flash-1017",profileId:"b"},
  });
  const old=Array.from(selection().options).find(o=>o.value.includes("deepseek-v4-flash"))!.value;
  fireEvent.change(selection(),{target:{value:old}});
  ui.unmount();ui=renderExpandedWorkbench();
  expect(selection().value).toBe(old);
  expect(mocks.plan).toHaveBeenCalledOnce();
});

it("does not restore deleted-result inputs or older results on cold start, and remembers removal", async () => {
  const makeRecord = (id: string, createdAt: number, filename: string, items: any[]) => ({
    version: 1, id, createdAt, title: "Synthetic", tool: "product-set", owner: null,
    modelRef: { modelId: "synthetic-image", profileId: null }, size: "auto",
    references: [new File([filename], filename, { type: "image/png" })], referenceRoles: ["product"], items,
  });
  const records = new Map<string, any>([
    ["batch:older", makeRecord("older", 1, "old.png", [{ id: "old", label: "旧结果", prompt: "旧商品", status: "failed", attempts: [] }])],
    ["batch:latest", makeRecord("latest", 2, "latest.png", [])],
  ]);
  const db = { keys: async () => [...records.keys()], getItem: async <T,>(key: string) => records.get(key) as T,
    setItem: async <T,>(key: string, value: T) => { records.set(key, value); return value; } };
  mocks.store = new EcommerceJobStore(db);
  const ui = renderExpandedWorkbench();
  await waitFor(() => expect(mocks.store.getSnapshot().ready).toBe(true));
  expect(ecommerceInputSession.current?.files).toEqual([]);
  expect(Array.from((screen.getByLabelText("生成记录") as HTMLSelectElement).options).filter((option) => option.value)).toHaveLength(1);
  expect((screen.getByLabelText("生成记录") as HTMLSelectElement).value).toBe("");
  fireEvent.change(screen.getByLabelText("生成记录"), { target: { value: "older" } });
  await waitFor(() => expect(ecommerceInputSession.current?.files[0]?.name).toBe("old.png"));
  fireEvent.click(screen.getByRole("button", { name: "移除素材" }));
  ui.unmount(); ecommerceInputSession.current = undefined;
  mocks.store = new EcommerceJobStore(db);
  renderExpandedWorkbench();
  await waitFor(() => expect(mocks.store.getSnapshot().ready).toBe(true));
  expect(screen.queryByRole("button", { name: "移除素材" })).toBeNull();
  expect(ecommerceInputSession.current?.files).toEqual([]);
});

it("keeps planner actions in the dock and preserves edits and selection while navigating the image list", async () => {
  mocks.plan.mockResolvedValue(reviewPlan());
  const ui = renderExpandedWorkbench();
  expect(ui.container.querySelector(".ec-action-dock")!.contains(screen.getByRole("button", { name: "AI 帮我设计" }))).toBe(true);
  fireEvent.change(screen.getByLabelText("选择商品原图文件"), { target: { files: [new File(["synthetic"], "p.png", { type: "image/png" })] } });
  await clickPlanner(); await screen.findByRole("dialog");
  const list = screen.getByRole("navigation", { name: "方案图片清单" });
  const modules = ecommercePlannerSessions.getDrafts()["product-set"]!.direction.modules;
  fireEvent.change(screen.getByLabelText(`${modules[0].label} · 提示词`), { target: { value: "保留第一张的创作修改" } });
  fireEvent.click(within(list).getAllByRole("button")[1]);
  expect((screen.getByLabelText(`${modules[0].label} · 提示词`).closest(".ec-ai-module") as HTMLElement).hidden).toBe(true);
  expect((screen.getByLabelText(`${modules[1].label} · 提示词`).closest(".ec-ai-module") as HTMLElement).hidden).toBe(false);
  fireEvent.change(screen.getByLabelText(`${modules[1].label} · 提示词`), { target: { value: "保留第二张的创作修改" } });
  fireEvent.click(within(list).getAllByRole("checkbox")[1]);
  fireEvent.click(within(list).getAllByRole("button")[0]);
  expect((screen.getByLabelText(`${modules[0].label} · 提示词`) as HTMLTextAreaElement).value).toBe("保留第一张的创作修改");
  expect(ecommercePlannerSessions.getDrafts()["product-set"]!.direction.modules[1]).toMatchObject({ prompt: "保留第二张的创作修改", selected: false });
  fireEvent.click(screen.getByRole("button", { name: "稍后生成" }));
  expect(ui.container.querySelector(".ec-action-dock")!.contains(screen.getByRole("button", { name: "查看并编辑提示词" }))).toBe(true);
  expect(mocks.generate).not.toHaveBeenCalled();
});

it("falls back to the first editor when replanning fewer modules preserves a visible editor", async () => {
  mocks.plan.mockResolvedValue(reviewPlan());
  renderExpandedWorkbench();
  fireEvent.change(screen.getByLabelText("选择商品原图文件"), { target: { files: [new File(["synthetic"], "p.png", { type: "image/png" })] } });
  await clickPlanner(); await screen.findByRole("dialog");
  const list = screen.getByRole("navigation", { name: "方案图片清单" });
  fireEvent.click(within(list).getAllByRole("button")[7]);
  fireEvent.click(screen.getByRole("button", { name: "稍后生成" }));
  fireEvent.change(screen.getByLabelText("每套模块数"), { target: { value: "4" } });
  fireEvent.click(screen.getByRole("button", { name: "重新策划", exact: true }));
  await screen.findByRole("dialog");
  await waitFor(() => expect(ecommercePlannerSessions.get("product-set").busy).toBe(false));
  expect(ecommercePlannerSessions.getDrafts()["product-set"]!.direction.modules).toHaveLength(4);
  expect([...document.querySelectorAll(".ec-module-editor .ec-ai-module")].filter(el => !(el as HTMLElement).hidden)).toHaveLength(1);
});

it("applies the no-copy preference to planning, prompt preview and the submitted image task", async () => {
  mocks.plan.mockResolvedValue(reviewPlan());
  mocks.generate.mockImplementation(() => new Promise(() => {}));
  renderExpandedWorkbench();
  await waitFor(() => expect(mocks.store.getSnapshot().ready).toBe(true));
  fireEvent.change(screen.getByLabelText("画面文字"), { target: { value: "none" } });
  fireEvent.change(screen.getByLabelText("选择商品原图文件"), { target: { files: [new File(["product"], "product.png", { type: "image/png" })] } });
  await clickPlanner();
  const modal = await screen.findByRole("dialog");
  expect(mocks.plan.mock.calls[0][0].prompt).toContain("title和subtitle必须为空字符串");
  expect(within(modal).queryAllByLabelText(/ · 标题$/)).toHaveLength(0);
  const previews = within(modal).getAllByLabelText(/ · 完整提示词 1$/) as HTMLTextAreaElement[];
  expect(previews[0].value).toContain("最终文字要求：无新增文字");
  fireEvent.click(within(modal).getByRole("button", { name: "仅选首图" }));
  fireEvent.click(within(modal).getByRole("button", { name: "确认生成 1 张图片" }));
  await waitFor(() => expect(mocks.generate).toHaveBeenCalledOnce());
  const item = mocks.store.getSnapshot().batches[0].items[0];
  expect(item.posterLayout).toBeUndefined();
  expect(item.prompt).toBe(previews[0].value);
});

it("prefers vision-capable DeepSeek and blocks explicitly selected text-only Pro before sending images", async () => {
  mocks.models={text:[{id:"deepseek-v4-pro",sourceProfileId:"a",recommendedScore:100},{id:"deepseek-v4-flash",sourceProfileId:"b",recommendedScore:1}]};
  renderExpandedWorkbench();
  fireEvent.change(screen.getByLabelText("选择商品原图文件"),{target:{files:[new File(["synthetic"],"p.png",{type:"image/png"})]}});
  const selection=screen.getByLabelText("策划文字模型") as HTMLSelectElement;
  await waitFor(()=>expect(selection.value).toContain("deepseek-v4-flash"));
  const pro=Array.from(selection.options).find(o=>o.value.includes("deepseek-v4-pro"))!.value;
  fireEvent.change(selection,{target:{value:pro}});
  expect(screen.getByText(/所选策划模型明确不支持图片/)).toBeTruthy();
  expect((screen.getByRole("button",{name:"AI 帮我设计"}) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole("button",{name:"AI 帮我设计"}));
  expect(mocks.plan).not.toHaveBeenCalled();
});


it("keeps draft fields mounted when the right inspector collapses and exposes processing tasks through the picker", async () => {
  const ui = render(React.createElement(EcommerceWorkbench));
  const draft = screen.getByLabelText("已确认的商品资料") as HTMLTextAreaElement;
  fireEvent.change(draft, { target: { value: "合成测试商品资料" } });
  const picker = screen.getByLabelText("选择创作任务");
  expect(picker.textContent).toContain("商品套图");
  fireEvent.click(screen.getByRole("button", { name: "收起配置侧栏" }));
  expect(ui.container.querySelector(".ecommerce-studio")?.getAttribute("data-sidebar")).toBe("collapsed");
  expect(screen.getByLabelText("已确认的商品资料")).toBe(draft);
  fireEvent.click(screen.getByRole("button", { name: "展开配置侧栏" }));
  expect(draft.value).toBe("合成测试商品资料");
  fireEvent.click(taskButton("白底精修"));
  expect((picker.parentElement as HTMLDetailsElement).open).toBe(false);
  expect(picker.textContent).toContain("白底精修");
  fireEvent.click(taskButton("视频"));
  fireEvent.click(taskButton("视频压缩"));
  expect(screen.getByText("上传待压缩视频")).toBeTruthy();
  fireEvent.click(taskButton("商品"));
  fireEvent.click(taskButton("商品套图"));
  expect((screen.getByLabelText("已确认的商品资料") as HTMLTextAreaElement).value).toBe("合成测试商品资料");
  expect(mocks.generate).not.toHaveBeenCalled();
  expect(mocks.videoGenerate).not.toHaveBeenCalled();
});

it("review: reopens a preview closed before explicit history recovery", async () => {
  const record = {
    version: 1, id: "review-history", createdAt: 1, title: "Synthetic", tool: "product-set", owner: null,
    modelRef: { modelId: "synthetic-image", profileId: null }, size: "auto",
    references: [new File(["source"], "source.png", { type: "image/png" })], referenceRoles: ["product"],
    items: [{ id: "review-item", label: "合成历史成果", prompt: "合成商品", status: "complete", attempts: [], image: new Blob(["image"], { type: "image/png" }) }],
  };
  mocks.store = new EcommerceJobStore({
    keys: async () => ["batch:review-history"],
    getItem: async () => record as any,
    setItem: async (_key, value) => value,
  });
  const ui = renderExpandedWorkbench();
  await waitFor(() => expect(mocks.store.getSnapshot().ready).toBe(true));
  const preview = ui.container.querySelector<HTMLDetailsElement>(".ec-preview-disclosure")!;
  expect(preview.open).toBe(true);
  fireEvent.click(preview.querySelector("summary")!);
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
  expect(preview.open).toBe(false);
  fireEvent.change(screen.getByLabelText("生成记录"), { target: { value: "review-history" } });
  const thumbnail = await screen.findByRole("button", { name: "查看合成历史成果" });
  fireEvent.click(thumbnail);
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
  expect(preview.open).toBe(true);
  expect(screen.getByRole("button", { name: "单张编辑" }).getAttribute("aria-pressed")).toBe("true");
  expect(screen.getByAltText("生成结果")).toBeTruthy();
  expect(mocks.generate).not.toHaveBeenCalled();
});


it("switches welcome pathways to their own tools without submitting or losing per-tool drafts", async () => {
  render(React.createElement(EcommerceWorkbench));
  fireEvent.change(screen.getByLabelText("画面要求"), { target: { value: "合成商品画面" } });
  fireEvent.click(screen.getByRole("button", { name: "服饰穿搭 把风格落实到每一张图" }));
  expect(screen.getByLabelText("选择创作任务").textContent).toContain("服装组图");
  fireEvent.click(screen.getByRole("button", { name: "商品套图 主图、场景与细节" }));
  expect(screen.getByLabelText("选择创作任务").textContent).toContain("商品套图");
  expect((screen.getByLabelText("画面要求") as HTMLTextAreaElement).value).toBe("合成商品画面");
  expect(mocks.generate).not.toHaveBeenCalled();
});

it("review B: task result navigation leaves original comparison and opens the requested work", async () => {
  const record = {
    version: 1, id: "review-b-history", createdAt: 1, title: "Synthetic B", tool: "product-set", owner: null,
    modelRef: { modelId: "synthetic-image", profileId: null }, size: "auto",
    references: [new File(["source"], "source.png", { type: "image/png" })], referenceRoles: ["product"],
    items: ["主图", "细节"].map((label, i) => ({ id: `review-b-${i}`, label, prompt: "合成商品", status: "complete", attempts: [], image: new Blob([`image-${i}`], { type: "image/png" }) })),
  };
  mocks.store = new EcommerceJobStore({
    keys: async () => ["batch:review-b-history"],
    getItem: async () => record as any,
    setItem: async (_key, value) => value,
  });
  renderExpandedWorkbench();
  await waitFor(() => expect(mocks.store.getSnapshot().ready).toBe(true));
  fireEvent.change(screen.getByLabelText("生成记录"), { target: { value: "review-b-history" } });
  fireEvent.click(await screen.findByRole("button", { name: "编辑作品：主图" }));
  fireEvent.click(screen.getByRole("button", { name: "对照商品原图" }));
  expect(screen.getByAltText("商品原图预览")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "查看细节" }));
  expect(screen.queryByAltText("商品原图预览")).toBeNull();
  expect(screen.getByRole("button", { name: "放大预览：细节" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "保存当前图片" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "对照商品原图" }));
  fireEvent.click(screen.getByRole("button", { name: "查看细节" }));
  expect(screen.queryByAltText("商品原图预览")).toBeNull();
  expect(screen.getByRole("button", { name: "放大预览：细节" })).toBeTruthy();
  expect(mocks.generate).not.toHaveBeenCalled();
});
