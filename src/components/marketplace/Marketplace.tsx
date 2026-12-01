import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Search,
  ArrowUpRight,
  Download,
  Check,
  Sparkles,
  X,
  Copy,
  Loader2,
  Package,
  Film,
  Presentation,
  ShoppingBag,
  Palette,
  ChartNoAxesCombined,
  FileText,
  Code2,
  Megaphone,
  Workflow,
  SlidersHorizontal,
} from "lucide-react";
import { toast } from "sonner";
import {
  marketplaceCatalog,
  categories,
  videoUseCases,
  videoExecutionLabels,
  type CatalogEntry,
  type MarketplaceKind,
} from "@/config/marketplace";
import { SkillEnvironmentPanel } from "./SkillEnvironmentPanel";
import { RuntimeInstaller } from "./RuntimeInstaller";
import { PersonalizationEditor } from "./PersonalizationEditor";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogHeader,
  DialogFooter,
} from "@/components/ui/dialog";
import { mcpApi } from "@/lib/api/mcp";
import { skillsApi } from "@/lib/api/skills";
import { promptsApi } from "@/lib/api/prompts";
import { settingsApi } from "@/lib/api/settings";
import { APP_ICON_MAP } from "@/config/appConfig";
import { WORKSPACE_TOOL_NAMES, type WorkspaceTool } from "@/config/workspace";
import { marketplaceTargets } from "@/lib/marketplace/targets";
import type { AppId } from "@/lib/api/types";
import {
  findInstalledMcp,
  findInstalledSkill,
  installCatalogEntry,
  enableCatalogMcp,
  TEMPLATE_PREFIX,
  fillTemplate,
  savePersonalizationDraft,
  RULE_DRAFT_PREFIX,
} from "@/lib/marketplace/install";

const titles = { mcp: "MCP 广场", skill: "Skills 广场", prompt: "提示词广场" };
const categoryIcons = {
  video: Film,
  slides: Presentation,
  ecommerce: ShoppingBag,
  design: Palette,
  finance: ChartNoAxesCombined,
  office: FileText,
  development: Code2,
  marketing: Megaphone,
  automation: Workflow,
  research: Search,
};
const verificationLabels = {
  source: "来源已核对",
  package: "文件已核对",
  protocol: "协议检查通过",
  template: "原创模板",
};
export function MarketplaceTabs({
  kind,
  active,
  onChange,
}: {
  kind: MarketplaceKind;
  active: boolean;
  onChange: (active: boolean) => void;
}) {
  const [headerTarget, setHeaderTarget] = useState<HTMLElement | null>(null);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const media = window.matchMedia("(min-width: 1200px)");
    const update = () =>
      setHeaderTarget(
        media.matches
          ? document.getElementById("marketplace-header-tabs")
          : null,
      );
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  const tabs = (
    <div
      className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-border bg-muted/60 p-1 shadow-sm"
      style={{ WebkitAppRegion: "no-drag" } as React.CSSProperties}
      aria-label={`${titles[kind]}导航`}
    >
      <Button
        variant="ghost"
        size="sm"
        className={`h-[34px] min-w-[128px] rounded-lg px-5 text-[15px] transition-colors ${!active ? "bg-background font-semibold text-foreground shadow-sm ring-1 ring-border/60 hover:bg-background" : "text-muted-foreground hover:text-foreground"}`}
        aria-pressed={!active}
        onClick={() => onChange(false)}
      >
        我的{kind === "skill" ? " Skills" : kind === "mcp" ? " MCP" : "提示词"}
      </Button>
      <Button
        variant="ghost"
        size="sm"
        className={`h-[34px] min-w-[128px] rounded-lg px-5 text-[15px] transition-colors ${active ? "bg-background font-semibold text-primary shadow-sm ring-1 ring-border/60 hover:bg-background" : "text-muted-foreground hover:text-foreground"}`}
        aria-pressed={active}
        onClick={() => onChange(true)}
      >
        <Sparkles size={17} className="mr-2" />
        {titles[kind]}
      </Button>
    </div>
  );
  return headerTarget ? (
    createPortal(tabs, headerTarget)
  ) : (
    <div className="mb-4 flex shrink-0 justify-end">{tabs}</div>
  );
}

