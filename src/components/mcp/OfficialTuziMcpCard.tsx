import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  CheckCircle2,
  ChevronDown,
  ExternalLink,
  Loader2,
  Rabbit,
  RefreshCw,
  ShieldCheck,
  UserRound,
  ArrowUpRight,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { officialMcpApi } from "@/lib/api/officialMcp";

const phases = new Set([
  "preparing",
  "checking_service",
  "configuring",
  "authorizing",
  "checking",
  "connected",
  "configured",
  "not_configured",
]);
const errors = new Set([
  "codex_missing",
  "codex_not_initialized",
  "codex_upgrade_required",
  "codex_unavailable",
  "codex_protocol_error",
  "config_conflict",
  "config_home_mismatch",
  "target_changed",
  "authorization_failed",
  "authorization_url_rejected",
  "browser_failed",
  "verification_failed",
  "request_failed",
  "timeout",
  "cancelled",
  "not_configured",
  "server_upgrade_required",
  "service_unavailable",
  "busy",
  "local_error",
]);

export function OfficialTuziMcpCard() {
  const { t } = useTranslation();
  const client = useQueryClient();
  const [pending, setPending] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const status = useQuery({
    queryKey: ["official-tuzi-mcp"],
    queryFn: officialMcpApi.status,
    // Polling only reads local status; network checks require the user's button.
    refetchInterval: (q) => (q.state.data?.busy ? 800 : 5000),
    refetchIntervalInBackground: true,
    retry: false,
  });
  const data = status.data;
  const previousStatus = useRef<typeof data>(undefined);
  useEffect(() => {
    if (!data) return;
    const previous = previousStatus.current;
    previousStatus.current = data;
    // Initial status is read alongside the list. Only subsequent configuration
    // changes or completed operations need a refresh; otherwise a first status
    // response can silently retry and hide an unrelated list-read failure.
    if (
      previous &&
      !data.busy &&
      (previous.busy || previous.configured !== data.configured)
    )
      void client.invalidateQueries({ queryKey: ["mcp", "all"] });
  }, [client, data]);
  const busy = pending || !!data?.busy;
  const phase = data && phases.has(data.phase) ? data.phase : "not_configured";
  const connected =
    phase === "connected" &&
    !!data?.configured &&
    !!data?.checkedAt &&
    !data?.accountMismatch &&
    !data?.error &&
    !localError &&
    !status.isError;
  const displayPhase =
    phase === "connected" && !connected
      ? data?.configured
        ? "configured"
        : "not_configured"
      : phase;
  const error =
    data?.error && errors.has(data.error)
      ? data.error
      : data?.error
        ? "local_error"
        : null;

  const act = async (operation: () => Promise<void>) => {
    if (pending) return;
    setPending(true);
    setLocalError(null);
    try {
      await operation();
    } catch (cause) {
      setLocalError(
        typeof cause === "string" && errors.has(cause) ? cause : "local_error",
      );
    } finally {
      await Promise.all([
        client.invalidateQueries({ queryKey: ["official-tuzi-mcp"] }),
        client.invalidateQueries({ queryKey: ["mcp", "all"] }),
      ]);
      setPending(false);
    }
  };

  return (
    <section
      aria-labelledby="official-tuzi-mcp-title"
      className="mb-5 overflow-hidden rounded-2xl border border-border/80 bg-card shadow-sm"
    >
      <div className="p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 flex-1 items-start gap-3.5">
            <div className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-blue-500/10 text-blue-600 ring-1 ring-inset ring-blue-500/10 dark:text-blue-400">
              <Rabbit size={25} strokeWidth={1.8} aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2
                  id="official-tuzi-mcp-title"
                  className="text-base font-semibold tracking-tight"
                >
                  {t("officialMcp.title")}
                </h2>
                <span className="rounded-md bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                  Codex
                </span>
              </div>
              <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-muted-foreground">
                {t("officialMcp.description")}
              </p>
            </div>
          </div>
          <div
            role="status"
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium ${connected ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400" : data?.accountMismatch || error || localError || status.isError ? "bg-amber-500/10 text-amber-700 dark:text-amber-400" : "bg-muted text-muted-foreground"}`}
          >
            {busy ? (
              <Loader2 size={14} className="animate-spin" aria-hidden="true" />
            ) : connected ? (
              <CheckCircle2 size={14} aria-hidden="true" />
            ) : (
              <span className="size-1.5 rounded-full bg-current" />
            )}
            {t(
              `officialMcp.phases.${data?.accountMismatch ? "account_mismatch" : displayPhase}`,
            )}
          </div>
        </div>

        {(data?.assistantAccountName || data?.accountName) && (
          <div className="mt-5 grid gap-2 rounded-xl bg-muted/40 p-3 sm:grid-cols-2 sm:gap-4 sm:px-4">
            {data?.assistantAccountName && (
              <p className="flex min-w-0 items-start gap-2.5 text-sm leading-6">
                <UserRound
                  size={16}
                  className="mt-1 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
                <span className="break-all">
                  {t("officialMcp.assistantAccount", {
                    name: data.assistantAccountName,
                  })}
                </span>
              </p>
            )}
            {data?.accountName && (
              <p className="flex min-w-0 items-start gap-2.5 text-sm leading-6">
                <ShieldCheck
                  size={16}
                  className="mt-1 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
                <span className="break-all">
                  {t("officialMcp.authorizedAccount", {
                    name: data.accountName,
                  })}
                </span>
              </p>
            )}
          </div>
        )}
        {data?.accountMismatch && (
          <p
            role="alert"
            className="mt-4 rounded-xl bg-amber-500/10 px-4 py-3 text-sm leading-relaxed text-amber-800 dark:text-amber-300"
          >
            {t("officialMcp.mismatch")}
          </p>
        )}
        {(error || status.isError || localError) && (
          <p
            role="alert"
            className="mt-4 rounded-xl bg-amber-500/10 px-4 py-3 text-sm leading-relaxed text-amber-800 dark:text-amber-300"
          >
            {t(
              `officialMcp.errors.${localError || (status.isError ? "local_error" : error)}`,
            )}
          </p>
        )}
        {connected && data?.scope === "local" ? (
          <div className="mt-4 flex items-start gap-2.5 text-sm leading-relaxed text-muted-foreground">
            <ArrowUpRight
              size={17}
              className="mt-0.5 shrink-0 text-blue-500"
              aria-hidden="true"
            />
            <p>{t("officialMcp.desktopReady")}</p>
          </div>
        ) : (
          !connected && (
            <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
              {t("officialMcp.steps")}
            </p>
          )
        )}

        <div className="mt-5 flex flex-wrap items-center gap-2">
          {data?.configured && (
            <Button
              variant="outline"
              className="gap-2"
              disabled={busy || status.isError || !data?.configPath}
              onClick={() =>
                data?.configPath &&
                void act(() => officialMcpApi.start("check", data.configPath!))
              }
            >
              <RefreshCw size={15} aria-hidden="true" />
              {t("officialMcp.check")}
            </Button>
          )}
          <Button
            variant={data?.configured ? "ghost" : "default"}
            disabled={
              busy || status.isLoading || status.isError || !data?.configPath
            }
            onClick={() =>
              data?.configPath &&
              void act(() => officialMcpApi.start("connect", data.configPath!))
            }
          >
            {t(
              data?.configured
                ? "officialMcp.reauthorize"
                : "officialMcp.connect",
            )}
          </Button>
          {data?.busy && (
            <Button
              variant="outline"
              disabled={pending}
              onClick={() => void act(officialMcpApi.cancel)}
            >
              {t("officialMcp.cancel")}
            </Button>
          )}
          <Button
            variant="ghost"
            className="gap-2 text-muted-foreground sm:ml-auto"
            disabled={pending}
            onClick={() => void act(officialMcpApi.manage)}
          >
            {t("officialMcp.manage")}
            <ExternalLink size={14} aria-hidden="true" />
          </Button>
        </div>
        {connected && (
          <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
            {t("officialMcp.verified", {
              time: new Date(data!.checkedAt! * 1000).toLocaleString(),
            })}
          </p>
        )}
      </div>
      <details className="group border-t border-border/60 bg-muted/20">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-3 text-xs text-muted-foreground transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:px-6 [&::-webkit-details-marker]:hidden">
          <span>
            {t(
              data?.configPath
                ? data.scope === "local"
                  ? "officialMcp.desktopTarget"
                  : "officialMcp.isolatedTarget"
                : "officialMcp.connectionDetails",
            )}
          </span>
          <ChevronDown
            size={15}
            className="shrink-0 transition-transform group-open:rotate-180"
            aria-hidden="true"
          />
        </summary>
        <div className="space-y-3 px-5 pb-4 text-xs leading-relaxed text-muted-foreground sm:px-6">
          <code className="block break-all">https://api.tu-zi.com/mcp</code>
          {data?.configPath && (
            <code className="block break-all">{data.configPath}</code>
          )}
          <p>{t("officialMcp.note")}</p>
        </div>
      </details>
    </section>
  );
}
