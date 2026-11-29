import { Copy, ArrowUpRight } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { settingsApi } from "@/lib/api/settings";
import { personalizationGuide } from "@/config/marketplace/personalization";

export function PersonalizationEditor({
  content,
  onChange,
  disabled = false,
}: {
  content: string;
  onChange: (content: string) => void;
  disabled?: boolean;
}) {
  const length = Array.from(content).length;
  return (
    <section className="space-y-3" aria-label="个性化正文编辑器">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-xs text-muted-foreground">
          可直接编辑 · {length} 字符
        </span>
        <Button
          size="sm"
          disabled={!content.trim() || disabled}
          onClick={() =>
            void navigator.clipboard
              .writeText(content)
              .then(() =>
                toast.success("个性化指令已复制，请粘贴到目标应用并保存"),
              )
              .catch(() => toast.error("复制失败，请手动选取正文"))
          }
        >
          <Copy size={14} className="mr-2" />
          复制个性化指令
        </Button>
      </div>
      <label className="block space-y-2">
        <span className="sr-only">个性化指令正文（可直接编辑）</span>
        <textarea
          aria-label="个性化指令正文"
          value={content}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
          className="h-64 min-h-40 max-h-[50vh] w-full resize-y rounded-xl border border-input bg-muted/20 p-4 text-sm leading-7 focus:outline-none focus:ring-2 focus:ring-ring"
        />
      </label>
      <details className="text-xs leading-5 text-muted-foreground">
        <summary className="cursor-pointer">如何使用个性化指令</summary>
        <div className="mt-2 space-y-2">
          <p>
            复制后，粘贴到 ChatGPT「设置 → 个性化 →
            自定义指令」并保存；其他助手使用其自定义指令或规则入口。先查看已有内容，再合并需要的偏好。
          </p>
          <p>
            保存到兔子助手不会自动同步 ChatGPT。建议保持在 1,500
            字符内，便于跨方案使用。
          </p>
          <Button
            size="sm"
            variant="link"
            className="h-auto p-0 text-xs"
            onClick={() =>
              void settingsApi
                .openExternal(personalizationGuide.url)
                .catch(() => toast.error("无法打开官方说明"))
            }
          >
            官方设置说明
            <ArrowUpRight size={13} className="ml-1" />
          </Button>
        </div>
      </details>
      {length > 1500 && (
        <p
          role="status"
          className="text-xs leading-5 text-amber-700 dark:text-amber-300"
        >
          超过便携建议长度；目标应用或订阅的限制可能不同，请在粘贴时确认。正文不会被截断。
        </p>
      )}
    </section>
  );
}
