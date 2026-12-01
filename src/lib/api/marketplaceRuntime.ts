import { Channel, invoke } from "@tauri-apps/api/core";

export interface MarketplaceRuntime {
  ready: boolean;
  supported: boolean;
  version: string;
  command: string | null;
  argsPrefix: string[];
  envPath: string | null;
}
export interface RuntimeProgress {
  phase: "downloading" | "verifying" | "extracting" | "checking" | "ready";
  downloaded: number;
  total: number | null;
}
export interface SkillDependencyStatus {
  id: "python" | "python311" | "pillow" | "numpy" | "ffmpeg" | "ffprobe";
  available: boolean;
  path: string | null;
  detail: string;
}
export const marketplaceRuntimeApi = {
  checkSkill: (dependencies: SkillDependencyStatus["id"][]) =>
    invoke<SkillDependencyStatus[]>("check_skill_environment", {
      dependencies,
    }),
  status: () => invoke<MarketplaceRuntime>("marketplace_runtime_status"),
  install: (onProgress: (progress: RuntimeProgress) => void) => {
    const channel = new Channel<RuntimeProgress>();
    channel.onmessage = onProgress;
    return invoke<MarketplaceRuntime>("install_marketplace_runtime", {
      onProgress: channel,
    });
  },
};
