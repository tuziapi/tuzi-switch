import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useRef,
} from "react";
import type { UpdateInfo, UpdateHandle } from "../lib/updater";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";
import { relaunchApp } from "../lib/updater";
import {
  UpdateSession,
  initialInstallState,
  type InstallState,
} from "@/lib/updateSession";
import { prepareForUpdate } from "@/lib/updateSafety";
import { UpdateDialog } from "@/components/UpdateDialog";
import { invoke } from "@tauri-apps/api/core";
import { checkForUpdate } from "../lib/updater";
import { startDailyUpdateChecks } from "@/lib/dailyUpdateCheck";

function readPreference(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function writePreference(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* In-memory dismissal still works. */
  }
}
function removePreference(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    /* Optional preference. */
  }
}

export type UpdateSchedule = "daily" | "launch" | "manual";
const scheduleKey = "tuziswitch:update:schedule";
interface UpdateContextValue {
  schedule: UpdateSchedule;
  changeSchedule: (next: UpdateSchedule) => void;
  checkedAt: number;
  setCenterActive: (active: boolean) => void;
  setCanvasNoticeActive: (active: boolean) => void;
  installState: InstallState;
  manualDownloadState: {
    phase: "idle" | "opening" | "opened" | "error";
    error: string | null;
  };
  openManualDownloadPage: () => Promise<void>;
  copyManualDownloadLink: () => Promise<void>;
  updateDialogOpen: boolean;
  openUpdateDialog: () => void;
  closeUpdateDialog: () => void;
  downloadUpdate: () => Promise<void>;
  installUpdate: () => Promise<void>;
  // 更新状态
  hasUpdate: boolean;
  updateInfo: UpdateInfo | null;
  updateHandle: UpdateHandle | null;
  isChecking: boolean;
  error: string | null;

  // 提示状态
  isDismissed: boolean;
  dismissUpdate: () => void;

  // 操作方法
  // null means updates are disabled for this app identity, not "up to date".
  checkUpdate: (options?: {
    refreshFailed?: boolean;
  }) => Promise<boolean | null>;
  resetDismiss: () => void;
}

const UpdateContext = createContext<UpdateContextValue | undefined>(undefined);

