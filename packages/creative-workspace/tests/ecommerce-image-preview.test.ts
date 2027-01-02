import React, { useState } from "react";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  EcommerceImagePreview,
  type PreviewImage,
} from "../src/EcommerceImagePreview";

const viewerProps = vi.hoisted(() => ({ current: null as any, fail: false }));
vi.mock(
  "../upstream/packages/drawnix/src/components/shared/media-preview/UnifiedMediaViewer",
  () => ({
    UnifiedMediaViewer: (props: any) => {
      if (viewerProps.fail) throw new Error("synthetic viewer failure");
      viewerProps.current = props;
      return React.createElement(
        "div",
        { role: "dialog", "aria-label": "大图查看器" },
        React.createElement("button", { onClick: props.onClose }, "关闭预览"),
        React.createElement(
          "button",
          {
            onClick: () =>
              props.onInsertToCanvas(props.items[props.initialIndex]),
          },
          "插入查看中的图片",
        ),
      );
    },
  }),
);
const image = (id: string, label: string): PreviewImage => ({
  id,
  label,
  url: `blob:inline-${id}`,
  blob: new Blob([id], { type: "image/png" }),
});
const images = [
  image("hero1", "首图主视觉 · 方案 1"),
  image("hero2", "首图主视觉 · 方案 2"),
  image("detail", "细节特写图"),
];
const originals = [
  new File(["original"], "original.png", { type: "image/png" }),
];
let insert: ReturnType<typeof vi.fn>,
  save: ReturnType<typeof vi.fn>,
  upload: ReturnType<typeof vi.fn>;
