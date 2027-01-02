import {
  ArrowUpRight,
  ImagePlus,
  MousePointer2,
  Package,
  Shirt,
} from "lucide-react";
import { imageInputEvents } from "./ecommerce-image-input";

// An inline illustration keeps the first screen offline and lightweight. It is
// never stored as a product reference or presented as a generated result.
export function EcommerceStudioWelcome({
  onUpload,
  onAddFiles,
  onProduct,
  onApparel,
  onCanvas,
}: {
  onUpload: () => void;
  onAddFiles?: (files: File[]) => void;
  onProduct?: () => void;
  onApparel?: () => void;
  onCanvas?: () => void;
}) {
  return (
    <section className="ec-studio-welcome" aria-label="开始创作">
      <div className="ec-welcome-intro">
        <span className="ec-welcome-eyebrow">电商创作工作室</span>
        <h2>
          让商品，
          <br />
          拥有自己的<em>故事。</em>
        </h2>
        <p>
          从一张商品图出发，探索穿搭场景、商品细节与品牌表达，完成一组连贯的商业视觉。
        </p>
        <button
          type="button"
          className="ec-welcome-upload"
          onClick={onUpload}
          {...imageInputEvents((files) => onAddFiles?.(files))}
          aria-label="从预览区上传商品原图"
        >
          <ImagePlus size={27} aria-hidden="true" />
          <span>
            <strong>拖入商品原图</strong>
            <small>选择图片，或在这里粘贴</small>
          </span>
          <ArrowUpRight size={19} aria-hidden="true" />
        </button>
        <small className="ec-welcome-tip">建议使用清晰、完整的商品照片</small>
      </div>
      <div
        className="ec-welcome-art"
        aria-label="托特包构图插画示意，非生成结果"
      >
        <div className="ec-welcome-poster">
          <span>THE EVERYDAY EDIT</span>
          <strong>
            Everyday,
            <br />
            <i>elevated.</i>
          </strong>
          <svg viewBox="0 0 300 340" fill="none" aria-hidden="true">
            <ellipse
              cx="155"
              cy="292"
              rx="105"
              ry="14"
              fill="#1d241c"
              opacity=".12"
            />
            <path d="M75 115 63 279Q150 306 237 279L225 115Z" fill="#926342" />
            <path d="m75 115 32 10-7 165-37-11Z" fill="#6d482f" />
            <path d="m107 125 118-10 12 164-137 11Z" fill="#ab7b53" />
            <path
              d="M112 152V80c0-59 79-59 79 0v72"
              stroke="#593d2b"
              strokeWidth="12"
            />
            <path
              d="M116 152V80c0-53 71-53 71 0v72"
              stroke="#be9167"
              strokeWidth="3"
            />
            <path
              d="m116 136-6 141 115-10-10-141"
              stroke="#d2aa7c"
              strokeDasharray="3 3"
              opacity=".7"
            />
            <path d="m104 124 120-9" stroke="#634530" strokeWidth="4" />
            <rect
              x="150"
              y="159"
              width="24"
              height="12"
              rx="2"
              fill="#d7bc82"
            />
          </svg>
          <small>形 · 色 · 日常</small>
        </div>
        <div className="ec-welcome-swatch">
          <span /> <span /> <span />
          <small>构图插画示意</small>
        </div>
      </div>
      <nav className="ec-welcome-paths" aria-label="创作起点">
        <button type="button" onClick={onProduct || onUpload}>
          <Package size={20} />
          <span>
            <b>商品套图</b>
            <small>主图、场景与细节</small>
          </span>
          <ArrowUpRight size={14} />
        </button>
        {onApparel && (
          <button type="button" onClick={onApparel}>
            <Shirt size={20} />
            <span>
              <b>服饰穿搭</b>
              <small>把风格落实到每一张图</small>
            </span>
            <ArrowUpRight size={14} />
          </button>
        )}
        {onCanvas && (
          <button type="button" onClick={onCanvas}>
            <MousePointer2 size={20} />
            <span>
              <b>自由画布</b>
              <small>自由编排图片与文字</small>
            </span>
            <ArrowUpRight size={14} />
          </button>
        )}
      </nav>
    </section>
  );
}