export function Marketplace({
  kind,
  currentApp = "codex",
}: {
  kind: MarketplaceKind;
  currentApp?: AppId;
}) {
  const client = useQueryClient();
  const opener = useRef<HTMLButtonElement | null>(null);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("all");
  const [videoUseCase, setVideoUseCase] = useState("all");
  const [promptPurpose, setPromptPurpose] = useState("all");
  const [personalizedContent, setPersonalizedContent] = useState("");
  const [simpleOnly, setSimpleOnly] = useState(false);
  const [selected, setSelected] = useState<CatalogEntry | null>(null);
  const targets = marketplaceTargets(kind).filter(
    (app) => !selected?.supportedTools || selected.supportedTools.includes(app),
  );
  const [target, setTarget] = useState<WorkspaceTool>(
    targets.includes(currentApp) ? currentApp : targets[0],
  );
  const [alias, setAlias] = useState("");
  const [inputs, setInputs] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const mcp = useQuery({
    queryKey: ["mcp", "all"],
    queryFn: mcpApi.getAllServers,
    enabled: kind === "mcp",
  });
  const skills = useQuery({
    queryKey: ["skills", "installed"],
    queryFn: skillsApi.getInstalled,
    enabled: kind === "skill",
  });
  const prompts = useQuery({
    queryKey: ["marketplace", "prompts", target],
    queryFn: () => promptsApi.getPrompts(target as AppId),
    enabled: kind === "prompt",
  });
  const status = kind === "mcp" ? mcp : kind === "skill" ? skills : prompts;
  const entries = marketplaceCatalog
    .filter((e) => e.kind === kind)
    .sort((a, b) => Number(Boolean(b.featured)) - Number(Boolean(a.featured)));
  const query = search.trim().toLowerCase();
  const filtered = entries.filter(
    (e) =>
      (category === "all" ||
        e.categories.includes(category as keyof typeof categories)) &&
      (kind !== "skill" ||
        category !== "video" ||
        videoUseCase === "all" ||
        e.video?.useCases.includes(
          videoUseCase as keyof typeof videoUseCases,
        )) &&
      (kind !== "prompt" ||
        promptPurpose === "all" ||
        e.prompt?.purpose === promptPurpose) &&
      (!simpleOnly || !e.mcp?.env?.length) &&
      (!query ||
        [
          e.name,
          e.originalName,
          e.description,
          e.author,
          ...e.categories.map((c) => categories[c]),
          ...(e.video?.useCases.map((c) => videoUseCases[c]) || []),
        ]
          .join(" ")
          .toLowerCase()
          .includes(query)),
  );
  const availableCategories = Object.entries(categories).filter(([id]) =>
    entries.some((e) => e.categories.includes(id as keyof typeof categories)),
  );
  function installed(e: CatalogEntry) {
    if (kind === "mcp") return !!findInstalledMcp(e, mcp.data || {});
    if (kind === "skill") return !!findInstalledSkill(e, skills.data || []);
    return !!prompts.data?.[TEMPLATE_PREFIX + e.id];
  }
  function enabledHere(e: CatalogEntry) {
    if (e.skill)
      return !!findInstalledSkill(e, skills.data || [])?.apps[target as AppId];
    if (e.mcp) return !!findInstalledMcp(e, mcp.data || {})?.apps[target];
    return installed(e);
  }
  function open(entry: CatalogEntry) {
    setSelected(entry);
    if (entry.supportedTools && !entry.supportedTools.includes(target))
      setTarget(entry.supportedTools[0]);
    setPersonalizedContent(
      prompts.data?.[TEMPLATE_PREFIX + entry.id]?.content ??
        entry.prompt?.content ??
        "",
    );
    setAlias(
      findInstalledSkill(entry, skills.data || [])?.name ||
        findInstalledMcp(entry, mcp.data || {})?.name ||
        prompts.data?.[TEMPLATE_PREFIX + entry.id]?.name ||
        entry.name,
    );
    setInputs({});
    setMessage("");
    setError("");
  }
  async function install(asDraft = false) {
    if (!selected || pending) return;
    setPending(true);
    setError("");
    setMessage("");
    try {
      const result = asDraft
        ? await savePersonalizationDraft(
            selected,
            target,
            alias,
            personalizedContent,
          ).then(
            () =>
              "已保存为未启用的规则草稿。请到“我的提示词”审阅后启用；启用会替换该工具当前规则，请先检查并合并原有内容。",
          )
        : selected.mcp && configured
          ? await enableCatalogMcp(selected, target)
          : await installCatalogEntry(
              selected,
              target,
              alias,
              inputs,
              personalizedContent,
            );
      if (kind === "mcp") setInputs({});
      setMessage(`${WORKSPACE_TOOL_NAMES[target]}：${result}`);
      if (kind === "prompt")
        window.dispatchEvent(
          new CustomEvent("prompt-imported", { detail: { app: target } }),
        );
    } catch (cause) {
      const detail = cause instanceof Error ? cause.message : "";
      // Never display native command errors that may contain a credential or config payload.
      setError(
        /^(请填写|请选择|请安装|目录包含|未找到 npx|已存在同来源|模板已添加|规则草稿已存在|所选 Agent)/.test(
          detail,
        )
          ? detail
          : "未完成安装。请检查网络、运行环境和同名配置；可重试，或回到“我的”检查当前状态。",
      );
    } finally {
      await Promise.all([
        client.invalidateQueries({ queryKey: ["mcp", "all"] }),
        client.invalidateQueries({ queryKey: ["skills", "installed"] }),
        client.invalidateQueries({ queryKey: ["marketplace", "prompts"] }),
      ]);
      setPending(false);
    }
  }
  const personal = selected?.prompt?.purpose === "personalization";
  const draftExists = selected
    ? !!prompts.data?.[RULE_DRAFT_PREFIX + selected.id]
    : false;
  const invalidPersonal =
    personal &&
    (!personalizedContent.trim() || /\{\{[^{}]+\}\}/.test(personalizedContent));
  const configured = selected ? installed(selected) : false;
  const enabled = selected ? enabledHere(selected) : false;
  const usageInstruction = selected?.skill
    ? `请使用 ${selected.skill.directory.split("/").pop()} 技能完成以下任务。先检查所需环境和素材，缺少信息时先向我确认。\n\n${selected.example}`
    : selected?.example || "";
  const missingInputs = selected?.mcp
    ? [
        ...(selected.mcp.env || []),
        ...(selected.mcp.directory ? ["directory"] : []),
      ].filter((key) => !inputs[key]?.trim())
    : [];
  const missingInput = missingInputs.length > 0;
  const installBlockReason = status.isPending
    ? "正在检查已有配置…"
    : status.isError
      ? "无法检查已有配置，请先重试加载。"
      : !configured && missingInput
        ? `请先填写 ${missingInputs.map((key) => (key === "directory" ? "允许访问的目录" : key)).join("、")}`
        : "";
  return (
    <div
      className="min-h-0 flex-1 overflow-y-auto pb-16"
      data-testid="marketplace"
    >
      <section className="relative mb-5 overflow-hidden rounded-2xl border border-border bg-gradient-to-br from-orange-500/10 via-background to-amber-500/5 p-6">
        <div className="mb-2 flex items-center gap-2 text-xs font-medium tracking-wide text-orange-700 dark:text-orange-300">
          <Sparkles size={14} />
          精选工具与工作方法
        </div>
        <h2 className="text-2xl font-semibold tracking-tight">
          {titles[kind]}
        </h2>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
          {kind === "mcp"
            ? "为助手连接外部能力。选好工具、查看要求，再完成配置。"
            : kind === "skill"
              ? "从商品运营到视频、PPT 与金融研究，把成熟工作方法交给你的助手。"
              : "设置长期个性化偏好，或选择一次性任务模板。先看完整正文，再编辑、复制或保存。"}
        </p>
        <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-xs text-muted-foreground">
          <span>{entries.length} 项精选</span>
          <span>{availableCategories.length} 类场景</span>
          <span>来源与验证范围可查看</span>
          <span>
            当前{kind === "prompt" ? "保存" : "配置"}目标：
            {WORKSPACE_TOOL_NAMES[target]} · 详情中可切换
          </span>
        </div>
      </section>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="relative min-w-48 flex-1">
          <Search
            size={16}
            className="absolute left-3 top-3 text-muted-foreground"
          />
          <Input
            aria-label="搜索广场"
            className="pl-9"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="搜索名称、用途或作者…"
          />
        </div>
        {kind === "mcp" && (
          <Button
            variant={simpleOnly ? "secondary" : "outline"}
            size="sm"
            aria-pressed={simpleOnly}
            onClick={() => setSimpleOnly(!simpleOnly)}
          >
            <SlidersHorizontal size={14} className="mr-2" />
            无需 API Key
          </Button>
        )}
        <span className="text-xs text-muted-foreground">
          {filtered.length} 个结果
        </span>
      </div>
      <div className="mb-5 flex flex-wrap gap-2" aria-label="场景分类">
        {[["all", "全部"], ...availableCategories].map(([id, label]) => (
          <button
            key={id}
            aria-pressed={category === id}
            className={`rounded-full border px-3 py-1.5 text-xs transition-colors ${category === id ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background text-muted-foreground hover:bg-muted"}`}
            onClick={() => {
              setCategory(id);
              setVideoUseCase("all");
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {kind === "skill" && category === "video" && (
        <section
          className="mb-5 rounded-xl border border-border bg-muted/30 p-4"
          aria-label="视频用途"
        >
          <p className="mb-3 text-sm text-muted-foreground">
            按制作目标选择。技能文件安装后，本地渲染环境或外部模型服务仍需按条目要求配置。
          </p>
          <div className="flex flex-wrap gap-2">
            {[["all", "全部视频"], ...Object.entries(videoUseCases)].map(
              ([id, label]) => (
                <Button
                  key={id}
                  size="sm"
                  variant={videoUseCase === id ? "secondary" : "ghost"}
                  aria-pressed={videoUseCase === id}
                  onClick={() => setVideoUseCase(id)}
                >
                  {label}
                </Button>
              ),
            )}
          </div>
        </section>
      )}
      {kind === "prompt" && (
        <section
          aria-label="提示词用途"
          className="mb-5 rounded-xl border border-border bg-muted/20 p-4"
        >
          <div className="flex flex-wrap gap-2">
            {[
              ["all", "全部提示词"],
              ["personalization", "个性化指令"],
              ["task", "任务模板"],
            ].map(([id, label]) => (
              <Button
                key={id}
                size="sm"
                variant={promptPurpose === id ? "secondary" : "ghost"}
                aria-pressed={promptPurpose === id}
                onClick={() => setPromptPurpose(id)}
              >
                {label}
              </Button>
            ))}
          </div>
          <p className="mt-3 text-xs leading-5 text-muted-foreground">
            个性化指令适合长期的表达与协作偏好；任务模板用于单次工作。先选一个基础预设，避免把互相冲突的要求全部叠加。
          </p>
        </section>
      )}
      {status.isError && (
        <div role="alert" className="mb-4 rounded-xl border p-3 text-sm">
          暂时无法读取安装状态。
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void status.refetch()}
          >
            重试
          </Button>
        </div>
      )}
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed p-12 text-center text-muted-foreground">
          没有匹配内容，请换一个关键词或分类。
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((entry) => {
            const Icon = categoryIcons[entry.categories[0]] || Package;
            return (
              <article
                key={entry.id}
                className="group relative flex min-w-0 cursor-pointer flex-col rounded-2xl border border-border bg-card p-5 transition-all hover:-translate-y-0.5 hover:border-orange-400/60 hover:shadow-md focus-within:ring-2 focus-within:ring-orange-500"
                onClick={(event) => {
                  opener.current = event.currentTarget.querySelector("button");
                  open(entry);
                }}
              >
                <button
                  type="button"
                  className="absolute inset-0 z-10 rounded-2xl focus:outline-none"
                  aria-label={`查看 ${entry.name} 详情`}
                  aria-haspopup="dialog"
                />
                <div className="mb-4 flex items-start justify-between gap-2">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-orange-500/10 text-orange-600 dark:text-orange-300">
                    <Icon size={21} />
                  </div>
                  <span className="rounded-md bg-muted px-2 py-1 text-[11px] text-muted-foreground">
                    {verificationLabels[entry.verification]}
                  </span>
                </div>
                <h3
                  aria-label={entry.name}
                  className="flex items-center gap-2 font-semibold leading-6"
                >
                  {entry.name}
                  {entry.featured && (
                    <span className="shrink-0 rounded bg-orange-500/10 px-2 py-0.5 text-xs font-medium text-orange-700 dark:text-orange-300">
                      推荐
                    </span>
                  )}
                </h3>
                <p
                  className="mt-1 truncate text-xs text-muted-foreground"
                  title={entry.originalName}
                >
                  {entry.author} · {entry.originalName}
                </p>
                <p className="mb-4 mt-3 text-sm leading-6 text-muted-foreground">
                  {entry.description}
                </p>
                <div className="mb-4 rounded-lg bg-muted/40 px-3 py-2 text-xs leading-5 text-muted-foreground">
                  <span className="font-medium text-foreground">
                    试试这样说
                  </span>
                  <p className="mt-1 line-clamp-2">{entry.example}</p>
                </div>
                {entry.prompt && (
                  <p className="mb-3 text-xs font-medium text-orange-700 dark:text-orange-300">
                    {entry.prompt.purpose === "personalization"
                      ? "长期偏好 · 可放入自定义指令"
                      : "单次任务 · 填资料后使用"}
                  </p>
                )}
                {entry.video && (
                  <p className="mb-3 text-xs font-medium text-orange-700 dark:text-orange-300">
                    {videoExecutionLabels[entry.video.execution]}
                  </p>
                )}
                <div className="mb-4 mt-auto flex flex-wrap gap-1.5">
                  {entry.categories.map((c) => (
                    <span
                      key={c}
                      className="rounded bg-muted/70 px-2 py-1 text-[11px] text-muted-foreground"
                    >
                      {categories[c]}
                    </span>
                  ))}
                  {entry.mcp?.env?.length ? (
                    <span className="rounded bg-amber-500/10 px-2 py-1 text-[11px] text-amber-700 dark:text-amber-300">
                      需 API Key
                    </span>
                  ) : null}
                </div>
                <div className="flex items-center justify-between gap-2 border-t border-border pt-3">
                  <span className="text-xs text-muted-foreground">
                    {installed(entry) ? (
                      <span className="flex items-center gap-1">
                        <Check size={13} />
                        {enabledHere(entry)
                          ? kind === "prompt"
                            ? "已保存模板"
                            : "已在此工具启用"
                          : "已添加 · 此工具未启用"}
                      </span>
                    ) : kind === "prompt" ? (
                      entry.prompt?.purpose === "personalization" ? (
                        "可直接复制 · 支持编辑"
                      ) : (
                        "填资料 · 复制使用"
                      )
                    ) : (
                      "查看环境要求"
                    )}
                  </span>
                  <span className="inline-flex items-center rounded-lg bg-orange-500/10 px-3 py-2 text-xs font-medium text-orange-700 dark:text-orange-300">
                    查看详情
                    <ArrowUpRight size={14} className="ml-1" />
                  </span>
                </div>
              </article>
            );
          })}
        </div>
      )}
      <Dialog
        open={!!selected}
        onOpenChange={(value) => {
          if (!value && !pending) {
            setSelected(null);
            setInputs({});
          }
        }}
      >
        {selected && (
          <DialogContent
            className="w-[calc(100%-2rem)] max-w-[920px] rounded-2xl sm:rounded-2xl"
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              opener.current?.focus();
            }}
            onEscapeKeyDown={(event) => {
              if (pending) event.preventDefault();
            }}
          >
            <DialogHeader className="space-y-1 px-5 py-4 text-left sm:px-6">
              <div className="flex items-center justify-between gap-4">
                <DialogTitle className="text-xl leading-8">
                  {selected.name}
                </DialogTitle>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="关闭详情"
                  disabled={pending}
                  onClick={() => {
                    setSelected(null);
                    setInputs({});
                  }}
                >
                  <X size={18} />
                </Button>
              </div>
              <p className="text-xs font-medium text-primary">
                {personal
                  ? "个性化指令 · 跨助手复制使用"
                  : kind === "prompt"
                    ? "任务模板 · 跨助手复制使用"
                    : `${titles[kind]} · ${selected.supportedTools?.length === 1 ? "Codex 专用" : "多 Agent 配置"}`}
              </p>
              <DialogDescription className="pr-8 text-sm leading-6">
                {selected.description}
              </DialogDescription>
            </DialogHeader>
            <div className="min-h-0 overflow-y-auto text-sm">
              <div className="grid items-start md:grid-cols-[minmax(0,1fr)_260px]">
                <div className="min-w-0 space-y-5 p-5 sm:p-6">
                  {personal && (
                    <PersonalizationEditor
                      content={personalizedContent}
                      onChange={setPersonalizedContent}
                      disabled={pending}
                    />
                  )}
                  {selected.video && (
                    <p className="text-sm font-medium">
                      {videoExecutionLabels[selected.video.execution]}
                    </p>
                  )}
                  {!personal && (
                    <div className="rounded-lg bg-muted/40 px-3 py-2.5 text-xs leading-5 text-muted-foreground">
                      {kind === "prompt"
                        ? "填写资料 → 复制提示词 → 粘贴到助手对话，也可保存为模板。"
                        : `安装到 ${APP_ICON_MAP[target].label} → 重新打开工具 → 发送下方指令。`}
                      {configured && !enabled && kind === "mcp" && (
                        <p className="mt-1 font-medium text-foreground">
                          此 MCP 已添加，可直接为 {WORKSPACE_TOOL_NAMES[target]}{" "}
                          启用，保留现有配置。
                        </p>
                      )}
                    </div>
                  )}
                  {!personal && (
                    <>
                      <div>
                        <h4 className="mb-2 font-medium">使用前准备</h4>
                        <ul className="list-disc space-y-2 pl-5 text-muted-foreground">
                          {selected.requirements.map((r) => (
                            <li key={r}>{r}</li>
                          ))}
                        </ul>
                        {selected.skill && (
                          <SkillEnvironmentPanel
                            key={selected.id}
                            entry={selected}
                            installed={configured}
                            disabled={pending}
                            onBusyChange={setPending}
                          />
                        )}
                        {selected.mcp && (
                          <RuntimeInstaller
                            key={selected.id}
                            disabled={pending}
                            onBusyChange={setPending}
                            onReady={() => {
                              setError("");
                              setMessage(
                                "Node.js、npm 和 npx 已安装并验证；MCP 的必填配置需单独填写。",
                              );
                            }}
                          />
                        )}
                      </div>
                    </>
                  )}
                  {personal ? (
                    <details className="group rounded-lg border border-border/60 px-3 py-2.5">
                      <summary className="cursor-pointer text-xs font-medium text-muted-foreground">
                        适用建议与试用示例
                      </summary>
                      <div className="mt-3 space-y-4">
                        <div>
                          <h4 className="mb-2 font-medium">
                            适合谁 / 如何选择
                          </h4>
                          <ul className="list-disc space-y-2 pl-5 text-muted-foreground">
                            {selected.requirements.map((r) => (
                              <li key={r}>{r}</li>
                            ))}
                          </ul>
                        </div>
                        <div className="space-y-2">
                          <h4 className="font-medium">保存后，试着问一句</h4>
                          <p className="rounded-lg bg-muted/40 p-3 leading-6 text-muted-foreground">
                            {usageInstruction}
                          </p>
                          <p className="text-xs leading-6 text-muted-foreground">
                            检查回答：{selected.prompt?.testCriteria}
                            （这是自测建议，不是已通过的模型测试。）
                          </p>
                        </div>
                      </div>
                    </details>
                  ) : (
                    <div>
                      <div className="mb-2 flex items-center justify-between gap-3">
                        <h4 className="font-medium">
                          {kind === "prompt" ? "适用任务" : "发送给助手的指令"}
                        </h4>
                        {kind !== "prompt" && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              void navigator.clipboard
                                .writeText(usageInstruction)
                                .then(() =>
                                  toast.success(
                                    "使用指令已复制，请粘贴到目标工具的新对话",
                                  ),
                                )
                                .catch(() =>
                                  toast.error("复制失败，请手动选取下方指令"),
                                )
                            }
                          >
                            <Copy size={14} className="mr-2" />
                            复制使用指令
                          </Button>
                        )}
                      </div>
                      <p className="rounded-lg border border-border p-3 leading-6 text-muted-foreground">
                        {usageInstruction}
                      </p>
                    </div>
                  )}
                  {selected.prompt && !personal && (
                    <>
                      <TemplateFields
                        content={selected.prompt.content}
                        values={inputs}
                        onChange={setInputs}
                      />
                      <Button
                        variant="outline"
                        onClick={() =>
                          void navigator.clipboard
                            .writeText(
                              fillTemplate(selected.prompt!.content, inputs),
                            )
                            .then(() => toast.success("提示词已复制"))
                            .catch(() =>
                              toast.error("复制失败，请手动选取内容"),
                            )
                        }
                      >
                        <Copy size={14} className="mr-2" />
                        复制填写后的提示词
                      </Button>
                    </>
                  )}
                  <details className="rounded-lg border border-border/60 px-3 py-2.5">
                    <summary className="cursor-pointer text-xs font-medium text-muted-foreground">
                      来源与验证记录
                    </summary>
                    <div className="mt-3 space-y-3">
                      {selected.source && (
                        <div className="flex flex-wrap items-center gap-3">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() =>
                              void settingsApi
                                .openExternal(selected.source)
                                .catch(() => toast.error("无法打开来源页面"))
                            }
                          >
                            查看作者原文
                            <ArrowUpRight size={13} className="ml-1" />
                          </Button>
                          <span className="text-xs text-muted-foreground">
                            {selected.license}
                          </span>
                        </div>
                      )}
                      {!!selected.references?.length && (
                        <section className="space-y-3" aria-label="参考来源">
                          <h4 className="font-medium">
                            {kind === "prompt"
                              ? "参考来源 · 正文由兔子助手独立编写"
                              : "官方资料与配置入口"}
                          </h4>
                          {selected.references.map((reference) => (
                            <div
                              key={reference.url}
                              className="rounded-lg border p-3"
                            >
                              <Button
                                variant="link"
                                className="h-auto whitespace-normal p-0 text-left"
                                onClick={() =>
                                  void settingsApi
                                    .openExternal(reference.url)
                                    .catch(() =>
                                      toast.error("无法打开来源页面"),
                                    )
                                }
                              >
                                {reference.title}
                                <ArrowUpRight
                                  size={13}
                                  className="ml-1 shrink-0"
                                />
                              </Button>
                              <p className="mt-1 text-xs leading-5 text-muted-foreground">
                                {reference.note}
                              </p>
                            </div>
                          ))}
                        </section>
                      )}

                      <p className="font-medium">
                        {verificationLabels[selected.verification]} ·{" "}
                        {selected.checkedAt}
                      </p>
                      <p className="mt-2 leading-6 text-muted-foreground">
                        {selected.verificationNote}
                      </p>
                      <p className="mt-2 break-all text-xs text-muted-foreground">
                        {selected.mcp
                          ? `版本 ${selected.mcp.version}`
                          : selected.skill
                            ? `固定提交 ${selected.skill.revision.slice(0, 12)}`
                            : selected.license}
                      </p>
                    </div>
                  </details>
                </div>
                <aside
                  className="space-y-5 border-t border-border bg-muted/25 p-5 md:sticky md:top-0 md:border-l md:border-t-0 sm:p-6"
                  aria-label="使用设置"
                >
                  <div>
                    <h4 className="font-semibold">
                      {kind === "prompt" ? "保存与复用" : "安装设置"}
                    </h4>
                    <p className="mt-2 text-xs leading-5 text-muted-foreground">
                      {kind === "prompt"
                        ? "复制可用于其他助手；保存则归入所选 Agent 的“我的提示词”。"
                        : "选择已适配的 Agent，安装后刷新目标工具。"}
                    </p>
                  </div>
                  <div className="space-y-4">
                    <label className="block space-y-2">
                      <span>
                        {kind === "prompt" ? "保存到 Agent" : "安装到 Agent"}
                      </span>
                      <select
                        aria-label="目标工具"
                        className="h-10 w-full rounded-md border border-input bg-background px-3"
                        disabled={pending}
                        value={target}
                        onChange={(e) => {
                          setTarget(e.target.value as WorkspaceTool);
                          setError("");
                          setMessage("");
                        }}
                      >
                        {targets.map((id) => (
                          <option key={id} value={id}>
                            {WORKSPACE_TOOL_NAMES[id]}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block space-y-2">
                      <span>显示名称 / 别名</span>
                      <Input
                        aria-label="显示名称 / 别名"
                        maxLength={80}
                        disabled={pending || configured}
                        value={
                          kind === "prompt" && configured
                            ? prompts.data?.[TEMPLATE_PREFIX + selected.id]
                                ?.name || alias
                            : alias
                        }
                        onChange={(e) => setAlias(e.target.value)}
                      />
                    </label>
                  </div>
                  {!!selected.mcp?.env?.length &&
                    selected.mcp.env.map((key) => (
                      <div key={key} className="space-y-2">
                        <span>
                          {key}
                          {!configured && (
                            <span
                              aria-hidden="true"
                              className="ml-2 text-xs text-muted-foreground"
                            >
                              必填
                            </span>
                          )}
                        </span>
                        <Input
                          type="password"
                          autoComplete="off"
                          spellCheck={false}
                          aria-label={key}
                          aria-required={!configured}
                          aria-describedby={
                            !configured
                              ? `marketplace-secret-help marketplace-credential-${key}`
                              : undefined
                          }
                          disabled={pending || configured}
                          value={inputs[key] || ""}
                          onChange={(e) =>
                            setInputs({ ...inputs, [key]: e.target.value })
                          }
                          placeholder={
                            configured
                              ? "沿用已有配置；可在我的 MCP 中编辑"
                              : "必填：填写该服务商 API Key"
                          }
                        />
                        {!configured &&
                          selected.mcp?.credentialGuides?.[key] && (
                            <div
                              id={`marketplace-credential-${key}`}
                              className="space-y-1 text-xs leading-5 text-muted-foreground"
                            >
                              <Button
                                type="button"
                                variant="link"
                                className="h-auto whitespace-normal p-0 text-xs"
                                onClick={() => {
                                  const guide =
                                    selected.mcp?.credentialGuides?.[key];
                                  if (guide)
                                    void settingsApi
                                      .openExternal(guide.url)
                                      .catch(() =>
                                        toast.error(
                                          "无法打开密钥获取页面，请稍后重试",
                                        ),
                                      );
                                }}
                              >
                                获取{" "}
                                {selected.mcp.credentialGuides[key].provider}{" "}
                                {key === "APIFY_TOKEN"
                                  ? "API token"
                                  : "API Key"}
                                <ArrowUpRight
                                  size={12}
                                  className="ml-1 shrink-0"
                                />
                              </Button>
                              <p>{selected.mcp.credentialGuides[key].steps}</p>
                              <p>
                                {selected.mcp.credentialGuides[key].connection}
                              </p>
                            </div>
                          )}
                      </div>
                    ))}
                  {!!selected.mcp?.env?.length && !configured && (
                    <p
                      id="marketplace-secret-help"
                      className="text-xs leading-5 text-muted-foreground"
                    >
                      需填写此 MCP 服务商提供的密钥。安装 Node
                      环境不会自动获取密钥，也不会使用当前生图供应商的密钥。
                    </p>
                  )}
                  {selected.mcp?.directory && (
                    <label className="block space-y-2">
                      <span>
                        允许访问的目录
                        {!configured && (
                          <span
                            aria-hidden="true"
                            className="ml-2 text-xs text-muted-foreground"
                          >
                            必填
                          </span>
                        )}
                      </span>
                      <Input
                        aria-label="允许访问的目录"
                        aria-required={!configured}
                        disabled={pending || configured}
                        value={inputs.directory || ""}
                        onChange={(e) =>
                          setInputs({ ...inputs, directory: e.target.value })
                        }
                        placeholder="填写绝对路径，例如 /Users/me/Documents/project"
                      />
                    </label>
                  )}

                  <p className="text-xs leading-5 text-muted-foreground">
                    {kind === "prompt"
                      ? "切换 Agent 只改变保存位置，保留当前编辑内容。规则草稿默认不启用。"
                      : selected.supportedTools?.length === 1
                        ? "此技能为 Codex 设计，安装后请刷新 Codex 并检查运行环境。"
                        : "可分别配置给多个 Agent；每次操作仅针对当前选择。具体执行仍需满足条目的环境要求。"}
                  </p>
                </aside>
              </div>
              <div className="px-5 sm:px-6">
                {message && (
                  <p
                    role="status"
                    className="rounded-lg border border-green-500/30 bg-green-500/10 p-3 leading-6"
                  >
                    {message}
                  </p>
                )}
                {error && (
                  <p
                    role="alert"
                    className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 leading-6"
                  >
                    {error}
                  </p>
                )}
              </div>
            </div>
            <DialogFooter className="gap-3 px-5 py-4 sm:px-6">
              <span className="mr-auto text-xs leading-5 text-muted-foreground">
                <span className="block font-medium text-foreground">
                  {kind === "prompt" ? "保存到" : "配置到"}{" "}
                  {WORKSPACE_TOOL_NAMES[target]}
                </span>
                <span
                  id="marketplace-install-hint"
                  aria-live="polite"
                  className="block"
                >
                  {installBlockReason ||
                    (personal
                      ? "仅保存草稿；启用前请检查并合并原有规则"
                      : kind === "prompt"
                        ? "保存为模板，按需复制到对话使用"
                        : configured
                          ? "已有内容不会被重新安装覆盖"
                          : "安装后请刷新 Agent 并验证调用")}
                </span>
              </span>
              {personal && (
                <Button
                  variant="outline"
                  disabled={
                    pending ||
                    status.isPending ||
                    status.isError ||
                    invalidPersonal ||
                    draftExists
                  }
                  onClick={() => void install(true)}
                >
                  {draftExists ? "规则草稿已保存" : "保存为工具规则草稿"}
                </Button>
              )}
              <Button
                variant={personal ? "outline" : "default"}
                aria-describedby="marketplace-install-hint"
                disabled={
                  invalidPersonal ||
                  pending ||
                  status.isPending ||
                  status.isError ||
                  (configured && (kind === "prompt" || enabled)) ||
                  (!configured && missingInput)
                }
                onClick={() => void install()}
              >
                {pending ? (
                  <Loader2 size={15} className="mr-2 animate-spin" />
                ) : (
                  <Download size={15} className="mr-2" />
                )}
                {pending
                  ? "正在处理…"
                  : configured
                    ? kind !== "prompt"
                      ? enabled
                        ? "已在此工具启用"
                        : "在此工具启用"
                      : "已添加"
                    : kind === "prompt"
                      ? "添加到我的模板"
                      : "确认安装"}
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}
export function TemplateFields({
  content,
  values,
  onChange,
}: {
  content: string;
  values: Record<string, string>;
  onChange: (values: Record<string, string>) => void;
}) {
  const variables = [
    ...new Set([...content.matchAll(/\{\{([^{}]+)\}\}/g)].map((m) => m[1])),
  ];
  return (
    <div className="space-y-3">
      {variables.map((key) => (
        <label key={key} className="block space-y-2 text-sm">
          <span>{key}</span>
          <textarea
            aria-label={key}
            className="min-h-24 w-full rounded-md border border-input bg-background p-3"
            value={values[key] || ""}
            onChange={(e) => onChange({ ...values, [key]: e.target.value })}
          />
        </label>
      ))}
      <details>
        <summary className="cursor-pointer text-sm text-muted-foreground">
          预览完整提示词
        </summary>
        <pre className="mt-3 whitespace-pre-wrap break-words rounded-lg bg-muted p-3 text-xs leading-6">
          {fillTemplate(content, values)}
        </pre>
      </details>
    </div>
  );
}