beforeEach(() => {
  let count = 0;
  vi.stubGlobal(
    "URL",
    class extends URL {
      static createObjectURL = vi.fn(() => `blob:viewer-${++count}`);
      static revokeObjectURL = vi.fn();
    },
  );
  insert = vi.fn();
  save = vi.fn();
  upload = vi.fn();
  viewerProps.current = null;
  viewerProps.fail = false;
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
function Preview({
  items = images,
  sources = originals,
  initialView = "single",
  plan,
}: {
  items?: PreviewImage[];
  sources?: File[];
  initialView?: "series" | "single";
  plan?: Array<{ label: string; status?: "complete" | "pending" | "failed" }>;
}) {
  const [group, setGroup] = useState("all");
  const [viewMode, onViewModeChange] = useState(initialView);
  const [active, setActive] = useState(0);
  return React.createElement(EcommerceImagePreview, {
    viewMode,
    onViewModeChange,
    images: items,
    originals: sources,
    originalUrls: sources.map((_, i) => `blob:source-${i}`),
    planned: plan ?? [
      ...images.map((image) => ({
        label: image.label,
        status: "complete" as const,
      })),
      { label: "尺寸规格图", status: "failed" as const },
    ],
    group,
    onGroupChange: setGroup,
    activeIndex: active,
    onSelect: setActive,
    maxOriginals: 3,
    onUpload: upload,
    onRemove: vi.fn(),
    onInsert: insert,
    onSave: save,
    busy: false,
    status: "",
  });
}
const category = (label: string) =>
  within(screen.getByLabelText("图片分类")).getByRole("button", {
    name: new RegExp(label),
  });

describe("ecommerce image categories and full-size preview", () => {
  it("keeps the workbench usable if the viewer fails to load or render", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    viewerProps.fail = true;
    render(React.createElement(Preview));
    fireEvent.click(screen.getByRole("button", { name: "放大查看" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "返回作品" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByAltText("生成结果")).toBeTruthy();
    fireEvent.click(category("细节特写图"));
    expect(screen.getByAltText("生成结果").getAttribute("src")).toBe(
      images[2].url,
    );
  });
  it("filters actual results, groups variants and navigates only within the selected direction", () => {
    render(React.createElement(Preview));
    fireEvent.click(category("首图主视觉"));
    expect(screen.getByAltText("生成结果").getAttribute("src")).toBe(
      images[0].url,
    );
    fireEvent.click(screen.getByRole("button", { name: "下一张" }));
    expect(screen.getByAltText("生成结果").getAttribute("src")).toBe(
      images[1].url,
    );
    expect(
      (screen.getByRole("button", { name: "下一张" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    fireEvent.click(category("细节特写图"));
    expect(screen.getByAltText("生成结果").getAttribute("src")).toBe(
      images[2].url,
    );
    fireEvent.click(screen.getByRole("button", { name: "插入画布" }));
    fireEvent.click(screen.getByRole("button", { name: "保存当前图片" }));
    expect(insert).toHaveBeenCalledWith(images[2].blob);
    expect(save).toHaveBeenCalledWith(images[2]);
  });
  it("shows an honest empty state for a missing direction instead of another result", () => {
    render(React.createElement(Preview));
    fireEvent.click(category("尺寸规格图"));
    expect(screen.queryByAltText("生成结果")).toBeNull();
    expect(screen.getByText("「尺寸规格图」暂无成图")).toBeTruthy();
    expect(screen.getByText(/未完成任务/)).toBeTruthy();
    expect(insert).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });
  it("switches to uploaded originals independently from generated results", () => {
    render(React.createElement(Preview));
    fireEvent.click(category("商品原图"));
    expect(screen.getByAltText("商品原图预览").getAttribute("src")).toBe(
      "blob:source-0",
    );
    expect(screen.queryByAltText("生成结果")).toBeNull();
    fireEvent.click(category("全部成果"));
    expect(screen.getByAltText("生成结果")).toBeTruthy();
  });
  it("offers a working upload action when there are no originals", () => {
    render(React.createElement(Preview, { sources: [] }));
    fireEvent.click(category("商品原图"));
    fireEvent.click(
      screen.getByRole("button", { name: "从预览区上传商品原图" }),
    );
    expect(upload).toHaveBeenCalledTimes(1);
  });
  it("opens the selected filtered image, preserves snapshot URLs while background results change, and cleans up on close", async () => {
    const ui = render(React.createElement(Preview));
    fireEvent.click(category("首图主视觉"));
    fireEvent.click(screen.getByRole("button", { name: "下一张" }));
    const trigger = screen.getByRole("button", { name: "放大查看" });
    trigger.focus();
    fireEvent.click(trigger);
    await screen.findByRole("dialog");
    expect(viewerProps.current.initialIndex).toBe(1);
    expect(viewerProps.current.items.map((item: any) => item.id)).toEqual([
      "hero1",
      "hero2",
    ]);
    const urls = viewerProps.current.items.map((item: any) => item.url);
    ui.rerender(
      React.createElement(Preview, {
        items: [...images, image("new", "使用场景图")],
      }),
    );
    expect(viewerProps.current.items.map((item: any) => item.url)).toEqual(
      urls,
    );
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "插入查看中的图片" }));
    expect(insert).toHaveBeenCalledWith(images[1].blob);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    for (const url of urls)
      expect(URL.revokeObjectURL).toHaveBeenCalledWith(url);
    expect(document.activeElement).toBe(trigger);
  });
  it("selects result thumbnails without allocating new image URLs", () => {
    render(React.createElement(Preview));
    fireEvent.click(
      screen.getByRole("button", { name: "选择预览：细节特写图" }),
    );
    expect(screen.getByAltText("生成结果").getAttribute("src")).toBe(
      images[2].url,
    );
    fireEvent.click(screen.getByRole("button", { name: "保存当前图片" }));
    expect(save).toHaveBeenCalledWith(images[2]);
    expect(URL.createObjectURL).not.toHaveBeenCalled();
  });
  it("previews uploaded originals until the first real result arrives", () => {
    const ui = render(React.createElement(Preview, { items: [] }));
    expect(screen.getByAltText("商品原图预览").getAttribute("src")).toBe(
      "blob:source-0",
    );
    expect(screen.queryByRole("button", { name: "保存当前图片" })).toBeNull();
    ui.rerender(React.createElement(Preview, { items: images }));
    expect(screen.queryByAltText("商品原图预览")).toBeNull();
    expect(screen.getByAltText("生成结果").getAttribute("src")).toBe(
      images[0].url,
    );
  });
  it("opens original thumbnails and releases viewer URLs on unmount", async () => {
    const ui = render(React.createElement(Preview));
    fireEvent.click(screen.getByRole("button", { name: "放大商品原图 1" }));
    await screen.findByRole("dialog");
    expect(viewerProps.current.items[0].title).toBe("商品原图 1");
    const url = viewerProps.current.items[0].url;
    ui.unmount();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith(url);
  });
});

describe("studio series views", () => {
  it("opens a real series image for editing and keeps its identity across original comparison", () => {
    render(React.createElement(Preview, { initialView: "series" }));
    expect(
      within(screen.getByRole("region", { name: "系列作品" })).getAllByRole(
        "img",
      ),
    ).toHaveLength(3);
    expect(screen.queryByAltText("生成结果")).toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: "编辑作品：细节特写图" }),
    );
    expect(screen.getByAltText("生成结果").getAttribute("src")).toBe(
      images[2].url,
    );
    fireEvent.click(screen.getByRole("button", { name: "对照商品原图" }));
    expect(screen.getByAltText("商品原图预览").getAttribute("src")).toBe(
      "blob:source-0",
    );
    expect(screen.queryByRole("button", { name: "保存当前图片" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "返回作品" }));
    fireEvent.click(screen.getByRole("button", { name: "保存当前图片" }));
    expect(save).toHaveBeenCalledWith(images[2]);
    fireEvent.click(screen.getByRole("button", { name: "系列概览" }));
    expect(screen.getByRole("region", { name: "系列作品" })).toBeTruthy();
    expect(URL.createObjectURL).not.toHaveBeenCalled();
  });
  it("bounds initial series image mounts and preserves navigation beyond the thumbnail window", () => {
    const many = Array.from({ length: 37 }, (_, i) =>
      image(`item-${i}`, `作品 ${i}`),
    );
    render(
      React.createElement(Preview, { items: many, initialView: "series" }),
    );
    const region = screen.getByRole("region", { name: "系列作品" });
    expect(within(region).getAllByRole("img")).toHaveLength(12);
    fireEvent.click(screen.getByRole("button", { name: "显示更多作品（25）" }));
    expect(within(region).getAllByRole("img")).toHaveLength(24);
    fireEvent.click(screen.getByRole("button", { name: "编辑作品：作品 23" }));
    expect(
      within(screen.getByLabelText("作品缩略图")).getAllByRole("button"),
    ).toHaveLength(12);
    fireEvent.click(screen.getByRole("button", { name: "下一张" }));
    expect(screen.getByAltText("生成结果").getAttribute("src")).toBe(
      many[24].url,
    );
    expect(
      screen
        .getByRole("button", { name: "选择预览：作品 24" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    expect(URL.createObjectURL).not.toHaveBeenCalled();
  });
  it("shows partial results honestly and updates the series when later images arrive", () => {
    const ui = render(
      React.createElement(Preview, {
        items: images.slice(0, 1),
        initialView: "series",
        plan: [{ label: "细节特写图", status: "pending" }],
      }),
    );
    expect(screen.getByText(/其余作品正在准备/)).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "编辑作品：细节特写图" }),
    ).toBeNull();
    ui.rerender(
      React.createElement(Preview, { items: images, initialView: "series" }),
    );
    expect(
      screen.getByRole("button", { name: "编辑作品：细节特写图" }),
    ).toBeTruthy();
    expect(screen.getByText(/部分作品尚未完成/)).toBeTruthy();
  });
  it("uses a working, offline start screen without manufacturing sample results", () => {
    render(
      React.createElement(Preview, {
        items: [],
        sources: [],
        plan: [],
        initialView: "series",
      }),
    );
    expect(screen.getByRole("region", { name: "开始创作" })).toBeTruthy();
    expect(screen.queryAllByRole("img")).toHaveLength(0);
    fireEvent.click(
      screen.getByRole("button", { name: "从预览区上传商品原图" }),
    );
    expect(upload).toHaveBeenCalledOnce();
    expect(save).not.toHaveBeenCalled();
  });
  it("returns safely to the chosen result if the compared original is removed", () => {
    const ui = render(React.createElement(Preview));
    fireEvent.click(
      screen.getByRole("button", { name: "选择预览：细节特写图" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "对照商品原图" }));
    ui.rerender(React.createElement(Preview, { sources: [] }));
    expect(screen.queryByAltText("商品原图预览")).toBeNull();
    expect(screen.getByAltText("生成结果").getAttribute("src")).toBe(
      images[2].url,
    );
  });
});
