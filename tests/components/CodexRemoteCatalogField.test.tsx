import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { CodexRemoteCatalogField } from "@/components/providers/forms/CodexRemoteCatalogField";
import { buildCodexModelCatalog } from "@/utils/codexModelCatalog";

const probe = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api/model-fetch", () => ({
  probeCodexRemoteModelCatalog: probe,
}));
const config =
  'model_provider="synthetic"\n[model_providers.synthetic]\nbase_url="https://synthetic.invalid/v1"\nenv_key="SYNTHETIC_ENV"\n';
const props = () => ({
  baseUrl: "https://synthetic.invalid/v1",
  apiKey: "SYNTHETIC_KEY",
  config,
  identity: "synthetic",
  ready: true,
  enabled: false,
  onChange: vi.fn(),
});
beforeEach(() => {
  probe.mockReset();
});

it("only probes on explicit enable and enables only a compatible catalog", async () => {
  const p = props();
  probe.mockResolvedValue("supported");
  render(<CodexRemoteCatalogField {...p} />);
  expect(probe).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("switch"));
  await waitFor(() => expect(p.onChange).toHaveBeenCalledWith(true));
  expect(probe).toHaveBeenCalledWith(p.baseUrl, p.apiKey);
});

it.each(["unsupported", "authFailed", "unreachable"])(
  "leaves disabled after %s and allows retry",
  async (status) => {
    const p = props();
    probe.mockResolvedValueOnce(status).mockResolvedValueOnce("supported");
    render(<CodexRemoteCatalogField {...p} />);
    fireEvent.click(screen.getByRole("switch"));
    await waitFor(() => expect(screen.getByRole("switch")).toBeEnabled());
    expect(p.onChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("switch"));
    await waitFor(() => expect(p.onChange).toHaveBeenCalledWith(true));
  },
);

it.each(["baseUrl", "apiKey", "config", "identity"] as const)(
  "ignores a late result after %s changes",
  async (field) => {
    let resolve!: (value: string) => void;
    probe.mockReturnValue(
      new Promise((r) => {
        resolve = r;
      }),
    );
    const p = props();
    const view = render(<CodexRemoteCatalogField {...p} />);
    fireEvent.click(screen.getByRole("switch"));
    view.rerender(
      <CodexRemoteCatalogField
        {...p}
        {...{ [field]: `${p[field]}-changed` }}
      />,
    );
    await act(async () => resolve("supported"));
    expect(p.onChange).not.toHaveBeenCalled();
  },
);

it("ignores a pending result after unmount and never reports an upstream error body", async () => {
  let reject!: (value: Error) => void;
  probe.mockReturnValue(
    new Promise((_, r) => {
      reject = r;
    }),
  );
  const p = props();
  const view = render(<CodexRemoteCatalogField {...p} />);
  fireEvent.click(screen.getByRole("switch"));
  view.unmount();
  await act(async () => reject(new Error("SYNTHETIC_KEY")));
  expect(p.onChange).not.toHaveBeenCalled();
});

it("preserves custom catalogs and always permits disabling an existing flag", () => {
  const p = props();
  const manual = `${config}model_catalog_url="https://manual.invalid/models"\n`;
  const view = render(<CodexRemoteCatalogField {...p} config={manual} />);
  expect(screen.getByRole("switch")).toBeDisabled();
  expect(probe).not.toHaveBeenCalled();
  view.rerender(
    <CodexRemoteCatalogField {...p} config={manual} enabled ready={false} />,
  );
  fireEvent.click(screen.getByRole("switch"));
  expect(p.onChange).toHaveBeenCalledWith(false);
  expect(probe).not.toHaveBeenCalled();
});

it("keeps additive metadata through save/export and removes disabled flags", () => {
  const models = [{ model: "synthetic-model", contextWindow: 128000 }];
  const previous = {
    models,
    futureField: { keep: true },
    useRemoteCatalogUrl: true,
  };
  const saved = buildCodexModelCatalog(previous, models, true);
  expect(JSON.parse(JSON.stringify(saved))).toEqual(previous);
  expect(buildCodexModelCatalog(saved, models, false)).toEqual({
    models,
    futureField: { keep: true },
  });
  expect(buildCodexModelCatalog(undefined, [], false)).toBeUndefined();
});
