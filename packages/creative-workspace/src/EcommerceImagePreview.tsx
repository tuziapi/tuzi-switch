import { imageInputEvents } from "./ecommerce-image-input";
import {
  Component,
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { ImagePlus, ScanEye, Sparkles, X } from "lucide-react";
import type { EcommerceItem } from "./ecommerce-jobs";
import { ecommerceImageBrief } from "./ecommerce-image-brief";
import { EcommerceStudioWelcome } from "./EcommerceStudioWelcome";

const ImageViewer = lazy(() =>
  import(
    "../upstream/packages/drawnix/src/components/shared/media-preview/UnifiedMediaViewer"
  ).then((module) => ({ default: module.UnifiedMediaViewer })),
);

class PreviewBoundary extends Component<
  { children: ReactNode; onClose: () => void },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <div className="ec-viewer-loading" role="alert">
        大图暂时无法打开，图片和任务已保留。
        <button type="button" onClick={this.props.onClose}>
          返回作品
        </button>
      </div>
    ) : (
      this.props.children
    );
  }
}

export const imageDirection = (label: string) =>
  label.replace(/ · 方案 \d+$| \d+$/g, "");

export type PreviewImage = {
  id: string;
  label: string;
  url: string;
  blob: Blob;
};
type Props = {
  viewMode: "series" | "single";
  onViewModeChange: (mode: "series" | "single") => void;
  resultSelectionRequest?: number;
  onStartProduct?: () => void;
  onStartApparel?: () => void;
  onOpenCanvas?: () => void;
  images: PreviewImage[];
  originals: File[];
  originalUrls: string[];
  planned: Array<
    Pick<EcommerceItem, "label"> & Partial<Pick<EcommerceItem, "status">>
  >;
  group: string;
  onGroupChange: (group: string) => void;
  activeIndex: number;
  onSelect: (index: number) => void;
  maxOriginals: number;
  onUpload: () => void;
  onAddFiles?: (files: File[]) => void;
  onCopy?: (image: PreviewImage) => void;
  onEdit?: (id: string) => void;
  onRemove: (index: number) => void;
  onInsert: (blob: Blob) => void;
  onSave: (image: PreviewImage) => void;
  busy: boolean;
  status: ReactNode;
};

