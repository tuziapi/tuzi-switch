import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
} from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  modelCompatibility,
  recommendedModel,
  sortModels,
} from "@/lib/modelCatalog";
import { ModelInputWithFetch } from "@/components/providers/forms/shared/ModelInputWithFetch";
import { useFetchedModels } from "@/components/providers/forms/hooks/useFetchedModels";
import { fetchModelsForConfig } from "@/lib/api/model-fetch";
import type { FetchedModel } from "@/lib/api/model-fetch";

vi.mock("@/lib/api/model-fetch", () => ({
  fetchModelsForConfig: vi.fn(),
  showFetchModelsError: vi.fn(),
}));
const model = (
  id: string,
  extra: Partial<FetchedModel> = {},
): FetchedModel => ({ id, ownedBy: "synthetic", ...extra });
const ids = (models: FetchedModel[]) => models.map((m) => m.id);

describe("provider model catalog (synthetic IDs only)", () => {
  it("compares integer versions, not decimal or lexical order", () => {
    expect(
      ids(
        sortModels([
          model("gpt-6.9"),
          model("gpt-6.10"),
          model("gpt-6.2"),
          model("gpt-6.3"),
        ]),
      ),
    ).toEqual(["gpt-6.10", "gpt-6.9", "gpt-6.3", "gpt-6.2"]);
  });
  it("prioritizes the selected family while keeping its newest version first", () => {
    expect(
      ids(
        sortModels(
          [model("claude-sonnet-4-6"), model("gpt-6.2"), model("gpt-6.3")],
          "gpt-6.2",
        ),
      ),
    ).toEqual(["gpt-6.3", "gpt-6.2", "claude-sonnet-4-6"]);
  });
  it("recommends the newest same-family model regardless of owner labels", () => {
    expect(
      recommendedModel(
        [
          model("gpt-6.2", { ownedBy: "a" }),
          model("gpt-6.3", { ownedBy: "z" }),
        ],
        "gpt-6.1",
      )?.id,
    ).toBe("gpt-6.3");
  });
  it("recognizes legacy Claude names without comparing different families", () => {
    expect(
      ids(
        sortModels([
          model("claude-3-5-sonnet"),
          model("claude-sonnet-4-6"),
          model("claude-opus-4-5"),
        ]),
      ),
    ).toEqual(["claude-opus-4-5", "claude-sonnet-4-6", "claude-3-5-sonnet"]);
  });
  it("keeps stable releases ahead of previews of the same version and never recommends a preview", () => {
    const models = [
      model("gpt-6.3-preview"),
      model("gpt-6.3"),
      model("gpt-7-preview"),
    ];
    expect(ids(sortModels(models))).toEqual([
      "gpt-7-preview",
      "gpt-6.3",
      "gpt-6.3-preview",
    ]);
    expect(recommendedModel(models, "gpt-6.2")?.id).toBe("gpt-6.3");
  });
  it("deduplicates IDs and does not choose an arbitrary family for an empty selection", () => {
    expect(sortModels([model(" gpt-6.3 "), model("gpt-6.3")])).toHaveLength(1);
    expect(
      recommendedModel([model("gpt-6.3"), model("gemini-3-pro")], ""),
    ).toBeUndefined();
  });
  it.each([
    ["gemini-2.5-flash-lite", "gemini-3-flash", "gemini-3-flash-lite"],
    ["gpt-6-codex-mini", "gpt-7-codex", "gpt-7-codex-mini"],
    ["gpt-6-mini", "gpt-7", "gpt-7-mini"],
    ["gpt-6-custom", "gpt-7", "gpt-7-custom"],
  ])(
    "keeps the full specification of %s when recommending",
    (current, other, upgrade) => {
      expect(
        recommendedModel([model(other), model(current)], current)?.id,
      ).toBe(current);
      expect(recommendedModel([model(other)], current)).toBeUndefined();
      expect(
        recommendedModel(
          [model(other), model(upgrade), model(current)],
          current,
        )?.id,
      ).toBe(upgrade);
    },
  );
  it("recognizes dated same-spec releases and excludes their previews", () => {
    const models = [
      model("gemini-4-flash-lite-preview-01-02"),
      model("gemini-3-flash-lite-2027-01-01"),
      model("gemini-3-flash-lite-2026-12-01"),
      model("gemini-5-flash"),
    ];
    expect(recommendedModel(models, "gemini-2.5-flash-lite")?.id).toBe(
      "gemini-3-flash-lite-2027-01-01",
    );
    expect(
      recommendedModel([model("gpt-7-codex-mini-20270101")], "gpt-6-codex-mini")
        ?.id,
    ).toBe("gpt-7-codex-mini-20270101");
  });
  it("does not auto-select a different spec in a new untouched form", () => {
    const change = vi.fn();
    const props = {
      id: "new-lite",
      value: "gemini-2.5-flash-lite",
      onChange: change,
      isLoading: false,
      autoSelectLatest: true,
    };
    const view = render(<ModelInputWithFetch {...props} fetchedModels={[]} />);
    view.rerender(
      <ModelInputWithFetch
        {...props}
        fetchedModels={[model("gemini-3-flash")]}
      />,
    );
    expect(change).not.toHaveBeenCalled();
    view.rerender(
      <ModelInputWithFetch
        {...props}
        fetchedModels={[model("gemini-3-flash"), model("gemini-3-flash-lite")]}
      />,
    );
    expect(change).toHaveBeenCalledTimes(1);
    expect(change).toHaveBeenCalledWith("gemini-3-flash-lite");
  });
  it("uses timestamps as tie breakers; unknown names remain searchable", () => {
    expect(
      ids(
        sortModels([model("vendor-b"), model("vendor-a", { createdAt: 100 })]),
      ),
    ).toEqual(["vendor-a", "vendor-b"]);
    expect(modelCompatibility(model("vendor-unknown"), "responses")).toBe(
      "unknown",
    );
  });
  it("excludes known media and explicitly incompatible protocols from recommendations", () => {
    const chatOnly = model("gpt-6.4", { supportedEndpointTypes: ["chat"] });
    const responses = model("gpt-6.3", {
      supportedEndpointTypes: ["responses"],
    });
    expect(modelCompatibility(chatOnly, "responses")).toBe("unsupported");
    expect(modelCompatibility(model("gpt-image-2"))).toBe("unsupported");
    expect(
      recommendedModel([chatOnly, responses], "gpt-6.2", "responses")?.id,
    ).toBe("gpt-6.3");
  });
  it("does not replace a saved selection on refresh", () => {
    const change = vi.fn();
    render(
      <ModelInputWithFetch
        id="saved"
        value="gpt-6.2"
        onChange={change}
        fetchedModels={[model("gpt-6.3")]}
        isLoading={false}
      />,
    );
    expect(change).not.toHaveBeenCalled();
    expect(screen.getByDisplayValue("gpt-6.2")).toBeVisible();
  });
  it("selects a recommendation once for a new untouched form", () => {
    const change = vi.fn();
    const props = {
      id: "new",
      value: "gpt-6.2",
      onChange: change,
      isLoading: false,
      autoSelectLatest: true,
    };
    const view = render(<ModelInputWithFetch {...props} fetchedModels={[]} />);
    view.rerender(
      <ModelInputWithFetch {...props} fetchedModels={[model("gpt-6.3")]} />,
    );
    expect(change).toHaveBeenCalledWith("gpt-6.3");
  });
  it("does not replace input typed while a request is in flight", () => {
    const change = vi.fn();
    const props = {
      id: "manual",
      value: "gpt-6.2",
      onChange: change,
      autoSelectLatest: true,
    };
    const view = render(
      <ModelInputWithFetch {...props} fetchedModels={[]} isLoading />,
    );
    fireEvent.change(screen.getByDisplayValue("gpt-6.2"), {
      target: { value: "gpt-6.1" },
    });
    change.mockClear();
    view.rerender(
      <ModelInputWithFetch
        {...props}
        value="gpt-6.1"
        fetchedModels={[model("gpt-6.3")]}
        isLoading={false}
      />,
    );
    expect(change).not.toHaveBeenCalled();
  });
});

