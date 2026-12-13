import { ReleaseNotes, UpdateProgress } from "./UpdateDetails";
import { useUpdate } from "@/contexts/UpdateContext";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Download, Loader2, RotateCcw } from "lucide-react";
import { useTranslation } from "react-i18next";

export function UpdateDialog() {
  const { t } = useTranslation();
  const {
    updateInfo,
    updateHandle,
    updateDialogOpen,
    closeUpdateDialog,
    installState,
    manualDownloadState,
    openManualDownloadPage,
    copyManualDownloadLink,
    downloadUpdate,
    installUpdate,
  } = useUpdate();
  if (!updateInfo) return null;
  const manual = updateHandle?.manual === true;
  const opening = manual && manualDownloadState.phase === "opening";
  const { phase, error } = installState;
  const downloading =
    !manual && (phase === "downloading" || phase === "verifying");
  const installing =
    !manual && (phase === "preparing" || phase === "installing");
  const ready = !manual && (phase === "ready" || phase === "installed");
  const label =
    phase === "verifying"
      ? t("settings.verifyingPackage")
      : phase === "preparing"
        ? t("settings.preparingInstall")
        : phase === "installing"
          ? t("settings.installingNow")
          : ready
            ? t("settings.readyToInstall")
            : t("settings.downloadUpdate");
  return (
    <Dialog
      open={updateDialogOpen}
      onOpenChange={(open) => {
        if (!open && !installing) closeUpdateDialog();
      }}
    >
      <DialogContent
        className="w-[calc(100%-2rem)] max-w-xl overflow-hidden sm:rounded-2xl"
        zIndex="top"
        onInteractOutside={(event) => {
          if (installing) event.preventDefault();
        }}
        onEscapeKeyDown={(event) => {
          if (installing) event.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle>
            {t("settings.updateCenter")} · {updateInfo.availableVersion}
          </DialogTitle>
          <DialogDescription>
            {t("settings.currentVersion")} {updateInfo.currentVersion}
            {manual
              ? t("settings.manualInstructions")
              : t("settings.downloadInstructions")}
          </DialogDescription>
        </DialogHeader>
        <div className="min-h-0 space-y-4 overflow-y-auto px-6 py-5">
          {manual && manualDownloadState.error && (
            <p
              role="alert"
              className="whitespace-pre-line text-sm text-destructive"
            >
              {manualDownloadState.error}
            </p>
          )}
          {manual && manualDownloadState.phase === "opened" && (
            <p role="status" className="text-sm text-muted-foreground">
              {t("settings.downloadRequested")}
            </p>
          )}
          {manual && updateHandle.downloadUrl && (
            <div className="space-y-2 rounded-lg border p-3 text-xs">
              <p className="text-muted-foreground">
                {t("settings.matchingVersion")}
              </p>
              <input
                aria-label={t("settings.downloadLink")}
                readOnly
                value={updateHandle.downloadUrl}
                onFocus={(event) => event.currentTarget.select()}
                className="w-full min-w-0 rounded bg-muted px-2 py-2 text-xs select-text"
              />
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void copyManualDownloadLink()}
                >
                  {t("settings.copyLink")}
                </Button>
                {updateHandle.openDownloadPage && (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={opening}
                    onClick={() => void openManualDownloadPage()}
                  >
                    {t("settings.openDownloads")}
                  </Button>
                )}
              </div>
            </div>
          )}
          {!manual && <UpdateProgress state={installState} />}
          {!manual && error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <section className="space-y-3">
            <h3 className="text-sm font-semibold">
              {t("settings.updateAvailableSection")}
            </h3>
            <ReleaseNotes notes={updateInfo.notes} />
          </section>
        </div>
        <DialogFooter>
          <Button
            variant="outline"
            disabled={installing}
            onClick={closeUpdateDialog}
          >
            {downloading
              ? t("settings.backgroundDownload")
              : t("settings.later")}
          </Button>
          <Button
            disabled={downloading || installing || opening}
            onClick={() => void (ready ? installUpdate() : downloadUpdate())}
            className="gap-2"
          >
            {downloading || installing || opening ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : ready ? (
              <RotateCcw className="h-4 w-4" />
            ) : (
              <Download className="h-4 w-4" />
            )}
            {opening
              ? t("settings.openingBrowser")
              : installing
                ? label
                : downloading
                  ? phase === "verifying"
                    ? label
                    : t("settings.downloadProgress")
                  : phase === "installed"
                    ? t("settings.restartNow")
                    : ready
                      ? t("settings.restartAndUpdate")
                      : manual
                        ? t("settings.downloadInstaller")
                        : phase === "error"
                          ? t("settings.retryDownload")
                          : t("settings.downloadUpdate")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
