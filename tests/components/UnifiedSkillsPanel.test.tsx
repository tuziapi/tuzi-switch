import { createRef } from "react";
import {
  render,
  screen,
  waitFor,
  act,
  fireEvent,
} from "@testing-library/react";
import { describe, expect, it, vi, beforeEach } from "vitest";

import UnifiedSkillsPanel, {
  type UnifiedSkillsPanelHandle,
} from "@/components/skills/UnifiedSkillsPanel";

const fixtures = vi.hoisted(() => ({ skills: [] as any[] }));
vi.mock("@/components/marketplace/Marketplace", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("@/components/marketplace/Marketplace")
  >()),
  Marketplace: () => <div data-testid="marketplace">独立目录</div>,
}));
const scanUnmanagedMock = vi.fn();
const toggleSkillAppMock = vi.fn();
const uninstallSkillMock = vi.fn();
const importSkillsMock = vi.fn();
const installFromZipMock = vi.fn();
const deleteSkillBackupMock = vi.fn();
const restoreSkillBackupMock = vi.fn();

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  },
}));

vi.mock("@/hooks/useSkills", () => ({
  useInstalledSkills: () => ({
    data: fixtures.skills,
    isLoading: false,
  }),
  useSkillBackups: () => ({
    data: [],
    refetch: vi.fn(),
    isFetching: false,
  }),
  useDeleteSkillBackup: () => ({
    mutateAsync: deleteSkillBackupMock,
    isPending: false,
  }),
  useToggleSkillApp: () => ({
    mutateAsync: toggleSkillAppMock,
  }),
  useRestoreSkillBackup: () => ({
    mutateAsync: restoreSkillBackupMock,
    isPending: false,
  }),
  useUninstallSkill: () => ({
    mutateAsync: uninstallSkillMock,
  }),
  useScanUnmanagedSkills: () => ({
    data: [
      {
        directory: "shared-skill",
        name: "Shared Skill",
        description: "Imported from Claude",
        foundIn: ["claude"],
        path: "/tmp/shared-skill",
      },
    ],
    refetch: scanUnmanagedMock,
  }),
  useImportSkillsFromApps: () => ({
    mutateAsync: importSkillsMock,
  }),
  useInstallSkillsFromZip: () => ({
    mutateAsync: installFromZipMock,
  }),
  useCheckSkillUpdates: () => ({
    data: [],
    refetch: vi.fn(),
    isFetching: false,
  }),
  useUpdateSkill: () => ({
    mutateAsync: vi.fn(),
    isPending: false,
  }),
}));

describe("UnifiedSkillsPanel", () => {
  beforeEach(() => {
    fixtures.skills = [];
    scanUnmanagedMock.mockResolvedValue({
      data: [
        {
          directory: "shared-skill",
          name: "Shared Skill",
          description: "Imported from Claude",
          foundIn: ["claude"],
          path: "/tmp/shared-skill",
        },
      ],
    });
    toggleSkillAppMock.mockReset();
    uninstallSkillMock.mockReset();
    importSkillsMock.mockReset();
    installFromZipMock.mockReset();
    deleteSkillBackupMock.mockReset();
    restoreSkillBackupMock.mockReset();
  });

  it("preserves existing skill display, ordering and status when browsing the marketplace", () => {
    fixtures.skills = [
      {
        id: "old-b",
        name: "我的自定义技能 B",
        description: "用户修改的说明",
        directory: "old-b",
        apps: { codex: true },
        installedAt: 1,
      },
      {
        id: "old-a",
        name: "我的自定义技能 A",
        description: "原有内容",
        directory: "old-a",
        apps: { codex: false },
        installedAt: 2,
      },
    ];
    const original = JSON.stringify(fixtures.skills);
    render(
      <UnifiedSkillsPanel onOpenDiscovery={() => {}} currentApp="codex" />,
    );
    const check = () => {
      expect(
        screen.getByRole("button", { name: "我的 Skills" }),
      ).toHaveAttribute("aria-pressed", "true");
      expect(
        screen.getAllByText(/我的自定义技能/).map((node) => node.textContent),
      ).toEqual(["我的自定义技能 B", "我的自定义技能 A"]);
      expect(screen.getByText("用户修改的说明")).toBeVisible();
      expect(
        screen
          .getAllByRole("button", { name: "Codex" })
          .map((node) => node.getAttribute("aria-pressed")),
      ).toEqual(["true", "false"]);
      expect(screen.queryByTestId("marketplace")).not.toBeInTheDocument();
    };
    check();
    fireEvent.click(screen.getByRole("button", { name: "Skills 广场" }));
    expect(screen.getByTestId("marketplace")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "我的 Skills" }));
    check();
    expect(JSON.stringify(fixtures.skills)).toBe(original);
    for (const mutation of [
      toggleSkillAppMock,
      uninstallSkillMock,
      importSkillsMock,
      installFromZipMock,
    ])
      expect(mutation).not.toHaveBeenCalled();
  });

  it("opens the import dialog without crashing when app toggles render", async () => {
    const ref = createRef<UnifiedSkillsPanelHandle>();

    render(
      <UnifiedSkillsPanel
        ref={ref}
        onOpenDiscovery={() => {}}
        currentApp="claude"
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Skills 广场" }));
    await act(async () => {
      await ref.current?.openImport();
    });

    await waitFor(() => {
      expect(screen.getByText("skills.import")).toBeInTheDocument();
      expect(screen.getByText("Shared Skill")).toBeInTheDocument();
      expect(screen.getByText("/tmp/shared-skill")).toBeInTheDocument();
    });
  });
});
