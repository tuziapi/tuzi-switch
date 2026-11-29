import { useState } from "react";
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
import { fillTemplate } from "@/lib/marketplace/install";
import type { Prompt } from "@/lib/api/prompts";
export function UseTemplateDialog({
  prompt,
  onClose,
}: {
  prompt: Prompt;
  onClose: () => void;
}) {
  const [values, setValues] = useState<Record<string, string>>({});
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{prompt.name}</DialogTitle>
          <DialogDescription>
            填写资料并复制到你的助手对话中使用。
          </DialogDescription>
        </DialogHeader>
        <div className="overflow-y-auto p-6">
          <TemplateFields
            content={prompt.content}
            values={values}
            onChange={setValues}
          />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            关闭
          </Button>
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
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
