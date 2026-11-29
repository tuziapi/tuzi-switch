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
    subscribe: () => () => {},
    getSnapshot: () => m.snapshot,
    load: async () => {},
    start: m.start,
    pause: vi.fn(),
  },
  loadPhotoDraft: async () => m.draft,
  savePhotoDraft: m.save,
  loadPhotoEdit: async () => null,
  savePhotoEdit: vi.fn(),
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
