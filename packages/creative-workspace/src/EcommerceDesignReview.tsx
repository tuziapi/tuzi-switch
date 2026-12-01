import { useEffect, useRef, useState, type ReactNode } from "react";
import { X } from "lucide-react";

export function EcommerceDesignReview({
  children,
  total,
  imageModel,
  blocked,
  error,
  onClose,
  onGenerate,
}: {
  children: ReactNode;
  total: number;
  imageModel: string;
  blocked: string;
  error: string;
  onClose: () => void;
  onGenerate: () => Promise<boolean | void>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const submitting = useRef(false);
  const [pending, setPending] = useState(false);
  const [submitError, setSubmitError] = useState("");
  useEffect(() => {
    const node = dialog.current!;
    const previous = document.activeElement as HTMLElement | null;
    // Native modal provides focus containment, Escape, and background isolation.
    if (node.showModal) node.showModal();
    else node.setAttribute("open", ""); // Non-layout test environments.
    return () => {
      node.close?.();
      previous?.focus();
    };
  }, []);
  const submit = async () => {
    if (submitting.current || blocked || total < 1) return;
    submitting.current = true;
    setPending(true);
    setSubmitError("");
    try {
      if (await onGenerate()) onClose();
    } catch {
      setSubmitError("无法提交生成任务，方案已保留，请重试。");
    } finally {
      submitting.current = false;
      setPending(false);
    }
  };
  return (
    <dialog
      ref={dialog}
      className="ec-design-dialog"
      aria-labelledby="ec-design-review-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!submitting.current) onClose();
      }}
    >
      <header className="ec-design-dialog__header">
        <div>
          <span className="ec-design-dialog__eyebrow">AI 设计工作台</span>
          <h2 id="ec-design-review-title">确认你的图片方案</h2>
          <p>选择设计方向，逐张编辑提示词，再开始生成。</p>
        </div>
        <button
          type="button"
          className="ec-design-dialog__close"
          aria-label="关闭提示词编辑"
          disabled={pending}
          onClick={onClose}
        >
          <X size={20} />
        </button>
      </header>
      <fieldset className="ec-design-dialog__body" disabled={pending}>
        {children}
      </fieldset>
      <footer className="ec-design-dialog__footer">
        <div className="ec-design-dialog__meta">
          <strong>共 {total} 张图片</strong>
          <span>生图模型：{imageModel}</span>
          <small>
            每张分别请求，可能计费。修改自动保留，关闭窗口不会生成。
          </small>
          {(blocked || submitError || error) && (
            <p role="alert">{blocked || submitError || error}</p>
          )}
        </div>
        <div className="ec-design-dialog__actions">
          <button type="button" disabled={pending} onClick={onClose}>
            稍后生成
          </button>
          <button
            type="button"
            className="ec-ai-primary"
            disabled={pending || !!blocked || total < 1}
            onClick={() => void submit()}
          >
            {pending ? "正在提交…" : `确认生成 ${total} 张图片`}
          </button>
        </div>
      </footer>
    </dialog>
  );
}