export function UpdateProvider({ children }: { children: React.ReactNode }) {
  const { t } = useTranslation();
  const notifiedVersion = useRef<string | null>(null);
  const lastSuccessfulCheckAt = useRef(0);
  const [schedule, setSchedule] = useState<UpdateSchedule>(() => {
    const value = readPreference(scheduleKey);
    return value === "manual" || value === "launch" ? value : "daily";
  });
  const changeSchedule = useCallback((next: UpdateSchedule) => {
    writePreference(scheduleKey, next);
    setSchedule(next);
  }, []);
  const DISMISSED_VERSION_KEY = "tuziswitch:update:dismissedVersion";
  const LEGACY_DISMISSED_KEY = "dismissedUpdateVersion"; // 兼容旧键

  const [hasUpdate, setHasUpdate] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null);
  const [updateHandle, setUpdateHandle] = useState<UpdateHandle | null>(null);
  const [isChecking, setIsChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isDismissed, setIsDismissed] = useState(false);
  const [centerActive, setCenterActive] = useState(false);
  const [canvasNoticeActive, setCanvasNoticeActive] = useState(false);

  const [installState, setInstallState] =
    useState<InstallState>(initialInstallState);
  const [updateDialogOpen, setUpdateDialogOpen] = useState(false);
  const session = useRef<UpdateSession | null>(null);
  const manualDownloadInFlight = useRef(false);
  const [manualDownloadState, setManualDownloadState] = useState<
    UpdateContextValue["manualDownloadState"]
  >({ phase: "idle", error: null });
  const openUpdateDialog = useCallback(() => setUpdateDialogOpen(true), []);
  const closeUpdateDialog = useCallback(() => setUpdateDialogOpen(false), []);
  // Tauri checks allocate native resources. Transfer ownership synchronously
  // even if React batches multiple results into a single render.
  const owned = useRef<UpdateHandle | null>(null);
  const mounted = useRef(true);
  const replaceHandle = useCallback((next: UpdateHandle | null) => {
    const previous = owned.current;
    owned.current = next;
    setUpdateHandle(next);
    if (previous !== next) void previous?.close?.().catch(() => {});
  }, []);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      const current = owned.current;
      owned.current = null;
      void current?.close?.().catch(() => {});
    };
  }, []);

  const runManualDownload = useCallback(
    async (page = false) => {
      if (!updateHandle?.manual || (page && !updateHandle.openDownloadPage))
        return;
      if (manualDownloadInFlight.current) return;
      manualDownloadInFlight.current = true;
      setManualDownloadState({ phase: "opening", error: null });
      try {
        if (page) {
          if (!updateHandle.openDownloadPage) return;
          await updateHandle.openDownloadPage();
        } else await updateHandle.downloadAndInstall();
        setManualDownloadState({ phase: "opened", error: null });
        toast.success(t("settings.updatePageOpened"));
      } catch (cause) {
        setUpdateDialogOpen(true);
        setManualDownloadState({
          phase: "error",
          error:
            cause instanceof Error
              ? cause.message
              : t("settings.openingDownloadFailed"),
        });
      } finally {
        manualDownloadInFlight.current = false;
      }
    },
    [updateHandle, t],
  );
  const openManualDownloadPage = useCallback(
    () => runManualDownload(true),
    [runManualDownload],
  );
  const copyManualDownloadLink = useCallback(async () => {
    if (!updateHandle?.manual || !updateHandle.downloadUrl) return;
    try {
      await invoke("copy_text_to_clipboard", {
        text: updateHandle.downloadUrl,
      });
      toast.success(t("settings.copiedLink"));
    } catch {
      setManualDownloadState({
        phase: "error",
        error: t("settings.clipboardUnavailable"),
      });
    }
  }, [updateHandle, t]);
  useEffect(() => {
    setManualDownloadState({ phase: "idle", error: null });
  }, [updateHandle]);
  const downloadUpdate = useCallback(async () => {
    if (!updateHandle || updateHandle !== owned.current) return;
    if (updateHandle.manual) {
      await runManualDownload();
      return;
    }
    setUpdateDialogOpen(true);
    if (!session.current)
      session.current = new UpdateSession(
        updateHandle,
        setInstallState,
        async () => {
          await prepareForUpdate();
          await invoke("check_update_ready");
        },
        relaunchApp,
        () => invoke<void>("release_update_reservation"),
      );
    await session.current.download();
  }, [updateHandle, runManualDownload]);
  const installUpdate = useCallback(async () => {
    await session.current?.installAndRestart();
  }, []);

  const inFlight = useRef<Promise<boolean | null> | null>(null);

  const checkUpdate = useCallback(
    (options?: { refreshFailed?: boolean }): Promise<boolean | null> => {
      // Automatic checks keep the selected version pinned. Only an explicit
      // refresh can replace a failed attempt, never a retry started meanwhile.
      const failed =
        options?.refreshFailed && session.current?.canRefresh
          ? session.current.state
          : undefined;
      const stale = () =>
        !mounted.current ||
        session.current?.state !== failed ||
        manualDownloadInFlight.current;
      if (stale()) return Promise.resolve(true); // Keep downloaded bytes and the selected version pinned.
      if (inFlight.current) return inFlight.current;
      const operation = (async () => {
        setIsChecking(true);
        setError(null);

        try {
          const result = await checkForUpdate({
            timeout: 30000,
            ...(failed ? { refreshRelease: true } : {}),
          });
          if (stale()) {
            if (
              result.status === "available" &&
              result.update !== owned.current
            )
              void result.update.close?.().catch(() => {});
            return true;
          }

          lastSuccessfulCheckAt.current = Date.now();
          if (failed) {
            session.current = null;
            setInstallState(initialInstallState);
          }
          if (result.status === "available") {
            setHasUpdate(true);
            setUpdateInfo(result.info);
            replaceHandle(result.update);

            // 检查是否已经关闭过这个版本的提醒
            let dismissedVersion = readPreference(DISMISSED_VERSION_KEY);
            if (!dismissedVersion) {
              const legacy = readPreference(LEGACY_DISMISSED_KEY);
              if (legacy) {
                writePreference(DISMISSED_VERSION_KEY, legacy);
                removePreference(LEGACY_DISMISSED_KEY);
                dismissedVersion = legacy;
              }
            }
            setIsDismissed(dismissedVersion === result.info.availableVersion);
            return true; // 有更新
          } else {
            setHasUpdate(false);
            setUpdateInfo(null);
            replaceHandle(null);
            setIsDismissed(false);
            return result.status === "disabled" ? null : false;
          }
        } catch (err) {
          if (stale()) return true;
          console.error("检查更新失败:", err);
          setError(err instanceof Error ? err.message : "检查更新失败");
          if (!failed) {
            setHasUpdate(false);
            setUpdateInfo(null);
            replaceHandle(null);
          }
          throw err; // 抛出错误让调用方处理
        } finally {
          setIsChecking(false);
          inFlight.current = null;
        }
      })();
      inFlight.current = operation;
      return operation;
    },
    [replaceHandle],
  );

  const dismissUpdate = useCallback(() => {
    setIsDismissed(true);
    if (updateInfo?.availableVersion) {
      writePreference(DISMISSED_VERSION_KEY, updateInfo.availableVersion);
      // 清理旧键
      removePreference(LEGACY_DISMISSED_KEY);
    }
  }, [updateInfo?.availableVersion]);

  const resetDismiss = useCallback(() => {
    setIsDismissed(false);
    removePreference(DISMISSED_VERSION_KEY);
    removePreference(LEGACY_DISMISSED_KEY);
  }, []);

  useEffect(() => {
    if (schedule === "manual") return;
    if (schedule === "launch") {
      const timer = setTimeout(() => void checkUpdate().catch(() => {}), 1000);
      return () => clearTimeout(timer);
    }
    return startDailyUpdateChecks(
      checkUpdate,
      () => lastSuccessfulCheckAt.current,
    );
  }, [checkUpdate, schedule]);

  // The canvas owns a persistent top-left notice; other pages retain the toast.
  useEffect(() => {
    if (
      !hasUpdate ||
      centerActive ||
      canvasNoticeActive ||
      isDismissed ||
      updateDialogOpen ||
      installState.phase !== "idle"
    ) {
      toast.dismiss("tuzi-client-update");
      return;
    }
    if (
      !hasUpdate ||
      !updateInfo ||
      !updateHandle ||
      isDismissed ||
      notifiedVersion.current === updateInfo.availableVersion
    )
      return;
    notifiedVersion.current = updateInfo.availableVersion;
    toast.info(t("settings.updateNoticeTitle"), {
      id: "tuzi-client-update",
      duration: 15000,
      description: t(
        updateInfo.channel === "acceptance"
          ? "settings.acceptanceUpdateNotice"
          : updateHandle.manual
            ? "settings.manualUpdateHint"
            : "settings.inAppUpdateHint",
      ),
      action: {
        label:
          updateInfo.channel === "stable"
            ? t("settings.viewUpdate")
            : t("settings.downloadUpdate"),
        onClick: () => {
          if (updateInfo.channel === "stable") setUpdateDialogOpen(true);
          else if (updateHandle.manual) void downloadUpdate();
          else {
            setUpdateDialogOpen(true);
            void downloadUpdate();
          }
        },
      },
      cancel: { label: t("settings.updateLater"), onClick: dismissUpdate },
      onDismiss: dismissUpdate,
    });
  }, [
    centerActive,
    canvasNoticeActive,
    updateDialogOpen,
    installState.phase,
    hasUpdate,
    updateInfo,
    updateHandle,
    isDismissed,
    dismissUpdate,
    downloadUpdate,
    t,
  ]);

  useEffect(() => {
    if (canvasNoticeActive || centerActive || updateDialogOpen) {
      toast.dismiss("tuzi-update-ready");
      return;
    }
    if (installState.phase === "ready" && !installState.error) {
      toast.success(t("settings.verified"), {
        id: "tuzi-update-ready",
        description: t("settings.readyHint"),
        action: { label: t("settings.viewUpdate"), onClick: openUpdateDialog },
      });
    }
  }, [
    canvasNoticeActive,
    centerActive,
    updateDialogOpen,
    t,
    installState.phase,
    installState.error,
    openUpdateDialog,
  ]);

  const value: UpdateContextValue = {
    schedule,
    changeSchedule,
    checkedAt: lastSuccessfulCheckAt.current,
    setCenterActive,
    setCanvasNoticeActive,
    installState,
    manualDownloadState,
    openManualDownloadPage,
    copyManualDownloadLink,
    updateDialogOpen,
    openUpdateDialog,
    closeUpdateDialog,
    downloadUpdate,
    installUpdate,
    hasUpdate,
    updateInfo,
    updateHandle,
    isChecking,
    error,
    isDismissed,
    dismissUpdate,
    checkUpdate,
    resetDismiss,
  };

  return (
    <UpdateContext.Provider value={value}>
      {children}
      <UpdateDialog />
    </UpdateContext.Provider>
  );
}

export function useUpdate() {
  const context = useContext(UpdateContext);
  if (!context) {
    throw new Error("useUpdate must be used within UpdateProvider");
  }
  return context;
}
