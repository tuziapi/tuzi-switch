import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  marketplaceRuntimeApi,
  type MarketplaceRuntime,
  type RuntimeProgress,
} from "@/lib/api/marketplaceRuntime";

const labels: Record<RuntimeProgress["phase"], string> = {
  downloading: "正在下载运行环境",
  verifying: "正在校验下载文件",
  extracting: "正在安装运行环境",
  checking: "正在验证 Node.js、npm 和 npx",
  ready: "运行环境已就绪",
};
export function RuntimeInstaller({
  disabled,
  onBusyChange,
  onReady,
  purpose = "MCP",
}: {
  purpose?: "MCP" | "Skill";
  disabled: boolean;
  onBusyChange: (busy: boolean) => void;
  onReady: () => void;
}) {
  const [runtime, setRuntime] = useState<MarketplaceRuntime | null>(null);
  const [checking, setChecking] = useState(true);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<RuntimeProgress | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    marketplaceRuntimeApi
      .status()
      .then((result) => {
        if (active) setRuntime(result);
      })
      .catch(() => {
        if (active) setError("暂时无法检查运行环境，可点击安装后重新验证。");
      })
      .finally(() => {
        if (active) setChecking(false);
      });
    return () => {
      active = false;
    };
  }, []);
  async function install() {
    if (busy) return;
    setBusy(true);
    onBusyChange(true);
    setError("");
    try {
      const result = await marketplaceRuntimeApi.install(setProgress);
      if (!result.ready) throw new Error("not ready");
      setRuntime(result);
      onReady();
    } catch {
      // Native diagnostics never include provider secrets; keep UI errors actionable.
      setError(
        "安装未完成，请检查网络及磁盘空间，关闭正在使用该环境的工具后重试。原有工具配置保持不变。",
      );
      setProgress(null);
    } finally {
      setBusy(false);
      onBusyChange(false);
    }
  }
  const percent = progress?.total
    ? Math.min(100, Math.floor((progress.downloaded / progress.total) * 100))
    : null;
  return (
    <div className="mt-3 space-y-2 rounded-lg border bg-muted/30 p-3">
      <p className="text-sm font-medium">助手独立运行环境</p>
      <p className="text-xs text-muted-foreground">
        一键安装 Node.js 24、npm 和 npx，供{purpose}使用，无需修改系统环境。
      </p>
      <p role="status" className="text-sm">
        {busy && progress
          ? `${labels[progress.phase]}${progress.phase === "downloading" && percent !== null ? ` ${percent}%` : ""}`
          : checking
            ? "正在检查运行环境…"
            : runtime?.ready
              ? `Node 基础环境已就绪 · Node.js ${runtime.version}（npm/npx 已验证）`
              : runtime?.supported === false
                ? "当前系统或芯片暂不支持一键安装。"
                : "尚未安装可用的独立环境；已有合适的系统环境也可继续使用。"}
      </p>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {!runtime?.ready && (
        <Button
          size="sm"
          variant="outline"
          disabled={
            disabled || busy || checking || runtime?.supported === false
          }
          onClick={install}
        >
          {busy ? "正在安装…" : error ? "重试安装运行环境" : "一键安装运行环境"}
        </Button>
      )}
    </div>
  );
}
