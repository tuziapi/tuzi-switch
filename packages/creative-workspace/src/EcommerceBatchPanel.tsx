import { useState, type ReactNode } from "react";
import {
  CheckCircle2,
  ChevronDown,
  Clock3,
  Download,
  ImageIcon,
  Loader2,
  CircleAlert,
} from "lucide-react";
import { imageStageLabels, type EcommerceBatch } from "./ecommerce-jobs";

export function EcommerceBatchPanel({
  batch,
  busy,
  onResume,
  onRetry,
  onRegenerate,
  onDelete,
  onDeleteSelected,
  onSaveSelected,
  onSave,
  onSaveAll,
  exportBusy,
  onCopy,
  onEdit,
  history,
  previewUrls = {},
  selectedItemId,
  onPreview,
}: {
  batch: EcommerceBatch;
  busy: boolean;
  onResume: () => void;
  onRetry: (id: string) => void;
  onDelete?: (id?: string) => Promise<void>;
  onDeleteSelected?: (ids: string[]) => Promise<void>;
  onSaveSelected?: (ids: string[]) => void;
  onRegenerate?: (id: string, prompt?: string) => void;
  onSave: (blob: Blob, name: string) => void;
  onCopy?: (blob: Blob) => void;
  onEdit?: (id: string) => void;
  onSaveAll?: () => void;
  exportBusy?: boolean;
  history?: ReactNode;
  previewUrls?: Record<string, string>;
  selectedItemId?: string;
  onPreview?: (id: string) => void;
}) {
  const [deleting, setDeleting] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<string | string[] | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const [selection, setSelection] = useState<Set<string>>(() => new Set());
  const [view, setView] = useState("grid");
  const selectable = Boolean(onDeleteSelected || onSaveSelected);
  const selectedIds = batch.items.filter(item => selection.has(item.id)).map(item => item.id);
  const downloadableIds = batch.items.filter(item => selection.has(item.id) && item.status === "complete" && item.image).map(item => item.id);
  const [redoPrompt, setRedoPrompt] = useState("");
  const [confirmId, setConfirmId] = useState("");
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const completed = batch.items.filter(
    (item) => item.status === "complete",
  ).length;
  const allComplete = completed === batch.items.length;
  const hasDuplicates = batch.items.some((item) => item.duplicateOf);
  return (
    <section className="ecommerce-batch" data-view={selectable ? view : "list"} aria-label="逐张生成任务">
      <header className="ecommerce-batch__header">
        <div className="ecommerce-batch__heading">
          <strong>
            {hasDuplicates ? (
              <CircleAlert size={16} aria-hidden="true" />
            ) : allComplete ? (
              <CheckCircle2 size={16} aria-hidden="true" />
            ) : (
              <ImageIcon size={16} aria-hidden="true" />
            )}
            {hasDuplicates ? "已保存" : "已完成"} {completed} /{" "}
            {batch.items.length} 张
          </strong>
          <span
            className="ecommerce-batch__model"
            title={batch.modelRef.modelId || undefined}
          >
            {batch.modelRef.modelId}
          </span>
        </div>
        {history}
        {onDelete && <button type="button" disabled={busy || deleting} onClick={() => { setDeleteError(""); setDeleteTarget("all"); }}>删除整批</button>}
        {onSaveAll && completed > 0 && (
          <button type="button" disabled={exportBusy} onClick={onSaveAll}>
            {exportBusy ? "正在打包…" : `打包下载 ${completed} 张`}
          </button>
        )}
        {!busy && batch.items.some((item) => item.status === "pending") && (
          <button onClick={onResume}>继续未发送的图片</button>
        )}
        <p className="ecommerce-batch__hint">
          {allComplete
            ? batch.generationParams
              ? "图片已保存到本机；导出保留模型返回的原始尺寸与格式。"
              : `原图已保存到本机；保存图片按 ${batch.size} 导出，比例不同时等比留边。`
            : "完成一张即保存一张，可切换页面继续等待。"}
        </p>
        {hasDuplicates && (
          <p className="ecommerce-batch__error" role="status">
            检测到重复图片，请核对各图用途；已保留原结果，没有自动重新请求或计费。
          </p>
        )}
      </header>
      {selectable && <div className="ec-result-toolbar" role="group" aria-label="成果选择与交付">
        <span>已选 {selectedIds.length} 张</span>
        <button type="button" disabled={deleting} onClick={() => setSelection(new Set(batch.items.map(item => item.id)))}>全选成果</button>
        <button type="button" disabled={deleting || !selectedIds.length} onClick={() => setSelection(new Set())}>取消选择</button>
        {onSaveSelected && <button type="button" disabled={exportBusy || deleting || !downloadableIds.length} onClick={() => onSaveSelected(downloadableIds)}>下载选中 {downloadableIds.length} 张</button>}
        {onDeleteSelected && <button type="button" disabled={busy || deleting || !selectedIds.length} onClick={() => { setDeleteError(""); setDeleteTarget([...selectedIds]); }}>删除选中</button>}
        <div className="ec-result-view" role="group" aria-label="成果显示方式">
          <button type="button" aria-pressed={view === "grid"} onClick={() => setView("grid")}>网格</button>
          <button type="button" aria-pressed={view === "list"} onClick={() => setView("list")}>列表</button>
        </div>
      </div>}
      {deleteTarget && onDelete && <div role="alert" className="ecommerce-retry-confirm">
        <p>{Array.isArray(deleteTarget) ? `删除选中的 ${deleteTarget.length} 张图片及其记录？` : deleteTarget === "all" ? `删除整批 ${batch.items.length} 张图片及生成记录？` : `删除「${batch.items.find(item => item.id === deleteTarget)?.label || "这张图片"}」及其记录？`} 本机结果会被清除，无法撤销；已导出文件、画布副本和当前上传的商品原图不受影响。</p>
        {deleteError && <p>{deleteError}</p>}
        <button type="button" disabled={busy || deleting} onClick={async () => {
          setDeleting(true); setDeleteError("");
          try {
            if (Array.isArray(deleteTarget)) await onDeleteSelected!(deleteTarget);
            else await onDelete(deleteTarget === "all" ? undefined : deleteTarget);
            setSelection(current => new Set([...current].filter(id => Array.isArray(deleteTarget) ? !deleteTarget.includes(id) : deleteTarget !== "all" && id !== deleteTarget)));
            setDeleteTarget(null);
          }
          catch (error) { setDeleteError(error instanceof Error ? error.message : "删除失败，图片已保留。"); }
          finally { setDeleting(false); }
        }}>{deleting ? "正在删除…" : "确认删除"}</button>
        <button type="button" disabled={deleting} onClick={() => { setDeleteTarget(null); setDeleteError(""); }}>取消删除</button>
      </div>}
      <ol>
        {batch.items.map((item) => {
          const attempt = item.attempts.at(-1);
          const duplicate = batch.items.find(
            (other) => other.id === item.duplicateOf,
          );
          const isExpanded = expanded.has(item.id);
          const StatusIcon = item.duplicateOf
            ? CircleAlert
            : item.status === "complete"
              ? CheckCircle2
              : item.status === "running"
                ? Loader2
                : item.status === "pending"
                  ? Clock3
                  : CircleAlert;
          const label =
            item.status === "complete"
              ? item.duplicateOf
                ? "已保存 · 图片重复"
                : "已保存"
              : item.status === "pending"
                ? "未发送"
                : item.status === "running"
                  ? imageStageLabels[attempt?.stage || "preparing"]
                  : item.status === "unknown"
                    ? item.resultUrl || item.image
                      ? "图片已返回 · 待保存"
                      : "结果待核对"
                    : "未完成";
          return (
            <li
              key={item.id}
              className={`ecommerce-batch__item is-${item.status}${item.duplicateOf ? " has-duplicate" : ""}${selectedItemId === item.id ? " is-selected" : ""}`}
            >
              {selectable && <label className="ec-result-select"><input type="checkbox" aria-label={`选择成果：${item.label}`} checked={selection.has(item.id)} disabled={deleting} onChange={event => setSelection(current => { const next = new Set(current); if (event.target.checked) next.add(item.id); else next.delete(item.id); return next; })} />选择</label>}
              <div className="ecommerce-batch__row">
                {previewUrls[item.id] && onPreview ? (
                  <button
                    className="ecommerce-batch__thumbnail"
                    onClick={() => onPreview(item.id)}
                    aria-label={`查看${item.label}`}
                    aria-pressed={selectedItemId === item.id}
                  >
                    <img src={previewUrls[item.id]} alt="" loading="lazy" />
                  </button>
                ) : (
                  <div
                    className="ecommerce-batch__placeholder"
                    aria-hidden="true"
                  >
                    <StatusIcon
                      size={19}
                      className={item.status === "running" ? "spin" : ""}
                    />
                  </div>
                )}
                <div className="ecommerce-batch__info">
                  <strong>{item.label}</strong>
                  <span role="status">
                    <StatusIcon
                      size={12}
                      className={item.status === "running" ? "spin" : ""}
                      aria-hidden="true"
                    />
                    {label}
                  </span>
                </div>
                <div className="ecommerce-batch__actions">
                  {item.image && (
                    <button
                      className="ecommerce-batch__save"
                      onClick={() => onSave(item.image!, `${item.label}.png`)}
                    >
                      <Download size={14} aria-hidden="true" />
                      保存图片
                    </button>
                  )}
                  {!busy &&
                    (item.status === "failed" || item.status === "unknown") && (
                      <button
                        onClick={() =>
                          item.resultUrl || item.image
                            ? onRetry(item.id)
                            : setConfirmId(item.id)
                        }
                      >
                        {item.resultUrl || item.image
                          ? "重试保存"
                          : "重试这一张"}
                      </button>
                    )}
                  {!busy && item.status === "complete" && onRegenerate && (
                    <button
                      onClick={() => {
                        setRedoPrompt(item.prompt || "");
                        setConfirmId(item.id);
                      }}
                    >
                      重做这一张
                    </button>
                  )}
                  <details className="ec-result-more"><summary>更多操作</summary><div>
                  {item.image && onCopy && (
                    <button type="button" onClick={() => onCopy(item.image!)}>
                      复制图片
                    </button>
                  )}
                  {item.image && onEdit && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onEdit(item.id)}
                    >
                      编辑文字
                    </button>
                  )}
                  {onDelete && <button type="button" disabled={busy || deleting} onClick={() => { setDeleteError(""); setDeleteTarget(item.id); }}>删除这一张</button>}
                  </div></details>
                  {attempt && (
                    <button
                      className="ecommerce-batch__details-toggle"
                      aria-label={`${item.label}请求详情`}
                      aria-expanded={isExpanded}
                      aria-controls={`ecommerce-details-${item.id}`}
                      onClick={() =>
                        setExpanded((current) => {
                          const next = new Set(current);
                          if (next.has(item.id)) next.delete(item.id);
                          else next.add(item.id);
                          return next;
                        })
                      }
                    >
                      详情
                      <ChevronDown size={13} aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>
              {item.error && (
                <p className="ecommerce-batch__error">{item.error}</p>
              )}
              {item.duplicateOf && (
                <p className="ecommerce-batch__error">
                  返回文件与「{duplicate?.label || "原生成记录中的图片"}
                  」完全相同，未形成独立作品。
                </p>
              )}
              {attempt && isExpanded && (
                <div
                  className="ecommerce-batch__details"
                  id={`ecommerce-details-${item.id}`}
                >
                  <strong>
                    请求详情
                    {attempt.httpStatus ? ` · HTTP ${attempt.httpStatus}` : ""}
                  </strong>
                  {item.attempts.map((a) => (
                    <p key={a.requestId}>
                      本地请求编号：<code>{a.requestId}</code>
                      <br />
                      开始：{new Date(a.startedAt).toLocaleString()}
                      {a.endedAt
                        ? ` · 用时 ${Math.round((a.endedAt - a.startedAt) / 1000)} 秒`
                        : ""}
                      {a.upstreamId && (
                        <>
                          <br />
                          服务端编号：<code>{a.upstreamId}</code>
                        </>
                      )}
                      {a.taskId && (
                        <>
                          <br />
                          服务端任务：<code>{a.taskId}</code>
                        </>
                      )}
                    </p>
                  ))}
                  <p>
                    “正在发送”表示已进入网络请求；收到响应前不能确认服务端已受理。
                  </p>
                </div>
              )}
              {confirmId === item.id && (
                <div role="alert" className="ecommerce-retry-confirm">
                  {item.status === "complete"
                    ? "将单独生成一个新方案，产生新的费用；原图保留在生成记录中。"
                    : "将重新请求这一张，可能产生新的费用。若上次超时或中断，请先核对调用明细。"}
                  {item.status === "complete" && (
                    <label>
                      重做提示词
                      <textarea
                        value={redoPrompt}
                        maxLength={50000}
                        onChange={(e) => setRedoPrompt(e.target.value)}
                      />
                    </label>
                  )}
                  <button
                    disabled={item.status === "complete" && !redoPrompt.trim()}
                    onClick={() => {
                      setConfirmId("");
                      if (item.status === "complete")
                        onRegenerate?.(item.id, redoPrompt);
                      else onRetry(item.id);
                    }}
                  >
                    确认重试这一张
                  </button>
                  <button onClick={() => setConfirmId("")}>取消</button>
                </div>
              )}
            </li>
          );
        })}
      </ol>
      {!allComplete && (
        <p className="ecommerce-batch__notice">
          退出应用会中断当前请求；重新打开后不会自动重发。
        </p>
      )}
    </section>
  );
}
