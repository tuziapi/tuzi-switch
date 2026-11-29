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
export const marketplaceRuntimeApi = {
  status: () => invoke<MarketplaceRuntime>("marketplace_runtime_status"),
  install: (onProgress: (progress: RuntimeProgress) => void) => {
    const channel = new Channel<RuntimeProgress>();
    channel.onmessage = onProgress;
    return invoke<MarketplaceRuntime>("install_marketplace_runtime", {
      onProgress: channel,
    });
  },
};
