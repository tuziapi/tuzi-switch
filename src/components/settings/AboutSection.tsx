import { VersionHistory } from "@/components/version-history/VersionHistory";
import { UpdateProgress, ReleaseNotes } from "@/components/UpdateDetails";
import type { UpdateSchedule } from "@/contexts/UpdateContext";
import { useCallback, useEffect, useState } from "react";
import {
  Download,
  Copy,
  ExternalLink,
  Info,
  Loader2,
  RefreshCw,
  Terminal,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { settingsApi } from "@/lib/api";
import type { WebHotUpdateStatus } from "@/lib/api/settings";
import { useUpdate } from "@/contexts/UpdateContext";
import {
  getUpdateBuildInfo,
  ACCEPTANCE_DOWNLOAD_PAGE,
  type UpdateBuildInfo,
} from "@/lib/acceptanceUpdater";
import { RELEASES_URL } from "@/lib/releaseRepository";
import { Badge } from "@/components/ui/badge";
import { motion } from "framer-motion";
import { isWindows } from "@/lib/platform";
import appIcon from "../../../src-tauri/icons/icon.png";

interface AboutSectionProps {
  isPortable: boolean;
}

interface ToolVersion {
  name: string;
  version: string | null;
  latest_version: string | null;
  error: string | null;
  env_type: "windows" | "wsl" | "macos" | "linux" | "unknown";
  wsl_distro: string | null;
}

const TOOL_NAMES = ["claude", "codex", "gemini", "opencode"] as const;
type ToolName = (typeof TOOL_NAMES)[number];

type WslShellPreference = {
  wslShell?: string | null;
  wslShellFlag?: string | null;
};

const WSL_SHELL_OPTIONS = ["sh", "bash", "zsh", "fish", "dash"] as const;
// UI-friendly order: login shell first.
const WSL_SHELL_FLAG_OPTIONS = ["-lic", "-lc", "-c"] as const;

const ENV_BADGE_CONFIG: Record<
  string,
  { labelKey: string; className: string }
> = {
  wsl: {
    labelKey: "settings.envBadge.wsl",
    className:
      "bg-orange-500/10 text-orange-600 dark:text-orange-400 border-orange-500/20",
  },
  windows: {
    labelKey: "settings.envBadge.windows",
    className:
      "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20",
  },
  macos: {
    labelKey: "settings.envBadge.macos",
    className:
      "bg-gray-500/10 text-gray-600 dark:text-gray-400 border-gray-500/20",
  },
  linux: {
    labelKey: "settings.envBadge.linux",
    className:
      "bg-green-500/10 text-green-600 dark:text-green-400 border-green-500/20",
  },
};

const ONE_CLICK_INSTALL_COMMANDS = `# Claude Code (Native install - recommended)
curl -fsSL https://claude.ai/install.sh | bash
# Codex
npm i -g @openai/codex@latest
# Gemini CLI
npm i -g @google/gemini-cli@latest
# OpenCode
curl -fsSL https://opencode.ai/install | bash`;

export function AboutSection({ isPortable }: AboutSectionProps) {
  // ... (use hooks as before) ...
  const { t } = useTranslation();
  const [build, setBuild] = useState<UpdateBuildInfo | null>(null);
  useEffect(() => {
    void getUpdateBuildInfo()
      .then(setBuild)
      .catch(() => {});
  }, []);
  const version =
    build?.channel === "acceptance"
      ? `test-${build.commit.slice(0, 8) || "local"} (#${build.runNumber})`
      : `v${__APP_VERSION__}`;
  const [webUpdateStatus, setWebUpdateStatus] =
    useState<WebHotUpdateStatus | null>(null);
  const [toolVersions, setToolVersions] = useState<ToolVersion[]>([]);
  const [isLoadingTools, setIsLoadingTools] = useState(true);

  const {
    setCenterActive,
    schedule,
    changeSchedule,
    checkedAt,
    error: checkError,
    isDismissed,
    dismissUpdate,
    resetDismiss,
    hasUpdate,
    updateInfo,
    updateHandle,
    checkUpdate,
    openUpdateDialog,
    downloadUpdate,
    installState,
    isChecking,
  } = useUpdate();

  useEffect(() => {
    setCenterActive?.(true);
    return () => setCenterActive?.(false);
  }, [setCenterActive]);

  const [wslShellByTool, setWslShellByTool] = useState<
    Record<string, WslShellPreference>
  >({});
  const [loadingTools, setLoadingTools] = useState<Record<string, boolean>>({});

  const fullInstaller =
    build?.repository === "tuziapi/tuzi-switch" ||
    build?.repository === "AiW520/tuzi-switch" ||
    build?.channel === "preview";
  const refreshWebUpdateStatus = useCallback(async () => {
    try {
      setWebUpdateStatus(await settingsApi.getWebHotUpdateStatus());
    } catch (error) {
      console.error("[AboutSection] Failed to load web update status", error);
    }
  }, []);

  const handleCheckWebUpdate = useCallback(async () => {
    try {
      const result = await settingsApi.checkWebHotUpdate();
      await refreshWebUpdateStatus();
      if (result.updated) {
        toast.success(t("settings.webUpdateReady"), { closeButton: true });
        return true;
      }
    } catch (error) {
      console.error("[AboutSection] Web hot update check failed", error);
    }
    return false;
  }, [refreshWebUpdateStatus, t]);

  const refreshToolVersions = useCallback(
    async (
      toolNames: ToolName[],
      wslOverrides?: Record<string, WslShellPreference>,
    ) => {
      if (toolNames.length === 0) return;

      // 单工具刷新使用统一后端入口（get_tool_versions）并带工具过滤。
      setLoadingTools((prev) => {
        const next = { ...prev };
        for (const name of toolNames) next[name] = true;
        return next;
      });

      try {
        const updated = await settingsApi.getToolVersions(
          toolNames,
          wslOverrides,
        );

        setToolVersions((prev) => {
          if (prev.length === 0) return updated;
          const byName = new Map(updated.map((t) => [t.name, t]));
          const merged = prev.map((t) => byName.get(t.name) ?? t);
          const existing = new Set(prev.map((t) => t.name));
          for (const u of updated) {
            if (!existing.has(u.name)) merged.push(u);
          }
          return merged;
        });
      } catch (error) {
        console.error("[AboutSection] Failed to refresh tools", error);
      } finally {
        setLoadingTools((prev) => {
          const next = { ...prev };
          for (const name of toolNames) next[name] = false;
          return next;
        });
      }
    },
    [],
  );

  const loadAllToolVersions = useCallback(async () => {
    setIsLoadingTools(true);
    try {
      // Respect current UI overrides (shell / flag) when doing a full refresh.
      const versions = await settingsApi.getToolVersions(
        [...TOOL_NAMES],
        wslShellByTool,
      );
      setToolVersions(versions);
    } catch (error) {
      console.error("[AboutSection] Failed to load tool versions", error);
    } finally {
      setIsLoadingTools(false);
    }
  }, [wslShellByTool]);

  const handleToolShellChange = async (toolName: ToolName, value: string) => {
    const wslShell = value === "auto" ? null : value;
    const nextPref: WslShellPreference = {
      ...(wslShellByTool[toolName] ?? {}),
      wslShell,
    };
    setWslShellByTool((prev) => ({ ...prev, [toolName]: nextPref }));
    await refreshToolVersions([toolName], { [toolName]: nextPref });
  };

  const handleToolShellFlagChange = async (
    toolName: ToolName,
    value: string,
  ) => {
    const wslShellFlag = value === "auto" ? null : value;
    const nextPref: WslShellPreference = {
      ...(wslShellByTool[toolName] ?? {}),
      wslShellFlag,
    };
    setWslShellByTool((prev) => ({ ...prev, [toolName]: nextPref }));
    await refreshToolVersions([toolName], { [toolName]: nextPref });
  };

  useEffect(() => {
    const load = async () => {
      try {
        await Promise.all(isWindows() ? [] : [loadAllToolVersions()]);
      } catch (error) {
        console.error("[AboutSection] Failed to load info", error);
      }
    };

    void load();
    // Mount-only: loadAllToolVersions is intentionally excluded to avoid
    // re-fetching all tools whenever wslShellByTool changes. Single-tool
    // refreshes are handled by refreshToolVersions in the shell/flag handlers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!build || fullInstaller) return;
    void refreshWebUpdateStatus();
    if (schedule === "manual") return;
    const timer = window.setTimeout(() => {
      void handleCheckWebUpdate();
    }, 3000);
    return () => window.clearTimeout(timer);
  }, [
    build,
    fullInstaller,
    schedule,
    handleCheckWebUpdate,
    refreshWebUpdateStatus,
  ]);

  // ... (handlers like handleOpenReleaseNotes, handleCheckUpdate) ...

  const handleOpenReleaseNotes = useCallback(async () => {
    try {
      if (updateInfo?.channel === "acceptance" && updateInfo.releaseUrl) {
        await settingsApi.openExternal(updateInfo.releaseUrl);
        return;
      }
      if (build?.channel === "acceptance" || build?.channel === "preview") {
        await settingsApi.openExternal(ACCEPTANCE_DOWNLOAD_PAGE);
        return;
      }
      const targetVersion = updateInfo?.availableVersion ?? version ?? "";
      const displayVersion = targetVersion.startsWith("v")
        ? targetVersion
        : targetVersion
          ? `v${targetVersion}`
          : "";

      if (!displayVersion) {
        await settingsApi.openExternal(RELEASES_URL);
        return;
      }

      await settingsApi.openExternal(`${RELEASES_URL}/tag/${displayVersion}`);
    } catch (error) {
      console.error("[AboutSection] Failed to open release notes", error);
      toast.error(t("settings.openReleaseNotesFailed"));
    }
  }, [t, updateInfo, version, build]);

  const handleCheckUpdate = useCallback(async () => {
    if (
      ["downloading", "verifying", "preparing", "installing"].includes(
        installState.phase,
      )
    ) {
      openUpdateDialog();
      return;
    }
    if (hasUpdate && updateHandle) {
      if (
        updateInfo?.channel === "stable" ||
        installState.phase === "ready" ||
        installState.phase === "installed"
      )
        openUpdateDialog();
      else await downloadUpdate();
      return;
    }

    let nativeUpdateError: unknown = null;
    try {
      const available = await checkUpdate();
      if (available === null) {
        toast.info(t("settings.previewUpdateManualHint"), {
          closeButton: true,
        });
        return;
      }
      if (available) {
        openUpdateDialog();
        return;
      }
    } catch (error) {
      nativeUpdateError = error;
      console.error("[AboutSection] Check update failed", error);
    }

    const webUpdated = !fullInstaller && (await handleCheckWebUpdate());
    if (webUpdated) return;

    if (nativeUpdateError) {
      const detail =
        nativeUpdateError instanceof Error ? nativeUpdateError.message : "";
      toast.error(
        detail
          ? `${t("settings.checkUpdateFailed")} ${detail}`
          : t("settings.checkUpdateFailed"),
      );
      return;
    }

    toast.success(t("settings.upToDate"), { closeButton: true });
  }, [
    checkUpdate,
    fullInstaller,
    handleCheckWebUpdate,
    hasUpdate,
    openUpdateDialog,
    downloadUpdate,
    installState,
    t,
    updateHandle,
    updateInfo,
  ]);

  const handleCopyInstallCommands = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(ONE_CLICK_INSTALL_COMMANDS);
      toast.success(t("settings.installCommandsCopied"), { closeButton: true });
    } catch (error) {
      console.error("[AboutSection] Failed to copy install commands", error);
      toast.error(t("settings.installCommandsCopyFailed"));
    }
  }, [t]);

  return (
    <motion.section
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
      className="space-y-6"
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-lg font-semibold tracking-tight">
          {t("settings.updateCenter")}
        </h3>
        <VersionHistory showLabel />
      </header>

      <motion.div
        initial={{ opacity: 0, scale: 0.98 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.3, delay: 0.1 }}
        className="rounded-xl border border-border bg-gradient-to-br from-card/80 to-card/40 p-6 space-y-5 shadow-sm"
      >
        <div className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <img src={appIcon} alt="兔子助手" className="h-5 w-5" />
              <h4 className="text-lg font-semibold text-foreground">
                兔子助手
              </h4>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline" className="gap-1.5 bg-background/80">
                <span className="text-muted-foreground">
                  {t("common.version")}
                </span>
                <span className="font-medium">
                  {updateInfo?.channel === "stable" && updateInfo.currentVersion
                    ? "v" + updateInfo.currentVersion.replace(/^v/, "")
                    : version}
                </span>
              </Badge>
              {build && (
                <Badge variant="secondary">
                  {
                    {
                      stable: t("settings.stableChannel"),
                      acceptance: t("settings.testChannel"),
                      preview: t("settings.previewChannel"),
                    }[build.channel]
                  }
                </Badge>
              )}
              {isPortable && (
                <Badge variant="secondary" className="gap-1.5">
                  <Info className="h-3 w-3" />
                  {t("settings.portableMode")}
                </Badge>
              )}
              {webUpdateStatus?.activeVersion && (
                <Badge variant="outline" className="gap-1.5 bg-background/80">
                  <span className="text-muted-foreground">
                    {t("settings.webVersion")}
                  </span>
                  <span className="font-medium">
                    {webUpdateStatus.activeVersion}
                  </span>
                </Badge>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleOpenReleaseNotes}
              className="h-8 gap-1.5 text-xs"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              {t("settings.releaseNotes")}
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={handleCheckUpdate}
              disabled={isChecking}
              className="h-8 gap-1.5 text-xs"
            >
              {["downloading", "verifying", "preparing", "installing"].includes(
                installState.phase,
              ) ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>{t("settings.updating")}</span>
                </>
              ) : hasUpdate ? (
                <>
                  <Download className="h-3.5 w-3.5" />
                  {t(
                    installState.phase === "ready" ||
                      installState.phase === "installed"
                      ? "settings.restartAndUpdate"
                      : updateInfo?.channel === "stable"
                        ? "settings.viewUpdate"
                        : "settings.downloadUpdate",
                    {
                      version: updateInfo?.availableVersion ?? "",
                    },
                  )}
                </>
              ) : isChecking ? (
                <>
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  {t("settings.checking")}
                </>
              ) : (
                <>
                  <RefreshCw className="h-3.5 w-3.5" />
                  {t("settings.checkForUpdates")}
                </>
              )}
            </Button>
          </div>
        </div>

        {hasUpdate && updateInfo && (
          <div className="space-y-4 border-t pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-semibold">
                {t("settings.updateAvailable", {
                  version: updateInfo.availableVersion,
                })}
              </h4>
              {installState.phase === "error" && (
                <button
                  type="button"
                  disabled={isChecking}
                  className="inline-flex items-center gap-1 text-xs text-primary hover:underline disabled:opacity-60"
                  onClick={() => {
                    void checkUpdate({ refreshFailed: true }).catch(() =>
                      toast.error(t("settings.checkUpdateFailed")),
                    );
                  }}
                >
                  <RefreshCw
                    className={isChecking ? "size-3 animate-spin" : "size-3"}
                  />
                  {t(
                    isChecking
                      ? "settings.checking"
                      : "settings.retryUpdateCheck",
                  )}
                </button>
              )}
              {installState.phase === "idle" && (
                <button
                  className="text-xs text-muted-foreground hover:text-primary"
                  onClick={isDismissed ? resetDismiss : dismissUpdate}
                >
                  {isDismissed
                    ? t("settings.restoreVersion")
                    : t("settings.dismissVersion")}
                </button>
              )}
            </div>
            <UpdateProgress state={installState} />
            {installState.error && (
              <p role="alert" className="text-sm text-destructive">
                {installState.error}
              </p>
            )}
            <div className="max-h-64 overflow-y-auto pr-2">
              <ReleaseNotes notes={updateInfo.notes} />
            </div>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4 text-xs">
          <div className="space-y-1">
            <p className="font-medium">
              {isChecking
                ? t("settings.checkingNow")
                : checkError
                  ? t("settings.checkFailed")
                  : build?.channel === "preview"
                    ? t("settings.previewManual")
                    : hasUpdate
                      ? t("settings.available")
                      : checkedAt
                        ? t("settings.upToDateNow")
                        : t("settings.notChecked")}
            </p>
            {!!checkedAt && (
              <p className="text-muted-foreground">
                {t("settings.lastChecked")}{" "}
                {new Date(checkedAt).toLocaleString()}
              </p>
            )}
          </div>
          {build?.channel !== "preview" && (
            <label className="flex items-center gap-2 text-muted-foreground">
              {t("settings.checkSchedule")}
              <select
                className="rounded-md border bg-background px-2 py-1.5 text-foreground"
                value={schedule}
                onChange={(e) =>
                  changeSchedule(e.target.value as UpdateSchedule)
                }
              >
                <option value="daily">{t("settings.scheduleDaily")}</option>
                <option value="launch">{t("settings.scheduleLaunch")}</option>
                <option value="manual">{t("settings.scheduleManual")}</option>
              </select>
            </label>
          )}
        </div>
      </motion.div>

      {!isWindows() && (
        <div className="space-y-3">
          <div className="flex items-center justify-between px-1">
            <h3 className="text-sm font-medium">
              {t("settings.localEnvCheck")}
            </h3>
            <Button
              size="sm"
              variant="outline"
              className="h-7 gap-1.5 text-xs"
              onClick={() => loadAllToolVersions()}
              disabled={isLoadingTools}
            >
              <RefreshCw
                className={
                  isLoadingTools ? "h-3.5 w-3.5 animate-spin" : "h-3.5 w-3.5"
                }
              />
              {isLoadingTools ? t("common.refreshing") : t("common.refresh")}
            </Button>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 px-1">
            {TOOL_NAMES.map((toolName, index) => {
              const tool = toolVersions.find((item) => item.name === toolName);
              // Special case for OpenCode (capital C), others use capitalize
              const displayName =
                toolName === "opencode"
                  ? "OpenCode"
                  : toolName.charAt(0).toUpperCase() + toolName.slice(1);
              const title = tool?.version || tool?.error || t("common.unknown");

              return (
                <motion.div
                  key={toolName}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.3, delay: 0.15 + index * 0.05 }}
                  whileHover={{ scale: 1.02 }}
                  className="flex flex-col gap-2 rounded-xl border border-border bg-gradient-to-br from-card/80 to-card/40 p-4 shadow-sm transition-colors hover:border-primary/30"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Terminal className="h-4 w-4 text-muted-foreground" />
                      <span className="text-sm font-medium">{displayName}</span>
                      {/* Environment Badge */}
                      {tool?.env_type && ENV_BADGE_CONFIG[tool.env_type] && (
                        <span
                          className={`text-[9px] px-1.5 py-0.5 rounded-full border ${ENV_BADGE_CONFIG[tool.env_type].className}`}
                        >
                          {t(ENV_BADGE_CONFIG[tool.env_type].labelKey)}
                        </span>
                      )}
                      {/* WSL Shell Selector */}
                      {tool?.env_type === "wsl" && (
                        <Select
                          value={wslShellByTool[toolName]?.wslShell || "auto"}
                          onValueChange={(v) =>
                            handleToolShellChange(toolName, v)
                          }
                          disabled={isLoadingTools || loadingTools[toolName]}
                        >
                          <SelectTrigger className="h-6 w-[70px] text-xs">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="auto">
                              {t("common.auto")}
                            </SelectItem>
                            {WSL_SHELL_OPTIONS.map((shell) => (
                              <SelectItem key={shell} value={shell}>
                                {shell}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                      {/* WSL Shell Flag Selector */}
                      {tool?.env_type === "wsl" && (
                        <Select
                          value={
                            wslShellByTool[toolName]?.wslShellFlag || "auto"
                          }
                          onValueChange={(v) =>
                            handleToolShellFlagChange(toolName, v)
                          }
                          disabled={isLoadingTools || loadingTools[toolName]}
                        >
                          <SelectTrigger className="h-6 w-[70px] text-xs">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="auto">
                              {t("common.auto")}
                            </SelectItem>
                            {WSL_SHELL_FLAG_OPTIONS.map((flag) => (
                              <SelectItem key={flag} value={flag}>
                                {flag}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                    </div>
                    {isLoadingTools || loadingTools[toolName] ? (
                      <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                    ) : tool?.version ? (
                      tool.latest_version &&
                      tool.version !== tool.latest_version ? (
                        <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-yellow-500/10 text-yellow-600 dark:text-yellow-400 border border-yellow-500/20">
                          {tool.latest_version}
                        </span>
                      ) : (
                        <CheckCircle2 className="h-4 w-4 text-green-500" />
                      )
                    ) : (
                      <AlertCircle className="h-4 w-4 text-yellow-500" />
                    )}
                  </div>
                  <div
                    className="text-xs font-mono text-muted-foreground truncate"
                    title={title}
                  >
                    {isLoadingTools
                      ? t("common.loading")
                      : tool?.version
                        ? tool.version
                        : tool?.error || t("common.notInstalled")}
                  </div>
                </motion.div>
              );
            })}
          </div>
        </div>
      )}

      {!isWindows() && (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3, delay: 0.3 }}
          className="space-y-3"
        >
          <h3 className="text-sm font-medium px-1">
            {t("settings.oneClickInstall")}
          </h3>
          <div className="rounded-xl border border-border bg-gradient-to-br from-card/80 to-card/40 p-4 space-y-3 shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs text-muted-foreground">
                {t("settings.oneClickInstallHint")}
              </p>
              <Button
                size="sm"
                variant="outline"
                onClick={handleCopyInstallCommands}
                className="h-7 gap-1.5 text-xs"
              >
                <Copy className="h-3.5 w-3.5" />
                {t("common.copy")}
              </Button>
            </div>
            <pre className="text-xs font-mono bg-background/80 px-3 py-2.5 rounded-lg border border-border/60 overflow-x-auto">
              {ONE_CLICK_INSTALL_COMMANDS}
            </pre>
          </div>
        </motion.div>
      )}
    </motion.section>
  );
}
