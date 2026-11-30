import { useState } from "react";
import type { CatalogEntry } from "@/config/marketplace";
import {
  skillEnvironment,
  skillEnvironmentInstructions,
} from "@/config/marketplace/skillEnvironments";
import {
  marketplaceRuntimeApi,
  type SkillDependencyStatus,
} from "@/lib/api/marketplaceRuntime";
import { Button } from "@/components/ui/button";
import { RuntimeInstaller } from "./RuntimeInstaller";

const names = {
  python: "Python 3.10+",
  python311: "Python 3.11+",
  pillow: "Pillow",
  numpy: "NumPy",
  ffmpeg: "FFmpeg",
  ffprobe: "ffprobe",
};
export function SkillEnvironmentPanel({
  entry,
  installed,
  disabled,
  onBusyChange,
}: {
  entry: CatalogEntry;
  installed: boolean;
  disabled: boolean;
  onBusyChange: (busy: boolean) => void;
}) {
  const profile = skillEnvironment(entry);
  const [results, setResults] = useState<SkillDependencyStatus[] | null>(null);
  const [checking, setChecking] = useState(false);
  const [notice, setNotice] = useState("");
  async function check() {
    setChecking(true);
    setNotice("");
    try {
      setResults(await marketplaceRuntimeApi.checkSkill(profile?.probes ?? []));
    } catch {
      setResults(null);
      setNotice("检查未完成，请重试；不会据此判定环境可用。");
    } finally {
      setChecking(false);
    }
  }
  async function copy() {
    try {
      const runtime = profile?.node
        ? await marketplaceRuntimeApi.status()
        : null;
      const paths: Record<string, string> = {};
      if (runtime?.ready && runtime.command) {
        paths.node = runtime.command;
        paths.npx = runtime.argsPrefix[0];
      }
      for (const row of results ?? [])
        if (
          row.available &&
          row.path &&
          ["python", "python311", "ffmpeg", "ffprobe"].includes(row.id)
        )
          paths[row.id === "python311" ? "python" : row.id] = row.path;
      await navigator.clipboard.writeText(
        skillEnvironmentInstructions(entry, paths),
      );
      setNotice("已复制环境准备指令，发送给目标 Agent 后按项目核对并执行。");
    } catch {
      setNotice("复制未完成，请重新检查运行环境后重试。");
    }
  }
  return (
    <section
      aria-label="Skill 环境准备"
      className="mt-3 space-y-3 rounded-xl border p-3"
    >
      <p className="text-sm font-medium">技能与运行环境</p>
      <p className="text-xs text-muted-foreground">
        技能文件：{installed ? "已安装" : "尚未安装"} ·
        项目依赖与实际执行：待验证
      </p>
      {profile?.node && (
        <RuntimeInstaller
          purpose="Skill"
          disabled={disabled}
          onBusyChange={onBusyChange}
          onReady={() =>
            setNotice(
              "Node 基础环境已就绪；请继续核对下方项目依赖，并复制准备指令给目标 Agent。",
            )
          }
        />
      )}
      {profile && profile.probes.length > 0 && (
        <>
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-sm font-medium">本机依赖检查</h4>
            <Button
              variant="outline"
              size="sm"
              disabled={disabled || checking}
              onClick={check}
            >
              {checking
                ? "正在检查…"
                : results
                  ? "重新检查环境"
                  : "检查运行环境"}
            </Button>
          </div>
          <ul className="space-y-2 text-sm">
            {profile.probes.map((id) => {
              const row = results?.find((item) => item.id === id);
              return (
                <li key={id}>
                  <span className="font-medium">{names[id]}</span>：
                  {row ? (row.available ? "本机可用" : "未检测到") : "未检查"}
                  {row && (
                    <p className="text-xs text-muted-foreground">
                      {row.detail}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
          <p className="text-xs text-muted-foreground">
            此按钮检查当前电脑，不自动安装 Python
            或媒体工具；缺失库应在项目虚拟环境中准备。
          </p>
        </>
      )}
      <div>
        <h4 className="text-sm font-medium">项目准备 · 待验证</h4>
        <ul className="mt-2 list-disc space-y-2 pl-5 text-xs text-muted-foreground">
          {(
            profile?.project ?? [
              "该技能没有统一可安装的本地环境；请按上方要求核对助手能力、任务资料及外部服务。",
            ]
          ).map((text) => (
            <li key={text}>{text}</li>
          ))}
        </ul>
      </div>
      <Button
        variant="outline"
        size="sm"
        disabled={disabled || checking}
        onClick={copy}
      >
        复制环境准备指令
      </Button>
      {notice && (
        <p aria-live="polite" className="text-xs text-muted-foreground">
          {notice}
        </p>
      )}
    </section>
  );
}
