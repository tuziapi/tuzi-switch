import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { beforeEach, describe, it, expect, vi } from "vitest";
const m = vi.hoisted(() => ({
  draft: null as any,
  save: vi.fn(),
  start: vi.fn(),
  snapshot: {
    ready: true,
    batches: [] as any[],
    activeId: "",
    storageError: "",
  },
  models: [
    {
      id: "synthetic-image",
      label: "Synthetic image",
      sourceProfileId: "synthetic-profile",
    },
  ],
}));
vi.mock("../upstream/packages/drawnix/src/hooks/use-runtime-models", () => ({
  useSelectableModels: () => m.models,
}));
vi.mock("../upstream/packages/drawnix/src/utils/settings-manager", () => ({
  getActiveInvocationPreset: () => undefined,
}));
vi.mock("../upstream/packages/drawnix/src/services/provider-routing", () => ({
  resolveInvocationPlanFromRoute: () => ({
    provider: { apiKey: "synthetic-key" },
    binding: { protocol: "synthetic" },
  }),
}));
vi.mock("../src/ecommerce-generation", () => ({
  resolveEcommerceModelRef: (
    modelId: string,
    _preset: any,
    profileId: string,
  ) => ({ modelId, profileId }),
}));
vi.mock("../src/ecommerce-creation-plan", () => ({
  ecommerceImageParameters: () => [],
  resolveEcommerceImageParameters: () => ({ size: "1024x1536" }),
}));
vi.mock("../src/ecommerce-executor", () => ({
  createEcommerceExecutor: () => ({ synthetic: true }),
}));
vi.mock("../src/id-photo/store", () => ({
  idPhotoJobs: {
    releaseHistory: vi.fn(),
    subscribe: () => () => {},
    getSnapshot: () => m.snapshot,
    load: async () => {},
    start: m.start,
    pause: vi.fn(),
  },
  loadPhotoDraft: async () => m.draft,
  savePhotoDraft: m.save,
  loadPhotoEdit: async () => null,
  savePhotoEdit: vi.fn(async () => {}),
  removePhotoHistory: vi.fn(),
}));
vi.mock("../src/id-photo/image", () => ({
  decodePhoto: async () => ({ width: 600, height: 800, close: () => {} }),
  drawPhoto: vi.fn(),
  exportPhoto: vi.fn(),
  importPhoto: async (file: File) => file,
  printPhoto: vi.fn(),
  sheetLayout: () => ({ count: 10 }),
}));
import { DEFAULT_RECIPE } from "../src/id-photo/catalog";
import { IdPhotoWorkbench } from "../src/id-photo/IdPhotoWorkbench";
beforeEach(() => {
  m.save.mockReset().mockResolvedValue(undefined);
  m.start.mockReset().mockResolvedValue("synthetic-batch");
  m.draft = null;
  m.snapshot.batches = [];
  m.snapshot.activeId = "";
  vi.stubGlobal(
    "URL",
    Object.assign(URL, {
      createObjectURL: vi.fn(() => "blob:synthetic"),
      revokeObjectURL: vi.fn(),
    }),
  );
});
describe("ID photo workbench integration", () => {
  it("requires an actual photo and sends chosen clothes, dimensions and count with a frozen recipe", async () => {
    render(React.createElement(IdPhotoWorkbench));
    await waitFor(() => expect(m.save).toHaveBeenCalled());
    fireEvent.click(
      screen.getByRole("button", { name: "单一方案", exact: true }),
    );
    expect(
      (
        screen.getByRole("button", {
          name: "生成 1 张证件照",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    const file = new File(["synthetic"], "synthetic.png", {
      type: "image/png",
    });
    fireEvent.change(screen.getByLabelText("上传人物照片"), {
      target: { files: [file] },
    });
    await waitFor(() =>
      expect(
        (
          screen.getByRole("button", {
            name: "生成 1 张证件照",
          }) as HTMLButtonElement
        ).disabled,
      ).toBe(false),
    );
    fireEvent.change(screen.getByLabelText(/服装样式/), {
      target: { value: "suit-tie" },
    });
    fireEvent.change(screen.getByLabelText("候选张数"), {
      target: { value: "3" },
    });
    fireEvent.click(screen.getByRole("button", { name: "二寸 35 × 49 mm" }));
    const sidebar = screen.getByRole("separator", { name: "调整配置侧栏宽度" });
    fireEvent.keyDown(sidebar, { key: "End" });
    fireEvent.keyDown(sidebar, { key: "Home" });
    expect(sidebar.getAttribute("aria-valuenow")).toBe("64");
    expect(
      screen.queryByRole("button", { name: "生成 3 张证件照" }),
    ).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "展开制作设置" }));
    expect((screen.getByLabelText(/服装样式/) as HTMLSelectElement).value).toBe(
      "suit-tie",
    );
    expect((screen.getByLabelText("候选张数") as HTMLSelectElement).value).toBe(
      "3",
    );
    fireEvent.click(screen.getByRole("button", { name: "生成 3 张证件照" }));
    await waitFor(() => expect(m.start).toHaveBeenCalledTimes(1));
    const input = m.start.mock.calls[0][0];
    expect(input.items).toHaveLength(3);
    expect(input.references).toHaveLength(1);
    expect(input.photoRecipe.width).toBe(35);
    expect(input.items[0].prompt).toContain("领带");
    expect(input.items[0].prompt).toContain("413×579");
    expect(input.size).toBe("1024x1536");
    expect(input.modelRef.profileId).toBe("synthetic-profile");
    expect(input).not.toHaveProperty("apiKey");
  });
  it("restores recipe and original crop, rejects invalid values without overwriting the good draft", async () => {
    m.draft = {
      version: 1,
      recipe: { ...DEFAULT_RECIPE, outfit: "shirt" },
      source: new File(["synthetic"], "photo.png", { type: "image/png" }),
      model: "",
      count: 2,
      crop: { zoom: 1.4, x: 0.3, y: 0.7, rotation: 2 },
    };
    render(React.createElement(IdPhotoWorkbench));
    await waitFor(() =>
      expect(
        (screen.getByLabelText("裁切缩放") as HTMLInputElement).value,
      ).toBe("1.4"),
    );
    expect((screen.getByLabelText(/服装样式/) as HTMLSelectElement).value).toBe(
      "shirt",
    );
    const n = m.save.mock.calls.length;
    fireEvent.change(screen.getByLabelText("照片宽度"), {
      target: { value: "0" },
    });
    await waitFor(() =>
      expect(
        (
          screen.getByRole("button", {
            name: "生成 2 张证件照",
          }) as HTMLButtonElement
        ).disabled,
      ).toBe(true),
    );
    expect(m.save.mock.calls.length).toBe(n);
  });
  it("does not send a paid request when persisting the intent fails", async () => {
    m.draft = {
      version: 1,
      recipe: DEFAULT_RECIPE,
      source: new File(["synthetic"], "photo.png", { type: "image/png" }),
      model: "",
      count: 1,
    };
    render(React.createElement(IdPhotoWorkbench));
    await waitFor(() => expect(m.save).toHaveBeenCalled());
    m.save.mockRejectedValueOnce(new Error("synthetic quota failure"));
    fireEvent.click(screen.getByRole("button", { name: "生成 1 张证件照" }));
    await screen.findByRole("alert");
    expect(m.start).not.toHaveBeenCalled();
  });
});

it("selects multiple plans with individual counts and only updates an edited plan explicitly", async () => {
  m.draft = {
    version: 1,
    recipe: DEFAULT_RECIPE,
    model: "",
    count: 2,
    source: new File(["synthetic"], "photo.png", { type: "image/png" }),
    outputMode: "separate",
    plans: [],
  };
  render(React.createElement(IdPhotoWorkbench));
  await waitFor(() => expect(m.save).toHaveBeenCalled());
  fireEvent.click(screen.getByRole("button", { name: "添加当前设置" }));
  fireEvent.change(screen.getByLabelText(/服装样式/), {
    target: { value: "suit" },
  });
  fireEvent.click(screen.getByRole("button", { name: "蓝色背景" }));
  fireEvent.click(screen.getByRole("button", { name: "二寸 35 × 49 mm" }));
  fireEvent.click(screen.getByRole("button", { name: "新增方案张数增加" }));
  fireEvent.click(screen.getByRole("button", { name: "添加当前设置" }));
  fireEvent.click(screen.getByRole("button", { name: "生成 5 张证件照" }));
  await waitFor(() => expect(m.start).toHaveBeenCalledTimes(1));
  const items = m.start.mock.calls[0][0].items;
  expect(items).toHaveLength(5);
  expect(items[0].photoRecipe.width).toBe(25);
  expect(items[0].photoRecipe.outfit).toBe("original");
  expect(items[2].photoRecipe.width).toBe(35);
  expect(items[2].photoRecipe.outfit).toBe("suit");
  fireEvent.click(
    screen.getByRole("checkbox", { name: "方案 1", exact: true }),
  );
  expect(
    (
      screen.getByRole("button", {
        name: "生成 3 张证件照",
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "编辑方案 2" }));
  fireEvent.change(screen.getByLabelText(/服装样式/), {
    target: { value: "shirt" },
  });
  expect(m.save.mock.calls.at(-1)![0].plans[1].recipe.outfit).toBe("suit");
  fireEvent.click(screen.getByRole("button", { name: "保存到正在编辑的方案" }));
  await waitFor(() =>
    expect(m.save.mock.calls.at(-1)![0].plans[1].recipe.outfit).toBe("shirt"),
  );
  expect(items[2].photoRecipe.outfit).toBe("suit");
});

it("restores each result's own export size, falling back to the batch for old records", async () => {
  const blob = new Blob(["synthetic"], { type: "image/png" });
  m.snapshot.batches = [
    {
      id: "batch",
      modelRef: { modelId: "synthetic", profileId: null },
      title: "合成多方案",
      owner: null,
      createdAt: 1,
      references: [],
      photoRecipe: DEFAULT_RECIPE,
      items: [
        {
          id: "old",
          label: "历史一寸",
          status: "complete",
          image: blob,
          attempts: [],
        },
        {
          id: "new",
          label: "二寸方案",
          status: "complete",
          image: blob,
          attempts: [],
          photoRecipe: { ...DEFAULT_RECIPE, width: 35, height: 49 },
        },
      ],
    },
  ];
  render(React.createElement(IdPhotoWorkbench));
  await waitFor(() => expect(m.save).toHaveBeenCalled());
  fireEvent.click(screen.getByRole("button", { name: /二寸方案/ }));
  await waitFor(() =>
    expect(document.querySelector(".idp-output-spec strong")?.textContent).toBe(
      "413 × 579",
    ),
  );
  fireEvent.click(screen.getByRole("button", { name: /历史一寸/ }));
  await waitFor(() =>
    expect(document.querySelector(".idp-output-spec strong")?.textContent).toBe(
      "295 × 413",
    ),
  );
});

it("switches compact history groups without losing access to older results", async () => {
  m.snapshot.batches = ["recent", "older"].map((id, index) => ({
    id,
    owner: null,
    title: id,
    createdAt: index + 1,
    modelRef: { modelId: "synthetic", profileId: null },
    references: [],
    photoRecipe: DEFAULT_RECIPE,
    items: [
      {
        id: `${id}-photo`,
        label: `${id} photo`,
        status: "complete",
        image: new Blob(["synthetic"], { type: "image/png" }),
        attempts: [],
      },
    ],
  }));
  render(React.createElement(IdPhotoWorkbench));
  await waitFor(() => expect(m.save).toHaveBeenCalled());
  expect(screen.queryByRole("button", { name: /older photo/ })).toBeNull();
  fireEvent.change(screen.getByLabelText("切换制作记录"), {
    target: { value: "older" },
  });
  await waitFor(() =>
    expect(
      screen
        .getByRole("button", { name: /older photo/ })
        .getAttribute("aria-pressed"),
    ).toBe("true"),
  );
  expect(screen.queryByRole("button", { name: /recent photo/ })).toBeNull();
  fireEvent.change(screen.getByLabelText("切换制作记录"), {
    target: { value: "recent" },
  });
  expect(
    screen
      .getByRole("button", { name: /recent photo/ })
      .getAttribute("aria-pressed"),
  ).toBe("true");
});

it("uses bounded per-plan counters and preserves counts when toggling selection", async () => {
  m.draft = {
    version: 1,
    recipe: DEFAULT_RECIPE,
    model: "",
    count: 1,
    outputMode: "separate",
    plans: [
      {
        id: "one",
        name: "方案 1",
        enabled: true,
        count: 1,
        recipe: DEFAULT_RECIPE,
      },
      {
        id: "two",
        name: "方案 2",
        enabled: true,
        count: 2,
        recipe: DEFAULT_RECIPE,
      },
    ],
  };
  render(React.createElement(IdPhotoWorkbench));
  await waitFor(() => expect(m.save).toHaveBeenCalled());
  const minus = screen.getByRole("button", {
    name: "方案 1张数减少",
  }) as HTMLButtonElement;
  const plus = screen.getByRole("button", {
    name: "方案 1张数增加",
  }) as HTMLButtonElement;
  expect(minus.disabled).toBe(true);
  for (let i = 0; i < 3; i++) fireEvent.click(plus);
  expect(plus.disabled).toBe(true);
  expect(screen.getByRole("status", { name: "方案 1张数" }).textContent).toBe(
    "4",
  );
  expect(screen.getByRole("status", { name: "方案 2张数" }).textContent).toBe(
    "2",
  );
  fireEvent.click(
    screen.getByRole("checkbox", { name: "方案 1", exact: true }),
  );
  expect(screen.queryByRole("button", { name: "方案 1张数增加" })).toBeNull();
  expect(screen.getByText("合计 2 张 · 逐张生成并分别计费")).toBeTruthy();
  fireEvent.click(
    screen.getByRole("checkbox", { name: "方案 1", exact: true }),
  );
  expect(screen.getByRole("status", { name: "方案 1张数" }).textContent).toBe(
    "4",
  );
  fireEvent.click(screen.getByRole("button", { name: "方案 1张数减少" }));
  expect(screen.getByText("合计 5 张 · 逐张生成并分别计费")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "移除方案 1" }));
  expect(
    screen.queryByRole("checkbox", { name: "方案 1", exact: true }),
  ).toBeNull();
  expect(screen.getByText("合计 2 张 · 逐张生成并分别计费")).toBeTruthy();
});
