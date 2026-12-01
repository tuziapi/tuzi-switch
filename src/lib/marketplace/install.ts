import type { CatalogEntry } from "@/config/marketplace";
import { mcpApi } from "@/lib/api/mcp";
import { skillsApi, type InstalledSkill } from "@/lib/api/skills";
import { promptsApi } from "@/lib/api/prompts";
import type { AppId } from "@/lib/api/types";
import type { McpServer } from "@/types";
import type { WorkspaceTool } from "@/config/workspace";
import { assertMarketplaceTarget } from "./targets";
import { marketplaceRuntimeApi } from "@/lib/api/marketplaceRuntime";
import { isWindows } from "@/lib/platform";

export const TEMPLATE_PREFIX = "market-template:";
export const isMarketplaceTemplate = (id: string) =>
  id.startsWith(TEMPLATE_PREFIX);
export function fillTemplate(content: string, values: Record<string, string>) {
  return content.replace(
    /\{\{([^{}]+)\}\}/g,
    (original, key: string) => values[key]?.trim() || original,
  );
}
export function findInstalledSkill(
  entry: CatalogEntry,
  skills: InstalledSkill[],
) {
  const spec = entry.skill;
  if (!spec) return undefined;
  const [owner, repo] = spec.repo.toLowerCase().split("/");
  return skills.find(
    (s) =>
      s.repoOwner?.toLowerCase() === owner &&
      s.repoName?.toLowerCase() === repo &&
      s.directory.toLowerCase() ===
        spec.directory.split("/").pop()?.toLowerCase(),
  );
}
export function findInstalledMcp(
  entry: CatalogEntry,
  servers: Record<string, McpServer>,
) {
  return Object.values(servers).find(
    (s) =>
      s.id === `market-${entry.id}` ||
      (entry.mcp &&
        Array.isArray(s.server.args) &&
        s.server.args.some(
          (arg: string) =>
            arg === entry.mcp!.package ||
            arg.startsWith(entry.mcp!.package + "@"),
        )),
  );
}
export function buildMcpServer(
  entry: CatalogEntry,
  app: WorkspaceTool,
  alias: string,
  inputs: Record<string, string>,
  windows = isWindows(),
): McpServer {
  assertMarketplaceTarget("mcp", app);
  const spec = entry.mcp;
  if (!spec) throw new Error("该条目不是 MCP");
  const env: Record<string, string> = {};
  for (const key of spec.env || []) {
    if (!inputs[key]?.trim()) throw new Error(`请填写 ${key}`);
    env[key] = inputs[key].trim();
  }
  const args = ["-y", `${spec.package}@${spec.version}`, ...(spec.args || [])];
  if (spec.directory) {
    const dir = inputs.directory?.trim();
    if (!dir || !(windows ? /^[A-Za-z]:[\\/]/.test(dir) : dir.startsWith("/")))
      throw new Error("请选择允许访问的绝对目录");
    // Windows cmd interprets metacharacters even in an argument array; reject them here.
    if (/[\r\n\0]/.test(dir) || (windows && /[&|<>^%!"]/.test(dir)))
      throw new Error("目录包含不支持的字符");
    args.push(dir);
  }
  return {
    id: `market-${entry.id}`,
    name: alias.trim() || entry.name,
    description: entry.description,
    homepage: entry.source,
    tags: entry.categories,
    apps: {
      claude: false,
      codex: false,
      gemini: false,
      opencode: false,
      openclaw: false,
      hermes: false,
      [app]: true,
    },
    server: {
      type: "stdio",
      command: windows ? "cmd" : "npx",
      args: windows ? ["/c", "npx", ...args] : args,
      ...(Object.keys(env).length ? { env } : {}),
    },
  };
}
export function satisfiesNodeMinimum(version: string, minimum: string) {
  const actual = /^v?(\d+)\.(\d+)\.(\d+)/.exec(version);
  const required = /^>=(\d+)(?:\.(\d+))?(?:\.(\d+))?$/.exec(minimum);
  if (!actual || !required) return false;
  for (let i = 1; i <= 3; i++) {
    const a = Number(actual[i]),
      b = Number(required[i] || 0);
    if (a !== b) return a > b;
  }
  return true;
}
export async function installCatalogEntry(
  entry: CatalogEntry,
  app: WorkspaceTool,
  alias: string,
  inputs: Record<string, string>,
  personalizedContent?: string,
): Promise<string> {
  assertMarketplaceTarget(entry.kind, app);
  if (entry.supportedTools && !entry.supportedTools.includes(app))
    throw new Error("该技能目前仅支持 Codex，请选择 Codex 安装");
  if (entry.mcp) {
    const server = buildMcpServer(entry, app, alias, inputs);
    if (findInstalledMcp(entry, await mcpApi.getAllServers()))
      throw new Error("已存在同来源 MCP，请在“我的”中配置目标工具，避免覆盖。");
    const runtime = await marketplaceRuntimeApi.status();
    if (runtime.ready) {
      if (
        !runtime.command ||
        !runtime.envPath ||
        !runtime.argsPrefix.length ||
        !satisfiesNodeMinimum(runtime.version, entry.mcp.node)
      ) {
        throw new Error("请安装符合条目要求的独立运行环境。");
      }
      // Execute Node directly, including on Windows: no cmd quoting and no dependency
      // on the target Agent inheriting the assistant's PATH.
      const args = isWindows()
        ? server.server.args!.slice(2)
        : server.server.args!;
      server.server.command = runtime.command;
      server.server.args = [...runtime.argsPrefix, ...args];
      server.server.env = { ...server.server.env, PATH: runtime.envPath };
    } else {
      if (!(await mcpApi.validateCommand("npx")))
        throw new Error(
          "未找到 npx，请点击上方“一键安装运行环境”，完成后再确认安装 MCP。",
        );
      let version: string;
      try {
        version = await mcpApi.nodeVersion();
      } catch {
        throw new Error("请安装可用的 Node.js，或点击上方“一键安装运行环境”。");
      }
      if (!satisfiesNodeMinimum(version, entry.mcp.node))
        throw new Error(
          `请安装 Node.js ${entry.mcp.node}；当前版本 ${version}。可点击上方“一键安装运行环境”。`,
        );
    }
    await mcpApi.upsertUnifiedServer(server);
    return "配置已写入；请重启或刷新目标工具，并完成授权与实际调用验证。";
  }
  if (entry.skill) {
    const spec = entry.skill;
    const existing = findInstalledSkill(entry, await skillsApi.getInstalled());
    const [repoOwner, repoName] = spec.repo.split("/");
    await skillsApi.installUnified(
      {
        key: `${spec.directory.split("/").pop()}:${repoOwner.toLowerCase()}:${repoName.toLowerCase()}`,
        name: existing?.name || alias.trim() || entry.name,
        description: entry.description,
        directory: spec.directory,
        repoOwner,
        repoName,
        repoBranch: spec.revision,
        readmeUrl: entry.source,
      },
      app as AppId,
    );
    if (existing) return "已为目标工具启用现有技能；保留原版本与别名。";
    return "技能文件已安装；刷新目标工具后按示例使用，任务效果需由目标模型验证。";
  }
  if (entry.prompt) {
    const id = TEMPLATE_PREFIX + entry.id;
    if ((await promptsApi.getPrompts(app as AppId))[id])
      throw new Error("模板已添加，请在“我的”中使用或编辑。");
    const now = Math.floor(Date.now() / 1000);
    await promptsApi.upsertPrompt(app as AppId, id, {
      id,
      name: alias.trim() || entry.name,
      description: entry.description,
      content:
        entry.prompt.purpose === "personalization"
          ? validatePersonalizationContent(
              personalizedContent ?? entry.prompt.content,
            )
          : entry.prompt.content,
      enabled: false,
      createdAt: now,
      updatedAt: now,
    });
    return "已添加到我的模板；填写资料后复制使用。现有工具规则保持不变。";
  }
  throw new Error("缺少安装配置");
}

export const RULE_DRAFT_PREFIX = "market-rule:";
export function validatePersonalizationContent(content: string) {
  if (!content.trim()) throw new Error("请填写个性化指令正文");
  if (/\{\{[^{}]+\}\}/.test(content))
    throw new Error("请填写正文中尚未替换的变量");
  return content.trim();
}
// A separate disabled record leaves the current rules and source template untouched.
// Existing drafts are edited through My Prompts instead of silently overwritten.
export async function savePersonalizationDraft(
  entry: CatalogEntry,
  app: WorkspaceTool,
  alias: string,
  content: string,
): Promise<void> {
  if (entry.prompt?.purpose !== "personalization")
    throw new Error("只能将个性化指令保存为规则草稿");
  assertMarketplaceTarget("prompt", app);
  const validated = validatePersonalizationContent(content);
  const id = RULE_DRAFT_PREFIX + entry.id;
  if ((await promptsApi.getPrompts(app as AppId))[id])
    throw new Error("规则草稿已存在，请到“我的提示词”编辑或启用");
  const now = Math.floor(Date.now() / 1000);
  await promptsApi.upsertPrompt(app as AppId, id, {
    id,
    name: alias.trim() || entry.name,
    description: `个性化规则草稿 · ${entry.description}`,
    content: validated,
    enabled: false,
    createdAt: now,
    updatedAt: now,
  });
}

// Toggle the existing record through the transactional native API. Never rebuild
// its config from the catalog: that would discard user keys, args and aliases.
export async function enableCatalogMcp(
  entry: CatalogEntry,
  app: WorkspaceTool,
) {
  assertMarketplaceTarget("mcp", app);
  const existing = findInstalledMcp(entry, await mcpApi.getAllServers());
  if (!existing)
    throw new Error("已存在同来源 MCP 的状态已变化，请重新打开详情后重试。");
  if (!existing.apps[app]) await mcpApi.toggleApp(existing.id, app, true);
  return "已为目标 Agent 启用现有 MCP；原有密钥、参数、别名及其他 Agent 配置均保留。请刷新目标 Agent 后使用。";
}
