import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { RuntimeInstaller } from "@/components/marketplace/RuntimeInstaller";
import { marketplaceRuntimeApi } from "@/lib/api/marketplaceRuntime";
vi.mock("@/lib/api/marketplaceRuntime", () => ({
  marketplaceRuntimeApi: { status: vi.fn(), install: vi.fn() },
}));
const missing = {
  ready: false,
  supported: true,
  version: "v24.22.3",
  command: null,
  argsPrefix: [],
  envPath: null,
};
beforeEach(() => {
  vi.mocked(marketplaceRuntimeApi.status).mockResolvedValue(missing);
});
describe("managed marketplace runtime", () => {
  it("requires explicit click and reports readiness only after native verification", async () => {
    let complete: ((value: typeof missing) => void) | undefined;
    vi.mocked(marketplaceRuntimeApi.install).mockImplementation((progress) => {
      progress({ phase: "downloading", downloaded: 50, total: 100 });
      return new Promise((resolve) => {
        complete = resolve;
      });
    });
    const busy = vi.fn(),
      ready = vi.fn();
    render(
      <RuntimeInstaller disabled={false} onBusyChange={busy} onReady={ready} />,
    );
    const button = await screen.findByRole("button", {
      name: "一键安装运行环境",
    });
    await waitFor(() => expect(button).toBeEnabled());
    expect(marketplaceRuntimeApi.install).not.toHaveBeenCalled();
    fireEvent.click(button);
    expect(await screen.findByText("正在下载运行环境 50%")).toBeInTheDocument();
    expect(ready).not.toHaveBeenCalled();
    complete!({ ...missing, ready: true });
    await waitFor(() => expect(ready).toHaveBeenCalledOnce());
    expect(screen.getByRole("status")).toHaveTextContent("环境已就绪");
    expect(busy.mock.calls).toEqual([[true], [false]]);
  });
  it("keeps a retry action after download failure", async () => {
    vi.mocked(marketplaceRuntimeApi.install)
      .mockRejectedValueOnce(new Error("synthetic network error"))
      .mockResolvedValueOnce({ ...missing, ready: true });
    const ready = vi.fn();
    render(
      <RuntimeInstaller
        disabled={false}
        onBusyChange={vi.fn()}
        onReady={ready}
      />,
    );
    const button = await screen.findByRole("button", {
      name: "一键安装运行环境",
    });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    const retry = await screen.findByRole("button", {
      name: "重试安装运行环境",
    });
    expect(ready).not.toHaveBeenCalled();
    fireEvent.click(retry);
    await waitFor(() => expect(ready).toHaveBeenCalledOnce());
  });
  it("does not offer installation on unsupported systems", async () => {
    vi.mocked(marketplaceRuntimeApi.status).mockResolvedValue({
      ...missing,
      supported: false,
    });
    render(
      <RuntimeInstaller
        disabled={false}
        onBusyChange={vi.fn()}
        onReady={vi.fn()}
      />,
    );
    await screen.findByText("当前系统或芯片暂不支持一键安装。");
    expect(screen.getByRole("button")).toBeDisabled();
  });
});