describe("model fetch source isolation", () => {
  it("discards late responses after credentials change", async () => {
    let finish!: (models: FetchedModel[]) => void;
    vi.mocked(fetchModelsForConfig).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const { result, rerender, unmount } = renderHook(
      ({ key }) => useFetchedModels("https://synthetic.example", key),
      { initialProps: { key: "synthetic-a" } },
    );
    let request!: Promise<void>;
    act(() => {
      request = result.current.handleFetchModels();
    });
    rerender({ key: "synthetic-b" });
    expect(result.current.fetchedModels).toEqual([]);
    expect(result.current.isFetchingModels).toBe(false);
    await act(async () => {
      finish([model("stale")]);
      await request;
    });
    expect(result.current.fetchedModels).toEqual([]);
    unmount();
  });
  it("allows only the latest explicit refresh to populate the list", async () => {
    const pending: Array<(models: FetchedModel[]) => void> = [];
    vi.mocked(fetchModelsForConfig).mockImplementation(
      () => new Promise((resolve) => pending.push(resolve)),
    );
    const { result } = renderHook(() =>
      useFetchedModels("https://synthetic.example", "synthetic-key"),
    );
    let first!: Promise<void>, second!: Promise<void>;
    act(() => {
      first = result.current.handleFetchModels();
      second = result.current.handleFetchModels();
    });
    await act(async () => {
      pending[1]([model("new")]);
      await second;
      pending[0]([model("old")]);
      await first;
    });
    expect(ids(result.current.fetchedModels)).toEqual(["new"]);
  });
});
