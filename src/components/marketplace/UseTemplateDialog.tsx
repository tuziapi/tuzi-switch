import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Copy } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { TemplateFields } from "./Marketplace";
import { PersonalizationEditor } from "./PersonalizationEditor";
import {
  fillTemplate,
  TEMPLATE_PREFIX,
  savePersonalizationDraft,
} from "@/lib/marketplace/install";
import { marketplaceCatalog } from "@/config/marketplace";
import { WORKSPACE_TOOL_NAMES } from "@/config/workspace";
import { marketplaceTargets } from "@/lib/marketplace/targets";
import type { AppId } from "@/lib/api/types";
import type { Prompt } from "@/lib/api/prompts";
export function UseTemplateDialog({
  prompt,
  appId,
  onClose,
}: {
  prompt: Prompt;
  appId: AppId;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const entry = marketplaceCatalog.find(
    (item) => TEMPLATE_PREFIX + item.id === prompt.id,
  );
  const personal = entry?.prompt?.purpose === "personalization";
  const [content, setContent] = useState(prompt.content);
  const [values, setValues] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [target, setTarget] = useState<AppId>(appId);
  const [savedTargets, setSavedTargets] = useState<AppId[]>([]);
  const saved = savedTargets.includes(target);
  const [error, setError] = useState("");
  async function saveDraft() {
    if (!entry || saving) return;
    setSaving(true);
    setError("");
    try {
      await savePersonalizationDraft(entry, target, prompt.name, content);
      setSavedTargets((previous) => [...previous, target]);
      await client.invalidateQueries({ queryKey: ["marketplace", "prompts"] });
      window.dispatchEvent(
        new CustomEvent("prompt-imported", { detail: { app: target } }),
      );
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "";
      setError(
        /^(请填写|规则草稿已存在)/.test(message)
          ? message
          : "保存失败，请检查后重试；原有规则保持不变。",
      );
    } finally {
      setSaving(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !saving) onClose();
      }}
    >
      <DialogContent
        className="w-[calc(100%-2rem)] max-w-2xl rounded-2xl sm:rounded-2xl"
        onEscapeKeyDown={(event) => {
          if (saving) event.preventDefault();
        }}
      >
        <DialogHeader className="px-5 py-4 text-left sm:px-6">
          <DialogTitle>{prompt.name}</DialogTitle>
          <DialogDescription>
            {personal
              ? "修改后复制到自定义指令，或另存为工具规则草稿。此处编辑不会覆盖收藏原文。"
              : "填写资料并复制到你的助手对话中使用。"}
          </DialogDescription>
        </DialogHeader>
        <div className="min-h-0 overflow-y-auto px-5 py-4 sm:px-6">
          {personal ? (
            <PersonalizationEditor
              content={content}
              onChange={setContent}
              disabled={saving}
            />
          ) : (
            <TemplateFields
              content={prompt.content}
              values={values}
              onChange={setValues}
            />
          )}
          {personal && (
            <div className="mt-5 space-y-2 rounded-xl bg-muted/30 p-4">
              <label className="flex flex-wrap items-center gap-3 text-sm">
                保存到 Agent
                <select
                  aria-label="目标工具"
                  className="h-10 rounded-md border border-input bg-background px-3"
                  value={target}
                  disabled={saving}
                  onChange={(event) => {
                    setTarget(event.target.value as AppId);
                    setError("");
                  }}
                >
                  {marketplaceTargets("prompt").map((id) => (
                    <option key={id} value={id}>
                      {WORKSPACE_TOOL_NAMES[id]}
                    </option>
                  ))}
                </select>
              </label>
              <p className="text-xs leading-6 text-muted-foreground">
                规则草稿保存到 {WORKSPACE_TOOL_NAMES[target]}{" "}
                的“我的提示词”，默认未启用。启用会替换该工具当前规则，请先检查并合并原有内容。
              </p>
            </div>
          )}
          {saved && (
            <p role="status" className="mt-3 text-sm">
              规则草稿已保存，请到“我的提示词”审阅后启用。
            </p>
          )}
          {error && (
            <p role="alert" className="mt-3 text-sm text-red-600">
              {error}
            </p>
          )}
        </div>
        <DialogFooter className="px-5 py-3 sm:px-6">
          <Button variant="outline" disabled={saving} onClick={onClose}>
            关闭
          </Button>
          {personal ? (
            <Button
              disabled={
                saving ||
                saved ||
                !content.trim() ||
                /\{\{[^{}]+\}\}/.test(content)
              }
              onClick={() => void saveDraft()}
            >
              {saving
                ? "正在保存…"
                : saved
                  ? "规则草稿已保存"
                  : "保存为工具规则草稿"}
            </Button>
          ) : (
            <Button
              onClick={() =>
                void navigator.clipboard
                  .writeText(fillTemplate(prompt.content, values))
                  .then(() => toast.success("提示词已复制"))
                  .catch(() => toast.error("复制失败，请手动选取预览内容"))
              }
            >
              <Copy size={14} className="mr-2" />
              复制提示词
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
