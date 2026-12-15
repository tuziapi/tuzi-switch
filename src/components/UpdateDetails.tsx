import { memo } from "react";
import { CheckCircle2, Gauge, Sparkles, Wrench } from "lucide-react";
import type { InstallState } from "@/lib/updateSession";
import { useTranslation } from "react-i18next";

export const ReleaseNotes = memo(function ReleaseNotes({
  notes,
}: {
  notes?: string;
}) {
  const { t } = useTranslation();
  const lines = notes
    ?.trim()
    .split(/\r?\n/)
    .filter((line) => line.trim());
  if (!lines?.length)
    return (
      <p className="text-sm text-muted-foreground">
        {t("settings.noReleaseNotes")}
      </p>
    );
  return (
    <div className="space-y-2.5 break-words text-sm leading-relaxed select-text">
      {lines.map((line, i) => {
        const text = line.replace(/^\s*(?:#{1,6}|[-*•])\s+/, "");
        if (/^\s*#/.test(line))
          return (
            <h4 key={i} className="font-semibold">
              {text}
            </h4>
          );
        const Icon = /^(修复|解决|fix)/i.test(text)
          ? Wrench
          : /^(优化|提速|性能|perf)/i.test(text)
            ? Gauge
            : /^(新增|支持|feat)/i.test(text)
              ? Sparkles
              : CheckCircle2;
        return (
          <div className="flex gap-2.5" key={i}>
            <Icon aria-hidden className="mt-1 h-4 w-4 shrink-0 text-primary" />
            <p className="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]">
              {text}
            </p>
          </div>
        );
      })}
    </div>
  );
});

export function UpdateProgress({ state }: { state: InstallState }) {
  const { t } = useTranslation();
  const { phase, downloaded, total, speed } = state;
  if (phase === "idle" || phase === "error") return null;
  const percent =
    total > 0
      ? Math.min(100, Math.floor((downloaded * 100) / total))
      : undefined;
  const remaining =
    speed && total > downloaded
      ? Math.ceil((total - downloaded) / speed)
      : null;
  const labels = {
    downloading: t("settings.downloadProgress"),
    verifying: t("settings.verifyingPackage"),
    preparing: t("settings.preparingInstall"),
    installing: t("settings.installingNow"),
    ready: t("settings.readyToInstall"),
    installed: t("settings.installedRestart"),
  };
  return (
    <div className="space-y-2 rounded-xl border border-primary/15 bg-primary/5 p-4 text-sm">
      <div
        className="flex items-center justify-between font-medium"
        role="status"
      >
        <span>{labels[phase]}</span>
        {phase === "downloading" && percent !== undefined && (
          <span className="tabular-nums text-primary">{percent}%</span>
        )}
      </div>
      {phase === "downloading" && (
        <>
          <div
            role="progressbar"
            aria-label={t("settings.progressLabel")}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            className="h-2 overflow-hidden rounded-full bg-primary/10"
          >
            <div
              className={
                percent === undefined
                  ? "h-full w-full animate-pulse bg-primary/40"
                  : "h-full bg-primary transition-[width]"
              }
              style={{
                width: percent === undefined ? undefined : percent + "%",
              }}
            />
          </div>
          <div className="flex flex-wrap justify-between gap-2 text-xs tabular-nums text-muted-foreground">
            <span>
              {(downloaded / 1048576).toFixed(1)}
              {total > 0 && " / " + (total / 1048576).toFixed(1)} MiB
            </span>
            {!!speed && (
              <span>
                {speed >= 1048576
                  ? (speed / 1048576).toFixed(1) + " MiB/s"
                  : Math.ceil(speed / 1024) + " KiB/s"}
                {remaining &&
                  " · " +
                    t("settings.remainingSeconds", { seconds: remaining })}
              </span>
            )}
          </div>
        </>
      )}
      {phase === "ready" && (
        <p className="text-xs text-muted-foreground">
          {t("settings.readyDescription")}
        </p>
      )}
    </div>
  );
}
