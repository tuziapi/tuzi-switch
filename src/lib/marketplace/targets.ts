import type { MarketplaceKind } from "@/config/marketplace";
import { WORKSPACE_SUPPORT, type WorkspaceTool } from "@/config/workspace";

// Reuse the same capability boundaries as the existing tool workspace.
export function marketplaceTargets(kind: MarketplaceKind): WorkspaceTool[] {
  return WORKSPACE_SUPPORT[
    kind === "skill" ? "skills" : kind === "prompt" ? "prompts" : "mcp"
  ];
}
export function assertMarketplaceTarget(
  kind: MarketplaceKind,
  target: WorkspaceTool,
) {
  if (!marketplaceTargets(kind).includes(target)) {
    throw new Error("所选 Agent 暂不支持此类资源的本地配置");
  }
}