export function EcommerceImagePreview({
  viewMode,
  onViewModeChange,
  resultSelectionRequest = 0,
  onStartProduct,
  onStartApparel,
  onOpenCanvas,
  images,
  originals,
  originalUrls,
  planned,
  group,
  onGroupChange,
  activeIndex,
  onSelect,
  maxOriginals,
  onUpload,
  onAddFiles,
  onCopy,
  onEdit,
  onRemove,
  onInsert,
  onSave,
  busy,
  status,
}: Props) {
  const [sourceIndex, setSourceIndex] = useState(0);
  const [comparing, setComparing] = useState(false);
  const [seriesLimit, setSeriesLimit] = useState(12);
  useEffect(() => {
    setComparing(false);
    setSeriesLimit(12);
  }, [group, viewMode]);
  // An explicit task-card request may target the already selected result.
  // Its identity/index alone cannot indicate that original comparison must end.
  useEffect(() => setComparing(false), [resultSelectionRequest]);
  const [viewer, setViewer] = useState<{
    images: PreviewImage[];
    index: number;
  } | null>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  // A viewer owns its URLs. Background task completion can replace inline URLs
  // without breaking an already open image, and closing releases every snapshot.
  useEffect(
    () => () => viewer?.images.forEach((item) => URL.revokeObjectURL(item.url)),
    [viewer],
  );
  const closeViewer = () => {
    setViewer(null);
    returnFocus.current?.focus();
  };
  const openViewer = (items: PreviewImage[], index: number) => {
    if (!items[index]) return;
    returnFocus.current = document.activeElement as HTMLElement;
    setViewer({
      images: items.map((item) => ({
        ...item,
        url: URL.createObjectURL(item.blob),
      })),
      index,
    });
  };
  const directions = [
    ...new Set(planned.map((item) => imageDirection(item.label))),
  ];
  const currentGroup =
    group === "all" || group === "original" || directions.includes(group)
      ? group
      : "all";
  const originalImages = originals.map((file, index) => ({
    id: `original-${index}`,
    label: `商品原图 ${index + 1}`,
    url: originalUrls[index],
    blob: file,
  }));
  const filtered = images.filter(
    (image) =>
      currentGroup === "all" || imageDirection(image.label) === currentGroup,
  );
  const showingOriginal =
    (comparing && originals.length > 0 && viewMode === "single") ||
    currentGroup === "original" ||
    (currentGroup === "all" && images.length === 0 && originals.length > 0);
  const gallery = showingOriginal ? originalImages : filtered;
  const galleryIndex = showingOriginal
    ? Math.min(sourceIndex, Math.max(0, originals.length - 1))
    : Math.max(
        0,
        filtered.findIndex((image) => image.id === images[activeIndex]?.id),
      );
  const current = gallery[galleryIndex];
  const selectGallery = (index: number) => {
    if (!gallery[index]) return;
    if (showingOriginal) setSourceIndex(index);
    else onSelect(images.findIndex((image) => image.id === gallery[index].id));
  };
  const selectGroup = (value: string) => {
    onGroupChange(value);
    setSourceIndex(0);
    const index = images.findIndex(
      (image) => value === "all" || imageDirection(image.label) === value,
    );
    if (index >= 0) onSelect(index);
  };
  const pending = planned.filter(
    (item) =>
      currentGroup === "all" || imageDirection(item.label) === currentGroup,
  );
  const failed = pending.some(
    (item) => item.status === "failed" || item.status === "unknown",
  );
  const waiting = pending.some(
    (item) => item.status === "running" || item.status === "pending",
  );
  const welcome =
    currentGroup === "all" &&
    !images.length &&
    !originals.length &&
    !busy &&
    !failed &&
    !waiting;
  const series =
    viewMode === "series" && !showingOriginal && gallery.length > 0;
  const thumbStart = Math.floor(galleryIndex / 12) * 12;
  return (
    <>
      {welcome ? (
        <EcommerceStudioWelcome
          onUpload={onUpload}
          onAddFiles={onAddFiles}
          onProduct={onStartProduct}
          onApparel={onStartApparel}
          onCanvas={onOpenCanvas}
        />
      ) : (
        <>
          <div className="ec-series-toolbar">
            <div className="ec-view-switch" role="group" aria-label="作品视图">
              <button
                type="button"
                aria-pressed={viewMode === "series"}
                onClick={() => {
                  onViewModeChange("series");
                  onGroupChange("all");
                }}
              >
                系列概览
              </button>
              <button
                type="button"
                aria-pressed={viewMode === "single"}
                onClick={() => onViewModeChange("single")}
              >
                单张编辑
              </button>
            </div>
            {viewMode === "single" &&
            currentGroup !== "original" &&
            images.length > 0 &&
            originals.length > 0 ? (
              <button
                type="button"
                className="ec-compare-source"
                aria-pressed={comparing}
                onClick={() => setComparing(!comparing)}
              >
                {comparing ? "返回作品" : "对照商品原图"}
              </button>
            ) : (
              <span>
                {images.length} 张作品 · {originals.length} 张素材
              </span>
            )}
          </div>
          <div className="ecommerce-template-row" aria-label="图片分类">
            {[
              {
                id: "all",
                label: "全部成果",
                caption: `${images.length} / ${planned.length} 张已生成`,
              },
              {
                id: "original",
                label: "商品原图",
                caption: originals.length
                  ? `${originals.length} 张上传素材`
                  : "尚未上传",
              },
              ...directions.map((direction) => ({
                id: direction,
                label: direction,
                caption: `${images.filter((item) => imageDirection(item.label) === direction).length} / ${planned.filter((item) => imageDirection(item.label) === direction).length} 张已生成`,
              })),
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={currentGroup === item.id}
                className={currentGroup === item.id ? "is-active" : ""}
                onClick={() => selectGroup(item.id)}
              >
                {item.label}
                <span>{item.caption}</span>
              </button>
            ))}
          </div>
          <div className="ecommerce-preview">
            {(originals.length > 0 ||
              (images.length > 0 && currentGroup !== "original")) && (
              <div className="ecommerce-preview__strip" aria-label="商品素材">
                {originalUrls.map((url, index) => (
                  <div className="ecommerce-preview__source" key={index}>
                    <button
                      type="button"
                      className="ecommerce-preview__source-open"
                      aria-label={`放大商品原图 ${index + 1}`}
                      onClick={() => openViewer(originalImages, index)}
                    >
                      <img
                        loading="lazy"
                        decoding="async"
                        src={url}
                        alt={`上传素材 ${index + 1}`}
                      />
                    </button>
                    <button
                      type="button"
                      aria-label="移除素材"
                      onClick={() => onRemove(index)}
                    >
                      <X size={13} />
                    </button>
                  </div>
                ))}
                {originals.length < maxOriginals && (
                  <button
                    type="button"
                    className={`ecommerce-preview__empty${originals.length ? " ecommerce-preview__empty--add" : ""}`}
                    {...imageInputEvents((files) => onAddFiles?.(files))}
                    onClick={onUpload}
                    aria-label={
                      originals.length
                        ? "继续添加商品原图"
                        : "从预览区上传商品原图"
                    }
                  >
                    <ImagePlus size={24} />
                    <span>
                      {originals.length ? "添加商品原图" : "上传商品原图"}
                    </span>
                    <small>
                      {originals.length
                        ? `${originals.length}/${maxOriginals} 张`
                        : `商品原图 · 最多 ${maxOriginals} 张`}
                    </small>
                  </button>
                )}
              </div>
            )}
            {series ? (
              <section className="ec-series" aria-label="系列作品">
                <div
                  className="ec-series-grid"
                  data-count={Math.min(gallery.length, seriesLimit)}
                >
                  {gallery.slice(0, seriesLimit).map((item, index) => (
                    <button
                      key={item.id}
                      type="button"
                      className="ec-series-card"
                      aria-label={`编辑作品：${item.label}`}
                      onClick={() => {
                        selectGallery(index);
                        onViewModeChange("single");
                      }}
                    >
                      <div className="ec-series-art">
                        <img
                          src={item.url}
                          alt={item.label}
                          loading={index === 0 ? "eager" : "lazy"}
                          decoding="async"
                        />
                        <span>{String(index + 1).padStart(2, "0")}</span>
                      </div>
                      <div className="ec-series-caption">
                        <strong>{item.label}</strong>
                        <small>查看与编辑 ↗</small>
                      </div>
                    </button>
                  ))}
                </div>
                {gallery.length > seriesLimit && (
                  <button
                    type="button"
                    className="ec-series-more"
                    onClick={() => setSeriesLimit((limit) => limit + 12)}
                  >
                    显示更多作品（{gallery.length - seriesLimit}）
                  </button>
                )}
                <p className="ec-series-note">
                  {waiting
                    ? "其余作品正在准备，完成后会自动出现在这里。"
                    : failed
                      ? "部分作品尚未完成，可在下方任务记录中查看原因并重试。"
                      : "从整体到细节，选择一张作品继续完善。"}
                </p>
              </section>
            ) : (
              <div className="ecommerce-preview__canvas">
                {current ? (
                  <>
                    <div className="ec-preview-caption">
                      <strong>{current.label}</strong>
                      <span>点击图片查看大图与细节</span>
                    </div>
                    <button
                      type="button"
                      className="ecommerce-preview__media ec-preview-open"
                      aria-label={`放大预览：${current.label}`}
                      onClick={() => openViewer(gallery, galleryIndex)}
                    >
                      <img
                        decoding="async"
                        src={current.url}
                        alt={showingOriginal ? "商品原图预览" : "生成结果"}
                      />
                      <span className="ec-preview-open__hint">
                        <ScanEye size={16} />
                        放大预览
                      </span>
                    </button>
                    <div className="ecommerce-result-nav">
                      <button
                        type="button"
                        disabled={galleryIndex === 0}
                        onClick={() => selectGallery(galleryIndex - 1)}
                      >
                        上一张
                      </button>
                      <span>
                        {galleryIndex + 1} / {gallery.length}
                      </span>
                      <button
                        type="button"
                        disabled={galleryIndex === gallery.length - 1}
                        onClick={() => selectGallery(galleryIndex + 1)}
                      >
                        下一张
                      </button>
                      <button
                        type="button"
                        onClick={() => openViewer(gallery, galleryIndex)}
                      >
                        放大查看
                      </button>
                      {!showingOriginal && (
                        <>
                          {onCopy && (
                            <button
                              type="button"
                              onClick={() => onCopy(current)}
                            >
                              复制图片
                            </button>
                          )}
                          {onEdit && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => onEdit(current.id)}
                            >
                              编辑文字
                            </button>
                          )}
                          <button type="button" onClick={() => onSave(current)}>
                            保存当前图片
                          </button>
                          <button
                            type="button"
                            onClick={() => onInsert(current.blob)}
                          >
                            插入画布
                          </button>
                        </>
                      )}
                    </div>
                  </>
                ) : (
                  <div className="ec-preview-empty" role="status">
                    <Sparkles size={32} />
                    <strong>
                      {showingOriginal
                        ? "还没有商品原图"
                        : currentGroup === "all"
                          ? "从一张商品图开始创作"
                          : `「${currentGroup}」暂无成图`}
                    </strong>
                    <span>
                      {showingOriginal
                        ? "上传后可在这里查看原图，点击图片即可放大。"
                        : failed
                          ? "此分类有未完成任务，可在下方任务列表查看原因并重试。"
                          : waiting
                            ? busy
                              ? status
                              : "此分类尚未生成完成，可在下方任务列表继续。"
                            : "上传商品，补充商品信息与画面要求，让作品从这里开始。"}
                    </span>
                    {!showingOriginal && currentGroup !== "all" && (
                      <small>{ecommerceImageBrief(currentGroup).summary}</small>
                    )}
                    {(showingOriginal ||
                      (currentGroup === "all" && !originals.length)) && (
                      <button
                        type="button"
                        onClick={onUpload}
                        {...imageInputEvents((files) => onAddFiles?.(files))}
                        aria-label="从预览区上传商品原图"
                      >
                        上传商品原图
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
            {!series && gallery.length > 1 && (
              <nav className="ec-result-thumbnails" aria-label="作品缩略图">
                {gallery
                  .slice(thumbStart, thumbStart + 12)
                  .map((item, offset) => (
                    <button
                      key={item.id}
                      type="button"
                      aria-label={`选择预览：${item.label}`}
                      aria-pressed={galleryIndex === thumbStart + offset}
                      onClick={() => selectGallery(thumbStart + offset)}
                    >
                      <img
                        src={item.url}
                        alt=""
                        loading="lazy"
                        decoding="async"
                      />
                      <span>{item.label}</span>
                    </button>
                  ))}
              </nav>
            )}
          </div>
        </>
      )}
      {viewer && (
        <PreviewBoundary onClose={closeViewer}>
          <Suspense
            fallback={
              <div className="ec-viewer-loading" role="status">
                正在打开大图…
                <button type="button" onClick={closeViewer}>
                  取消
                </button>
              </div>
            }
          >
            <ImageViewer
              visible
              items={viewer.images.map((item) => ({
                id: item.id,
                url: item.url,
                title: item.label,
                alt: item.label,
                type: "image",
              }))}
              initialIndex={viewer.index}
              onClose={closeViewer}
              showThumbnails={viewer.images.length > 1}
              videoAutoPlay={false}
              onInsertToCanvas={(item) => {
                const image = viewer.images.find(
                  (image) => image.id === item.id,
                );
                if (image) {
                  closeViewer();
                  onInsert(image.blob);
                }
              }}
            />
          </Suspense>
        </PreviewBoundary>
      )}
    </>
  );
}
