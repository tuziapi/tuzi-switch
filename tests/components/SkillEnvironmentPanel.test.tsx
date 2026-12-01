import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { beforeEach, describe, it, expect, vi } from "vitest";
import { SkillEnvironmentPanel } from "@/components/marketplace/SkillEnvironmentPanel";
import { marketplaceCatalog } from "@/config/marketplace";
import {
  skillEnvironment,
  skillEnvironmentInstructions,
} from "@/config/marketplace/skillEnvironments";
import { marketplaceRuntimeApi } from "@/lib/api/marketplaceRuntime";
vi.mock("@/lib/api/marketplaceRuntime", () => ({
  marketplaceRuntimeApi: {
    status: vi.fn(),
    install: vi.fn(),
    checkSkill: vi.fn(),
  },
}));
const entry = (id: string) => marketplaceCatalog.find((e) => e.id === id)!;
const missing = {
  ready: false,
  supported: true,
  version: "v24.22.3",
  command: null,
  argsPrefix: [],
  envPath: null,
};
const copy = vi.fn();
beforeEach(() => {
  vi.mocked(marketplaceRuntimeApi.status).mockResolvedValue(missing);
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: copy.mockReset().mockResolvedValue(undefined) },
  });
});
describe("Skills environment preparation", () => {
  it("requires Python 3.11 for provider images and copies its detected interpreter", async () => {
    vi.mocked(marketplaceRuntimeApi.checkSkill).mockResolvedValue([
      {
        id: "python311",
        available: true,
        path: "/test/python3.12",
        detail: "synthetic 3.12 ready",
      },
    ]);
    render(
      <SkillEnvironmentPanel
        entry={entry("skill-codex-provider-image")}
        installed={true}
        disabled={false}
        onBusyChange={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "检查运行环境" }));
    await screen.findByText("synthetic 3.12 ready");
    expect(marketplaceRuntimeApi.checkSkill).toHaveBeenCalledWith([
      "python311",
    ]);
    fireEvent.click(screen.getByRole("button", { name: "复制环境准备指令" }));
    await waitFor(() =>
      expect(copy).toHaveBeenCalledWith(
        expect.stringContaining('python 路径："/test/python3.12"'),
      ),
    );
  });
  it("offers managed Node for all three video skills without claiming full readiness", async () => {
    for (const name of ["sketch-story", "paper-cutout", "talking-head"]) {
      const view = render(
        <SkillEnvironmentPanel
          entry={entry(`skill-liangdabiao-${name}-remotion`)}
          installed={true}
          disabled={false}
          onBusyChange={vi.fn()}
        />,
      );
      expect(
        await screen.findByRole("button", { name: "一键安装运行环境" }),
      ).toBeInTheDocument();
      expect(
        screen.getByText(/项目依赖与实际执行：待验证/),
      ).toBeInTheDocument();
      expect(marketplaceRuntimeApi.install).not.toHaveBeenCalled();
      view.unmount();
    }
  });
  it("detects individual dependencies only on request and preserves missing states", async () => {
    vi.mocked(marketplaceRuntimeApi.checkSkill).mockResolvedValue([
      {
        id: "python",
        available: true,
        path: "/test/python3",
        detail: "synthetic ready",
      },
      {
        id: "pillow",
        available: false,
        path: null,
        detail: "synthetic missing",
      },
      {
        id: "numpy",
        available: false,
        path: null,
        detail: "synthetic missing",
      },
      {
        id: "ffmpeg",
        available: false,
        path: null,
        detail: "synthetic missing",
      },
    ]);
    render(
      <SkillEnvironmentPanel
        entry={entry("skill-liangdabiao-paper-cutout-remotion")}
        installed={false}
        disabled={false}
        onBusyChange={vi.fn()}
      />,
    );
    expect(marketplaceRuntimeApi.checkSkill).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "检查运行环境" }));
    await screen.findByText("synthetic ready");
    expect(marketplaceRuntimeApi.checkSkill).toHaveBeenCalledWith([
      "python",
      "pillow",
      "numpy",
      "ffmpeg",
    ]);
    expect(screen.getAllByText("synthetic missing")).toHaveLength(3);
    expect(screen.getByText(/项目准备 · 待验证/)).toBeInTheDocument();
  });
  it("lets failed inspection retry without marking dependencies ready", async () => {
    vi.mocked(marketplaceRuntimeApi.checkSkill)
      .mockRejectedValueOnce(new Error("synthetic failure"))
      .mockResolvedValueOnce([]);
    render(
      <SkillEnvironmentPanel
        entry={entry("skill-liangdabiao-talking-head-remotion")}
        installed={false}
        disabled={false}
        onBusyChange={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "检查运行环境" }));
    await screen.findByText(/检查未完成/);
    fireEvent.click(screen.getByRole("button", { name: "检查运行环境" }));
    await waitFor(() =>
      expect(marketplaceRuntimeApi.checkSkill).toHaveBeenCalledTimes(2),
    );
  });
  it("copies explicit managed paths and project checks for the target Agent", async () => {
    vi.mocked(marketplaceRuntimeApi.status).mockResolvedValue({
      ...missing,
      ready: true,
      command: "/user data/node",
      argsPrefix: ["/user data/npx-cli.js"],
      envPath: "/user data",
    });
    render(
      <SkillEnvironmentPanel
        entry={entry("skill-liangdabiao-sketch-story-remotion")}
        installed={true}
        disabled={false}
        onBusyChange={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "复制环境准备指令" }));
    await waitFor(() => expect(copy).toHaveBeenCalledOnce());
    expect(copy.mock.calls[0][0]).toContain('node 路径："/user data/node"');
    expect(copy.mock.calls[0][0]).toContain("实际导出短样片");
    expect(copy.mock.calls[0][0]).toContain(
      "没有成功执行就不要声称环境全部就绪",
    );
  });
  it("does not offer Node installation for writing-only skills", () => {
    const e = entry("skill-fal-ai-community-fal-script-writer");
    expect(skillEnvironment(e)).toBeNull();
    render(
      <SkillEnvironmentPanel
        entry={e}
        installed={false}
        disabled={false}
        onBusyChange={vi.fn()}
      />,
    );
    expect(
      screen.queryByRole("button", { name: "一键安装运行环境" }),
    ).not.toBeInTheDocument();
    expect(skillEnvironmentInstructions(e, {})).toContain("不直接调用视频模型");
  });
  it("never fabricates executable command strings from paths", () => {
    const text = skillEnvironmentInstructions(
      entry("skill-liangdabiao-paper-cutout-remotion"),
      { node: "/tmp/a $(echo nope)/node" },
    );
    expect(text).toContain('node 路径："/tmp/a $(echo nope)/node"');
    expect(text).toContain("不是 Shell 命令");
  });
});
