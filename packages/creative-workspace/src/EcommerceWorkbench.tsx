import {
  isHappyWanModel,
  HAPPYWAN_RATIOS,
} from "../upstream/packages/drawnix/src/constants/happywan-video-models";
import { happyWanInputError } from "./ecommerce-video-parameters";
import {
  useProductSourceKey,
  designBindingError,
} from "./ecommerce-product-identity";
import { useImagePreviewUrls } from "./useImagePreviewUrls";
import { EcommerceElapsed } from "./EcommerceElapsed";
import { ecommercePlannerSessions } from "./ecommerce-planner-session";
import { ecommerceInputSession } from "./ecommerce-input-session";
import { EcommerceModelCard } from "./EcommerceModelCard";
import { dismissedInputs, dismissInput } from "./ecommerce-dismissed-inputs";
import { EcommerceDesignPlanner } from "./EcommerceDesignPlanner";
import { EcommercePosterEditor } from "./EcommercePosterEditor";
import { expandDesignDirection } from "./ecommerce-ai-plan";
import {
  imageInputEvents,
  mergeProductImages,
  MAX_PRODUCT_IMAGES,
  imagePayloadError,
} from "./ecommerce-image-input";
import { copyEcommerceImage } from "./ecommerce-clipboard";
import { EcommerceArtDirection } from "./EcommerceArtDirection";
import { EcommerceDetailExport } from "./EcommerceDetailExport";
import {
  DEFAULT_ART_DIRECTION,
  artDirectionPrompt,
  detailModules,
  productSetModules,
  type ArtDirection,
} from "./ecommerce-art-direction";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from "react";
import {
  Check,
  Clapperboard,
  CopyPlus,
  Download,
  FileImage,
  ImagePlus,
  Layers2,
  LayoutTemplate,
  LoaderCircle,
  PackageOpen,
  PanelRight,
  ChevronDown,
  Plus,
  GripVertical,
  PanelsTopLeft,
  PlaySquare,
  ScanEye,
  ScanLine,
  Shirt,
  Shrink,
  Sparkles,
  SwatchBook,
  Footprints,
  Gem,
  PersonStanding,
  UserRound,
  Upload,
  Video,
  X,
} from "lucide-react";
import type { CreativeAccountBridge } from "./bridge-types";
import {
  useSelectableModels,
  useConfiguredSelectableModels,
} from "../upstream/packages/drawnix/src/hooks/use-runtime-models";
import { getFallbackDefaultModelId } from "../upstream/packages/drawnix/src/utils/runtime-model-discovery";
import {
  getActiveInvocationPreset,
  type ModelRef,
} from "../upstream/packages/drawnix/src/utils/settings-manager";
import {
  createSettingsInvocationPlanResolver,
  resolveInvocationPlanFromRoute,
} from "../upstream/packages/drawnix/src/services/provider-routing";
import {
  generateEcommerceVideo,
  resolveEcommerceModelRef,
  supportsEcommerceVideoReference,
} from "./ecommerce-generation";
import "./ecommerce-workbench.css";
import "./ecommerce-studio.css";
import { useEcommerceSidebar } from "./useEcommerceSidebar";
import {
  readEcommerceImage,
  resolveEcommerceAccountReference,
} from "./ecommerce-request";
import {
  ecommerceJobs,
  imageStageLabels,
  planEcommerceImages,
} from "./ecommerce-jobs";
import { createEcommerceExecutor } from "./ecommerce-executor";
import { ecommerceImageBrief } from "./ecommerce-image-brief";
import { EcommerceBatchPanel } from "./EcommerceBatchPanel";
import { EcommerceImagePreview, imageDirection } from "./EcommerceImagePreview";
import { ecommerceVideos, type VideoExecutor } from "./ecommerce-video-jobs";
import { getVideoModelConfig } from "../upstream/packages/drawnix/src/constants/video-model-config";
import {
  getViduVideoContract,
  VIDU_MIX_MODEL,
  VIDU_MIX_RATIOS,
} from "../upstream/packages/drawnix/src/constants/vidu-video-models";
import {
  ecommerceVideoParameters,
  ecommerceViduInput,
  resolveEcommerceVideoParameters,
} from "./ecommerce-video-parameters";
import { EcommerceVideoParameters } from "./EcommerceVideoParameters";
import type { ModelConfig } from "../upstream/packages/drawnix/src/constants/model-config";
import { downloadEcommerceVideo } from "./ecommerce-video-media";
import { prepareEcommerceImageExport } from "./ecommerce-image-output";
import { VideoCompressionPanel } from "./VideoCompressionPanel";
import {
  ecommerceModelSelectionKey,
  ecommerceVideoFollowsFirstFrame,
  matchesEcommerceModelType,
} from "./ecommerce-model-capabilities";
import {
  readEcommercePreferences,
  saveEcommercePreferences,
  type CreationPreferences,
} from "./ecommerce-preferences";
import {
  ecommerceImageParameters,
  resolveEcommerceImageParameters,
  ecommercePlatformGuidance,
  referenceRolePrompt,
  IMAGE_PURPOSES,
} from "./ecommerce-creation-plan";
import {
  ImageParameterFields,
  OutputCounter,
  ReferenceUpload,
} from "./EcommerceCreationControls";

export type Category = "product" | "video" | "apparel";
export type ToolId =
  | "product-set"
  | "detail-page"
  | "viral-replicate"
  | "product-retouch"
  | "product-color"
  | "white-retouch"
  | "video-replicate"
  | "video-commerce"
  | "video-remove-background"
  | "video-4k"
  | "video-enhance"
  | "video-remove-watermark"
  | "video-compress"
  | "apparel-set"
  | "model-wear"
  | "underwear-change"
  | "shoe-tryon"
  | "ai-wear"
  | "pose-change";

const categories: Array<{
  id: Category;
  label: string;
  icon: typeof ImagePlus;
}> = [
  { id: "product", label: "商品", icon: PackageOpen },
  { id: "apparel", label: "穿戴", icon: Shirt },
  { id: "video", label: "视频", icon: Clapperboard },
];

// Only these tools consume additional reference images. Keep drafts per tool.
const referenceKinds: Partial<Record<ToolId, "viral" | "style" | "person">> = {
  "viral-replicate": "viral",
  "product-set": "style",
  "detail-page": "style",
  "apparel-set": "person",
  "model-wear": "person",
  "pose-change": "person",
  "ai-wear": "person",
  "shoe-tryon": "person",
  "underwear-change": "person",
};

const tools: Record<Category, Array<{ id: ToolId; label: string }>> = {
  product: [
    { id: "product-set", label: "商品套图" },
    { id: "product-retouch", label: "产品精修" },
    { id: "white-retouch", label: "白底精修" },
    { id: "product-color", label: "产品换色" },
    { id: "detail-page", label: "A+/详情页" },
    { id: "viral-replicate", label: "爆款复刻" },
  ],
  video: [
    { id: "video-replicate", label: "视频复刻" },
    { id: "video-commerce", label: "带货视频" },
    // Dedicated processing is not available through the configured service.
    // Keep legacy ToolIds/records intact, but expose only executable tasks.
    { id: "video-compress", label: "视频压缩" },
  ],
  apparel: [
    { id: "apparel-set", label: "服装组图" },
    { id: "model-wear", label: "模特穿戴" },
    { id: "pose-change", label: "模特换姿" },
    { id: "ai-wear", label: "AI 万戴" },
    { id: "shoe-tryon", label: "AI 试鞋" },
    { id: "underwear-change", label: "内衣更换" },
  ],
};

const toolIcons: Partial<Record<ToolId, typeof ImagePlus>> = {
  "product-set": Layers2,
  "detail-page": PanelsTopLeft,
  "viral-replicate": CopyPlus,
  "product-retouch": ScanEye,
  "product-color": SwatchBook,
  "white-retouch": ScanLine,
  "video-replicate": Clapperboard,
  "video-commerce": PlaySquare,
  "video-compress": Shrink,
  "apparel-set": Shirt,
  "model-wear": UserRound,
  "pose-change": PersonStanding,
  "ai-wear": Gem,
  "shoe-tryon": Footprints,
  "underwear-change": FileImage,
};

const toolMeta: Record<
  ToolId,
  { title: string; description: string; media: "image" | "video" }
> = {
  "product-set": {
    title: "AI 商品套图",
    description: "从商品原图出发，组合主图、场景与细节，逐张完善你的上架素材。",
    media: "image",
  },
  "detail-page": {
    title: "A+ 详情页",
    description: "按信息模块准备详情页，把商品特点和使用方式讲清楚。",
    media: "image",
  },
  "viral-replicate": {
    title: "AI 爆款复刻",
    description: "添加商品与风格参考，探索适合自己品牌的构图和视觉表达。",
    media: "image",
  },
  "product-retouch": {
    title: "AI 产品精修",
    description: "调整光线与材质表现，查看原图和新作品，再挑选合适的版本。",
    media: "image",
  },
  "product-color": {
    title: "AI 产品换色",
    description: "描述目标配色，探索商品颜色方案；完成后核对结构与材质。",
    media: "image",
  },
  "white-retouch": {
    title: "AI 白底精修",
    description: "为商品准备简洁白底，突出主体，减少画面干扰。",
    media: "image",
  },
  "video-replicate": {
    title: "AI 视频复刻",
    description:
      "用已有视频提供镜头与风格参考，生成新片；商品细节和动作需逐段核对。",
    media: "video",
  },
  "video-commerce": {
    title: "AI 带货视频",
    description: "把商品和创意交给视频模型，制作一段动态展示素材。",
    media: "video",
  },
  "video-remove-background": {
    title: "视频背景移除",
    description: "移除视频背景并保留主体边缘与运动细节。",
    media: "video",
  },
  "video-4k": {
    title: "视频 4K 超分",
    description: "提升视频清晰度和细节，输出更高分辨率素材。",
    media: "video",
  },
  "video-enhance": {
    title: "视频变清晰",
    description: "增强视频清晰度、光照和细节表现。",
    media: "video",
  },
  "video-remove-watermark": {
    title: "视频去水印",
    description: "移除画面中的水印并尽量修复背景。",
    media: "video",
  },
  "video-compress": {
    title: "视频压缩",
    description: "在保持观感的前提下压缩视频体积。",
    media: "video",
  },
  "apparel-set": {
    title: "AI 服装组图",
    description: "为同一款服装准备多种展示角度，选择白底、立体或人台作品。",
    media: "image",
  },
  "model-wear": {
    title: "AI 模特穿戴",
    description: "搭配服装与模特参考，尝试上身展示，核对版型和面料细节。",
    media: "image",
  },
  "underwear-change": {
    title: "AI 内衣更换",
    description: "为成人服饰目录尝试不同内衣款式，逐张检查穿戴效果。",
    media: "image",
  },
  "shoe-tryon": {
    title: "AI 试鞋",
    description: "从鞋款参考出发，制作足部特写或完整穿搭展示。",
    media: "image",
  },
  "ai-wear": {
    title: "AI 万戴",
    description: "为耳饰、眼镜等配件搭配人物参考，查看佩戴效果。",
    media: "image",
  },
  "pose-change": {
    title: "模特换姿",
    description: "基于已有模特作品尝试新姿态，选出适合商品的展示角度。",
    media: "image",
  },
};

type QuickOption = {
  id: string;
  label: string;
  hint: string;
  defaultSelected?: boolean;
};

export const ECOMMERCE_PLATFORMS = [
  "亚马逊",
  "淘宝天猫",
  "1688",
  "Temu",
  "TikTok Shop",
  "拼多多",
  "抖音电商",
  "OZON",
  "独立站",
  "Shopee",
  "阿里国际站",
  "速卖通",
  "SHEIN",
  "京东",
  "美客多",
  "Coupang",
  "Wayfair",
  "Lazada",
  "eBay",
] as const;

export const ECOMMERCE_LANGUAGES = [
  "英文",
  "中文",
  "日文",
  "韩文",
  "西班牙文",
  "俄语",
  "泰语",
  "马来语",
] as const;

export const ECOMMERCE_RATIOS = [
  { id: "a-plus-web", label: "高级A+（Web端）", size: "1472x608" },
  { id: "a-plus-mobile", label: "高级A+（移动端）", size: "1024x768" },
  { id: "a-plus", label: "普通A+", size: "1040x640" },
  { id: "1:1", label: "1:1", size: "1024x1024" },
  { id: "4:3", label: "4:3", size: "1152x864" },
  { id: "16:9", label: "16:9", size: "1536x864" },
  { id: "9:16", label: "9:16", size: "864x1536" },
] as const;

export const DETAIL_PAGE_MODULES = [
  { id: "hero", label: "首屏主视觉", hint: "传递核心价值", required: true },
  { id: "selling-point", label: "核心卖点图", hint: "突出差异化优势" },
  { id: "scene", label: "使用场景图", hint: "呈现真实使用场景" },
  { id: "angle", label: "多角度图", hint: "多角度呈现外观" },
  { id: "brand", label: "品牌故事图", hint: "传递品牌价值" },
  { id: "comparison", label: "效果对比图", hint: "展示使用前后差异" },
  { id: "craft", label: "工艺制作图", hint: "展示工艺制作过程" },
  { id: "size", label: "尺寸尺码图", hint: "展示规格信息" },
  { id: "spec", label: "规格/参数表", hint: "展示详细商品数据" },
  { id: "accessories", label: "配件/赠品图", hint: "明确收货所有物品" },
  { id: "series", label: "系列展示图", hint: "多色或多 SKU 展示" },
  { id: "ingredient", label: "商品成分图", hint: "清晰呈现成分与材质" },
  { id: "after-sale", label: "售后保障图", hint: "说明质保退换政策" },
  { id: "usage", label: "使用建议图", hint: "提供正确使用建议" },
] as const;

export type EcommerceModuleCounts = {
  whiteBackground: number;
  scene: number;
  sellingPoint: number;
  other: number;
};

export function normalizeEcommerceModuleCounts(
  counts: EcommerceModuleCounts,
): EcommerceModuleCounts {
  return Object.fromEntries(
    Object.entries(counts).map(([key, value]) => [
      key,
      Math.max(0, Math.min(12, Number.isFinite(value) ? value : 0)),
    ]),
  ) as EcommerceModuleCounts;
}

const quickOptions: Record<ToolId, QuickOption[]> = {
  "product-set": [
    {
      id: "hero",
      label: "首图主视觉",
      hint: "突出核心卖点",
      defaultSelected: true,
    },
    {
      id: "selling-point",
      label: "核心卖点图",
      hint: "强化差异化优势",
      defaultSelected: true,
    },
    {
      id: "scene",
      label: "使用场景图",
      hint: "展示真实使用场景",
      defaultSelected: true,
    },
    {
      id: "angle",
      label: "多角度图",
      hint: "完整呈现产品外观",
      defaultSelected: true,
    },
    { id: "detail", label: "细节特写图", hint: "展示材质和做工" },
    { id: "size", label: "尺寸规格图", hint: "清晰说明规格信息" },
  ],
  "detail-page": [
    {
      id: "hero",
      label: "首屏主视觉",
      hint: "传递核心价值",
      defaultSelected: true,
    },
    {
      id: "selling-point",
      label: "核心卖点图",
      hint: "突出差异化优势",
      defaultSelected: true,
    },
    {
      id: "scene",
      label: "使用场景图",
      hint: "呈现真实使用场景",
      defaultSelected: true,
    },
    {
      id: "angle",
      label: "多角度图",
      hint: "多角度呈现外观",
      defaultSelected: true,
    },
    { id: "brand", label: "品牌故事图", hint: "传递品牌价值" },
    {
      id: "comparison",
      label: "效果对比图",
      hint: "展示使用前后差异",
      defaultSelected: true,
    },
    { id: "craft", label: "工艺制作图", hint: "展示工艺制作过程" },
    { id: "size", label: "尺寸尺码图", hint: "展示规格信息" },
    { id: "spec", label: "规格/参数表", hint: "展示详细商品数据" },
    { id: "accessories", label: "配件/赠品图", hint: "明确收货所有物品" },
    { id: "series", label: "系列展示图", hint: "多色或多 SKU 展示" },
    { id: "ingredient", label: "商品成分图", hint: "清晰呈现成分与材质" },
    { id: "after-sale", label: "售后保障图", hint: "说明质保退换政策" },
    { id: "usage", label: "使用建议图", hint: "提供正确使用建议" },
  ],
  "viral-replicate": [
    {
      id: "composition",
      label: "复刻爆款构图",
      hint: "保持参考图布局",
      defaultSelected: true,
    },
    {
      id: "lighting",
      label: "复刻光影风格",
      hint: "匹配氛围和质感",
      defaultSelected: true,
    },
    {
      id: "selling-point",
      label: "强化商品卖点",
      hint: "突出购买理由",
      defaultSelected: true,
    },
    { id: "background", label: "替换场景背景", hint: "适配你的商品定位" },
    { id: "platform", label: "平台规范适配", hint: "自动调整画面比例" },
    { id: "variation", label: "生成多种变体", hint: "一次获取多套方案" },
  ],
  "product-retouch": [
    {
      id: "blemish",
      label: "去除瑕疵",
      hint: "清理灰尘和小缺陷",
      defaultSelected: true,
    },
    {
      id: "material",
      label: "增强材质",
      hint: "突出真实触感",
      defaultSelected: true,
    },
    {
      id: "lighting",
      label: "修复光影",
      hint: "平衡曝光和阴影",
      defaultSelected: true,
    },
    { id: "texture", label: "保留纹理", hint: "避免过度磨皮" },
    { id: "edge", label: "边缘清晰", hint: "强化轮廓和细节" },
    { id: "color", label: "统一色彩", hint: "还原自然商品色" },
  ],
  "product-color": [
    {
      id: "precise-color",
      label: "精准换色",
      hint: "保持颜色自然准确",
      defaultSelected: true,
    },
    {
      id: "material",
      label: "保留材质",
      hint: "纹理和质感不丢失",
      defaultSelected: true,
    },
    {
      id: "lighting",
      label: "保留光影",
      hint: "维持原始立体感",
      defaultSelected: true,
    },
    { id: "multi-color", label: "生成多种颜色", hint: "适合多 SKU 展示" },
    { id: "background", label: "背景保持不变", hint: "只调整商品颜色" },
    { id: "color-match", label: "匹配指定色值", hint: "适合品牌标准色" },
  ],
  "white-retouch": [
    {
      id: "white-background",
      label: "纯白背景",
      hint: "符合主流平台规范",
      defaultSelected: true,
    },
    {
      id: "natural-shadow",
      label: "自然投影",
      hint: "保留商品立体感",
      defaultSelected: true,
    },
    {
      id: "center",
      label: "商品居中",
      hint: "优化主体留白",
      defaultSelected: true,
    },
    { id: "clean-edge", label: "边缘干净", hint: "去除杂边和背景色" },
    { id: "platform", label: "平台合规", hint: "自动检查画面规范" },
    { id: "high-definition", label: "高清输出", hint: "保留商品细节" },
  ],
  "video-replicate": [
    {
      id: "camera",
      label: "复刻镜头",
      hint: "保持原片镜头语言",
      defaultSelected: true,
    },
    {
      id: "rhythm",
      label: "同步节奏",
      hint: "匹配剪辑节拍",
      defaultSelected: true,
    },
    {
      id: "transition",
      label: "复刻转场",
      hint: "保持画面衔接方式",
      defaultSelected: true,
    },
    { id: "replace-product", label: "替换商品", hint: "只替换画面主体" },
    { id: "caption", label: "保留文案", hint: "延续原片信息结构" },
    { id: "short-video", label: "短视频适配", hint: "适合投放和带货" },
  ],
  "video-commerce": [
    {
      id: "hook",
      label: "3 秒吸引",
      hint: "开头快速抓住注意力",
      defaultSelected: true,
    },
    {
      id: "caption",
      label: "卖点字幕",
      hint: "突出核心购买理由",
      defaultSelected: true,
    },
    {
      id: "close-up",
      label: "产品特写",
      hint: "强化商品细节",
      defaultSelected: true,
    },
    { id: "scene", label: "场景演示", hint: "展示真实使用方式" },
    { id: "cta", label: "行动号召", hint: "引导点击和下单" },
    { id: "music", label: "匹配配乐节奏", hint: "提升观看完成度" },
  ],
  "video-remove-background": [
    {
      id: "subject",
      label: "主体精准",
      hint: "准确分离前景主体",
      defaultSelected: true,
    },
    {
      id: "edge",
      label: "边缘柔和",
      hint: "处理发丝和细小边缘",
      defaultSelected: true,
    },
    {
      id: "shadow",
      label: "保留自然阴影",
      hint: "维持空间关系",
      defaultSelected: true,
    },
    { id: "transparent", label: "透明背景", hint: "方便后续合成" },
    { id: "tracking", label: "稳定跟踪", hint: "适应主体移动" },
    { id: "high-definition", label: "高清输出", hint: "减少抠像损失" },
  ],
  "video-4k": [
    {
      id: "4k",
      label: "4K 输出",
      hint: "提升到更高分辨率",
      defaultSelected: true,
    },
    {
      id: "detail",
      label: "保留细节",
      hint: "增强纹理和轮廓",
      defaultSelected: true,
    },
    {
      id: "denoise",
      label: "智能降噪",
      hint: "减少压缩和拍摄噪点",
      defaultSelected: true,
    },
    { id: "sharpen", label: "自然锐化", hint: "提升清晰度不过度" },
    { id: "repair", label: "修复压缩", hint: "改善低码率画面" },
    { id: "keep-frame", label: "保持原帧率", hint: "避免运动节奏变化" },
  ],
  "video-enhance": [
    {
      id: "clarity",
      label: "提升清晰度",
      hint: "增强画面细节",
      defaultSelected: true,
    },
    {
      id: "denoise",
      label: "修复噪点",
      hint: "清理暗部杂点",
      defaultSelected: true,
    },
    {
      id: "lighting",
      label: "增强光影",
      hint: "改善曝光和层次",
      defaultSelected: true,
    },
    { id: "skin-tone", label: "保留肤色", hint: "避免人物偏色" },
    { id: "stabilize", label: "稳定画面", hint: "减少轻微抖动" },
    { id: "sharpen", label: "自然锐化", hint: "提升观感不失真" },
  ],
  "video-remove-watermark": [
    {
      id: "inpaint",
      label: "智能填充",
      hint: "自动补全遮挡区域",
      defaultSelected: true,
    },
    {
      id: "background",
      label: "保留背景",
      hint: "尽量还原原始画面",
      defaultSelected: true,
    },
    {
      id: "tracking",
      label: "跟随移动",
      hint: "处理动态水印",
      defaultSelected: true,
    },
    { id: "edge", label: "边缘平滑", hint: "减少修复痕迹" },
    { id: "keep-subject", label: "不改变主体", hint: "保护商品和人物" },
    { id: "high-definition", label: "高清输出", hint: "保持画面细节" },
  ],
  "video-compress": [
    {
      id: "small-size",
      label: "小体积",
      hint: "更快上传和分享",
      defaultSelected: true,
    },
    {
      id: "keep-clarity",
      label: "保持清晰",
      hint: "控制画质损失",
      defaultSelected: true,
    },
    {
      id: "platform",
      label: "平台适配",
      hint: "匹配常见上传限制",
      defaultSelected: true,
    },
    { id: "fast", label: "快速导出", hint: "减少处理等待" },
    { id: "keep-audio", label: "保持音频", hint: "保留原始声音" },
    { id: "keep-frame", label: "保持帧率", hint: "避免播放卡顿" },
  ],
  "apparel-set": [
    {
      id: "white-background",
      label: "白底精修图",
      hint: "适合商品详情页",
      defaultSelected: true,
    },
    {
      id: "3d",
      label: "3D 立体效果图",
      hint: "突出服装轮廓",
      defaultSelected: true,
    },
    {
      id: "mannequin",
      label: "人台展示图",
      hint: "清晰展示版型",
      defaultSelected: true,
    },
    { id: "detail", label: "细节特写图", hint: "展示面料和工艺" },
    { id: "selling-point", label: "卖点展示图", hint: "突出设计亮点" },
    { id: "front-back", label: "正反面对照", hint: "完整展示款式" },
  ],
  "model-wear": [
    {
      id: "fit",
      label: "保持版型",
      hint: "服装结构不变",
      defaultSelected: true,
    },
    {
      id: "material",
      label: "真实面料",
      hint: "还原纹理和垂感",
      defaultSelected: true,
    },
    {
      id: "natural",
      label: "自然合体",
      hint: "贴合人物身体结构",
      defaultSelected: true,
    },
    { id: "same-model", label: "模特统一", hint: "保持人物特征" },
    { id: "scene", label: "场景搭配", hint: "生成适配使用场景" },
    { id: "angle", label: "多角度展示", hint: "适合服装组图" },
  ],
  "underwear-change": [
    {
      id: "garment",
      label: "服装准确",
      hint: "保持款式和结构",
      defaultSelected: true,
    },
    {
      id: "pose",
      label: "姿态不变",
      hint: "保留人物动作",
      defaultSelected: true,
    },
    {
      id: "body",
      label: "身体结构自然",
      hint: "避免形体变形",
      defaultSelected: true,
    },
    { id: "lighting", label: "匹配光影", hint: "保持画面真实感" },
    { id: "skin-tone", label: "保留肤色", hint: "避免肤色异常" },
    { id: "safe", label: "安全合规", hint: "适合正常商业展示" },
  ],
  "shoe-tryon": [
    {
      id: "shape",
      label: "鞋型准确",
      hint: "保持鞋款结构",
      defaultSelected: true,
    },
    {
      id: "foot",
      label: "脚部自然",
      hint: "贴合脚型和姿态",
      defaultSelected: true,
    },
    {
      id: "perspective",
      label: "透视匹配",
      hint: "适应拍摄角度",
      defaultSelected: true,
    },
    { id: "outfit", label: "穿搭场景", hint: "搭配完整造型" },
    { id: "angle", label: "多角度展示", hint: "呈现鞋款细节" },
    { id: "detail", label: "细节清晰", hint: "突出材质和做工" },
  ],
  "ai-wear": [
    {
      id: "multi-model",
      label: "多模特展示",
      hint: "覆盖不同人群",
      defaultSelected: true,
    },
    {
      id: "multi-scene",
      label: "多场景生成",
      hint: "适配不同使用场景",
      defaultSelected: true,
    },
    {
      id: "fit",
      label: "保持版型",
      hint: "服装结构不变",
      defaultSelected: true,
    },
    { id: "style", label: "风格统一", hint: "方便批量发布" },
    { id: "ecommerce", label: "电商主图", hint: "突出商品主体" },
    { id: "social", label: "社媒比例", hint: "适配短视频平台" },
  ],
  "pose-change": [
    {
      id: "garment",
      label: "保持服装",
      hint: "款式和材质不变",
      defaultSelected: true,
    },
    {
      id: "person",
      label: "保持人物",
      hint: "保留人物特征",
      defaultSelected: true,
    },
    {
      id: "poses",
      label: "多种姿势",
      hint: "一次生成多套动作",
      defaultSelected: true,
    },
    { id: "full-body", label: "全身构图", hint: "完整展示穿搭" },
    { id: "natural", label: "自然动作", hint: "避免僵硬和变形" },
    { id: "angle", label: "多角度展示", hint: "丰富商品素材" },
  ],
};

type Props = {
  accountBridge?: CreativeAccountBridge;
  onOpenCanvas?: () => void;
};
export const PENDING_CANVAS_IMAGE_KEY = "opentu-pending-canvas-image";
export const PENDING_CANVAS_IMAGE_EVENT = "opentu:canvas-image-pending";

export function EcommerceWorkbench({ accountBridge, onOpenCanvas }: Props) {
  const [inputDraft] = useState(() => ecommerceInputSession.current);
  const hasInputDraft = useRef(Boolean(inputDraft));
  const inputDraftsByTool = useRef(inputDraft?.byTool || {});
  const [savedPreferences] = useState(readEcommercePreferences);
  const explicitModelSelection = useRef({
    image: Boolean(savedPreferences.selectedModels?.image),
    video: Boolean(savedPreferences.selectedModels?.video),
  });
  const [artDirection, setArtDirection] = useState<ArtDirection>(
    () => savedPreferences.artDirection || { ...DEFAULT_ART_DIRECTION },
  );
  const [category, setCategory] = useState<Category>(
    inputDraft?.category || "product",
  );
  const [tool, setTool] = useState<ToolId>(inputDraft?.tool || "product-set");
  const sidebar = useEcommerceSidebar("right");
  const taskPicker = useRef<HTMLDetailsElement>(null);
  const [files, setFiles] = useState<File[]>(inputDraft?.files || []);
  const [referencesByTool, setReferencesByTool] = useState<
    Partial<Record<ToolId, File[]>>
  >(inputDraft?.referencesByTool || {});
  const referenceKind = referenceKinds[tool];
  const styleFiles = referenceKind ? referencesByTool[tool] || [] : [];
  const setStyleFiles = (next: File[]) =>
    setReferencesByTool((current) => ({ ...current, [tool]: next }));
  const [creation, setCreation] = useState<CreationPreferences>(
    () =>
      savedPreferences.creation || {
        paramsByModel: {},
        modes: {},
        counts: {},
        perOutput: {},
        purpose: "gallery",
      },
  );
  const imageInput = useRef<HTMLInputElement>(null);
  const [referenceVideo, setReferenceVideo] = useState<File | null>(
    inputDraft?.referenceVideo || null,
  );
  const [platform, setPlatform] = useState<string>(
    () =>
      ECOMMERCE_PLATFORMS.find((item) => item === savedPreferences.platform) ||
      "亚马逊",
  );
  const [market, setMarket] = useState(
    () =>
      ["美国", "中国", "日本"].find(
        (item) => item === savedPreferences.market,
      ) || "美国",
  );
  const [language, setLanguage] = useState<string>(
    () =>
      ECOMMERCE_LANGUAGES.find((item) => item === savedPreferences.language) ||
      "英文",
  );
  const [prompt, setPrompt] = useState(savedPreferences.prompt ?? "");
  const [structure, setStructure] = useState<"smart" | "custom">("smart");
  const [customCounts, setCustomCounts] = useState({
    whiteBackground: 1,
    scene: 3,
    sellingPoint: 3,
    other: 1,
  });
  const [previewGroup, setPreviewGroup] = useState("all");
  const designDrafts = useSyncExternalStore(
    ecommercePlannerSessions.subscribe,
    ecommercePlannerSessions.getDrafts,
  );
  const [creationModes, setCreationModes] = useState<
    Partial<Record<ToolId, "ai" | "manual">>
  >(inputDraft?.creationModes || {});
  const creationMode = creationModes[tool] || "ai";
  const designDraft = creationMode === "ai" ? designDrafts[tool] || null : null;
  const [editingItem, setEditingItem] = useState<{
    batchId: string;
    itemId: string;
  } | null>(null);
  const [exportBusy, setExportBusy] = useState(false);
  const [actionContainer, setActionContainer] = useState<HTMLDivElement | null>(
    null,
  );
  const [copyNotice, setCopyNotice] = useState("");
  const plannerRef = useRef<HTMLDivElement>(null);
  const [videoMode, setVideoMode] = useState("商品替换优先");
  const discoveredImageModels = useSelectableModels("image");
  const configuredImageModels = useConfiguredSelectableModels("image");
  const discoveredVideoModels = useSelectableModels("video");
  const imageModels = useMemo(
    () =>
      discoveredImageModels.filter((model) =>
        matchesEcommerceModelType(model.id, "image"),
      ),
    [discoveredImageModels],
  );
  const videoModels = useMemo(
    () =>
      discoveredVideoModels.filter((model) =>
        matchesEcommerceModelType(model.id, "video"),
      ),
    [discoveredVideoModels],
  );
  const activePreset = getActiveInvocationPreset();
  const presetDefaultModelIds = {
    image: matchesEcommerceModelType(
      activePreset?.image.defaultModelRef?.modelId,
      "image",
    )
      ? activePreset?.image.defaultModelRef?.modelId || ""
      : "",
    video: matchesEcommerceModelType(
      activePreset?.video.defaultModelRef?.modelId,
      "video",
    )
      ? activePreset?.video.defaultModelRef?.modelId || ""
      : "",
  };
  const [selectedModels, setSelectedModels] = useState(() => ({
    image:
      savedPreferences.selectedModels?.image ||
      presetDefaultModelIds.image ||
      getFallbackDefaultModelId("image"),
    video:
      savedPreferences.selectedModels?.video ||
      presetDefaultModelIds.video ||
      getFallbackDefaultModelId("video"),
  }));
  const [quickSelections, setQuickSelections] = useState<
    Record<ToolId, Set<string>>
  >(
    () =>
      Object.fromEntries(
        Object.entries(quickOptions).map(([id, options]) => [
          id,
          new Set(
            (id === "detail-page"
              ? detailModules(artDirection.category)
              : id === "product-set"
                ? productSetModules(artDirection.category)
                : options
            )
              .filter((option) =>
                savedPreferences.quickSelections?.[id]
                  ? savedPreferences.quickSelections[id].includes(option.id)
                  : option.defaultSelected,
              )
              .map((option) => option.id),
          ),
        ]),
      ) as Record<ToolId, Set<string>>,
  );
  const videoState = useSyncExternalStore(
    ecommerceVideos.subscribe,
    ecommerceVideos.getSnapshot,
  );
  const [selectedVideoId, setSelectedVideoId] = useState("");
  const [videoDuration, setVideoDuration] = useState(
    savedPreferences.videoDuration ?? "",
  );
  const [videoSize, setVideoSize] = useState(savedPreferences.videoSize ?? "");
  const [videoRatio, setVideoRatio] = useState(
    savedPreferences.videoRatio ?? "16:9",
  );
  // Free text and media URLs stay in this editor session; submitted jobs own a snapshot.
  const [videoDrafts, setVideoDrafts] = useState<
    Record<string, Record<string, string>>
  >({});
  useEffect(() => {
    saveEcommercePreferences({
      platform,
      market,
      language,
      selectedModels,
      artDirection,
      prompt,
      videoDuration,
      videoSize,
      videoRatio,
      creation,
      quickSelections: Object.fromEntries(
        Object.entries(quickSelections).map(([id, selected]) => [
          id,
          [...selected],
        ]),
      ),
    });
  }, [
    platform,
    market,
    language,
    artDirection,
    selectedModels,
    prompt,
    quickSelections,
    videoDuration,
    videoSize,
    videoRatio,
    creation,
  ]);
  const taskOwner = accountBridge?.state.identity?.userId || null;
  const videoRecords = useMemo(
    () =>
      videoState.jobs.filter(
        (job) => job.tool === tool && (job.owner ?? null) === taskOwner,
      ),
    [videoState, tool, taskOwner],
  );
  const videoJob =
    videoRecords.find((job) => job.id === selectedVideoId) || videoRecords[0];
  const videoBusy = Boolean(videoState.activeId);
  const [error, setError] = useState("");
  const videoResultUrls = useImagePreviewUrls(
    videoJob?.video ? [videoJob.video] : [],
  );
  const resultKind = toolMeta[tool].media;
  const jobState = useSyncExternalStore(
    ecommerceJobs.subscribe,
    ecommerceJobs.getSnapshot,
  );
  const [selectedBatchId, setSelectedBatchId] = useState<string | null>(
    inputDraft?.selectedBatchId || null,
  );
  const [workspaceMode, setWorkspaceMode] = useState<"fresh" | "record">(() =>
    inputDraft?.workspaceMode !== "fresh" && inputDraft?.selectedBatchId
      ? "record"
      : "fresh",
  );
  const resultPreview = useRef<HTMLDetailsElement>(null);
  const [previewExpanded, setPreviewExpanded] = useState(true);
  const [previewView, setPreviewView] = useState<"series" | "single">("series");
  const [resultSelectionRequest, setResultSelectionRequest] = useState(0);
  // Store snapshots change on every emit; nested batches are mutable. Include
  // the snapshot revision rather than memoizing only the selected batch object.
  const inputRecords = useMemo(
    () =>
      jobState.batches.filter(
        (batch) => batch.tool === tool && (batch.owner ?? null) === taskOwner,
      ),
    [jobState, tool, taskOwner],
  );
  const batches = useMemo(
    () => inputRecords.filter((batch) => batch.items.length > 0),
    [inputRecords],
  );
  // A cold start has no selected product. Restore only an explicitly chosen
  // record; a missing/deleted record must never fall back to another product.
  const recoveryBatch =
    workspaceMode === "record"
      ? inputRecords.find((record) => record.id === selectedBatchId)
      : undefined;
  const batch =
    workspaceMode === "record"
      ? batches.find((batch) => batch.id === selectedBatchId)
      : undefined;
  const busy = videoBusy || Boolean(jobState.activeId);
  useEffect(() => {
    setPreviewView("series");
  }, [tool, batch?.id]);
  const imageItems = useMemo(
    () => batch?.items.filter((item) => item.image) || [],
    [jobState, batch],
  );
  const imageBlobs = useMemo(
    () => imageItems.map((item) => item.image!),
    [imageItems],
  );
  const imageUrls = useImagePreviewUrls(imageBlobs);
  useEffect(() => {
    void ecommerceJobs.load();
    return () => {
      const draft = ecommerceInputSession.current;
      const selected = new Set<string>();
      if (draft?.selectedBatchId) selected.add(draft.selectedBatchId);
      for (const input of Object.values(draft?.byTool || {})) {
        if (input?.selectedBatchId) selected.add(input.selectedBatchId);
      }
      ecommerceJobs.releaseHistory(selected);
      ecommerceVideos.releaseHistory();
    };
  }, []);
  useEffect(() => {
    if (toolMeta[tool].media === "video") void ecommerceVideos.load();
  }, [tool]);
  useEffect(() => {
    // Keep the current input authoritative, even when it is intentionally empty.
    // History is an explicit user selection, never a draft reset.
    if (recoveryBatch && !hasInputDraft.current) {
      hasInputDraft.current = true;
      const dismissed = dismissedInputs(recoveryBatch.id);
      setFiles(
        recoveryBatch.references.filter(
          (_, index) =>
            recoveryBatch.referenceRoles?.[index] !== "style" &&
            !dismissed.has(index),
        ),
      );
      if (referenceKinds[recoveryBatch.tool as ToolId]) {
        setReferencesByTool((current) => ({
          ...current,
          [recoveryBatch.tool]: recoveryBatch.references.filter(
            (_, index) => recoveryBatch.referenceRoles?.[index] === "style",
          ),
        }));
      }
    }
  }, [recoveryBatch?.id]);
  useEffect(() => {
    setActiveResult(0);
    setPreviewGroup("all");
  }, [batch?.id]);
  useEffect(() => {
    inputDraftsByTool.current[tool] = {
      files,
      referenceVideo,
      selectedBatchId,
      workspaceMode,
    };
    ecommerceInputSession.current = {
      category,
      tool,
      files,
      referencesByTool,
      referenceVideo,
      selectedBatchId,
      workspaceMode,
      byTool: { ...inputDraftsByTool.current },
      creationModes,
    };
  }, [
    category,
    tool,
    files,
    referencesByTool,
    referenceVideo,
    selectedBatchId,
    workspaceMode,
    creationModes,
  ]);
  const [activeResult, setActiveResult] = useState(0);
  const runningItem = batch?.items.find((item) => item.status === "running");
  const runningStartedAt =
    jobState.batches
      .find((b) => b.id === jobState.activeId)
      ?.items.find((item) => item.status === "running")
      ?.attempts.at(-1)?.startedAt ||
    videoState.jobs.find((job) => job.id === videoState.activeId)?.createdAt;
  const generationLabel = videoBusy
    ? `视频后台生成中${videoState.progress > 0 ? ` ${videoState.progress}%` : ""}`
    : resultKind === "image"
      ? runningItem
        ? `${runningItem.label} · ${imageStageLabels[runningItem.attempts.at(-1)?.stage || "preparing"]}`
        : "图片任务处理中"
      : `等待视频结果${videoState.progress > 0 ? ` ${videoState.progress}%` : ""}`;
  const generationStatus = (
    <>
      {generationLabel}
      {busy && runningStartedAt ? (
        <>
          {" "}
          · <EcommerceElapsed startedAt={runningStartedAt} />
        </>
      ) : null}
    </>
  );
  const previews = useImagePreviewUrls(files);
  const currentTool = toolMeta[tool];
  const activeModelType = currentTool.media;
  const activeModels = activeModelType === "image" ? imageModels : videoModels;
  const presetDefaultModelId = presetDefaultModelIds[activeModelType];
  const modelOptions = [
    ...(presetDefaultModelId &&
    !activeModels.some((model) => model.id === presetDefaultModelId)
      ? [
          {
            id: presetDefaultModelId,
            label: presetDefaultModelId,
            description: "当前模型预设",
          },
        ]
      : []),
    ...activeModels,
  ];
  const normalizedModelOptions: Array<
    Pick<ModelConfig, "id" | "label"> & Partial<ModelConfig>
  > = modelOptions.length
    ? modelOptions
    : [
        {
          id: getFallbackDefaultModelId(activeModelType),
          label: getFallbackDefaultModelId(activeModelType),
          description: "当前默认模型",
        },
      ];
  const modelSelectionUnavailable =
    explicitModelSelection.current[activeModelType] &&
    !normalizedModelOptions.some(
      (model) =>
        ecommerceModelSelectionKey(model) === selectedModels[activeModelType] ||
        model.id === selectedModels[activeModelType],
    );
  const selectedModelConfig =
    normalizedModelOptions.find(
      (model) =>
        ecommerceModelSelectionKey(model) === selectedModels[activeModelType],
    ) ||
    normalizedModelOptions.find(
      (model) =>
        model.id === selectedModels[activeModelType] &&
        model.sourceProfileId ===
          activePreset?.[activeModelType].defaultModelRef?.profileId,
    ) ||
    normalizedModelOptions.find(
      (model) => model.id === selectedModels[activeModelType],
    ) ||
    normalizedModelOptions[0];
  // Recommendations never fall back to the static catalog or manually entered IDs.
  const imageDefault = activePreset?.image.defaultModelRef;
  const recommendedImageModels = useMemo(() => {
    const recommended: typeof configuredImageModels = [];
    let resolve:
      | ReturnType<typeof createSettingsInvocationPlanResolver>
      | undefined;
    for (const m of configuredImageModels) {
      if (
        !m.tags?.includes("runtime") ||
        m.tags.includes("manual") ||
        !/^gpt-image-2\.[56](?:-|$)/i.test(m.id) ||
        recommended.some((other) => other.id === m.id)
      )
        continue;
      resolve ??= createSettingsInvocationPlanResolver();
      if (
        resolve(
          "image",
          resolveEcommerceModelRef(m.id, imageDefault, m.sourceProfileId),
        )
      )
        recommended.push(m);
      if (recommended.length === 4) break;
    }
    return recommended;
  }, [configuredImageModels, imageDefault?.modelId, imageDefault?.profileId]);
  const selectedModel = selectedModelConfig.id;
  const selectedModelRef: ModelRef = resolveEcommerceModelRef(
    selectedModel,
    activePreset?.[activeModelType].defaultModelRef,
    selectedModelConfig?.sourceProfileId,
  );
  const selectedInvocationPlan = useMemo(() => {
    const plan = resolveInvocationPlanFromRoute(
      activeModelType,
      selectedModelRef,
    );
    if (!plan) return null;
    const { protocol, requestSchema, submitPath } = plan.binding;
    return {
      binding: { protocol, requestSchema, submitPath },
      provider: { profileName: plan.provider.profileName },
    };
  }, [
    activeModels,
    activeModelType,
    selectedModelRef.profileId,
    selectedModelRef.modelId,
  ]);
  const parameterProtocol =
    selectedInvocationPlan?.binding.requestSchema === "openai.async.image.form"
      ? "openai.async.image.form"
      : selectedInvocationPlan?.binding.protocol;
  const imageParameters = ecommerceImageParameters(
    selectedModel,
    parameterProtocol,
    files.length + styleFiles.length,
  );
  const imageParams = resolveEcommerceImageParameters(
    selectedModel,
    creation.paramsByModel[selectedModels.image] || {},
    parameterProtocol,
    files.length + styleFiles.length,
  );
  const platformGuide = ecommercePlatformGuidance(
    platform,
    currentTool.media === "video" ? "marketing" : creation.purpose,
    currentTool.media === "video",
  );
  const outputMode = creation.modes[tool] || "combined";
  const outputCount = creation.counts[tool] || 1;
  const perOutputCounts = creation.perOutput[tool] || {};
  const moduleTool = ["product-set", "detail-page", "apparel-set"].includes(
    tool,
  );
  const separateOutputs = moduleTool || outputMode === "separate";
  const setOutputCount = (count: number) =>
    setCreation((c) => ({ ...c, counts: { ...c.counts, [tool]: count } }));
  const setImageParam = (id: string, value: string) =>
    setCreation((c) => ({
      ...c,
      paramsByModel: {
        ...c.paramsByModel,
        [selectedModels.image]: {
          ...imageParams,
          [id]: value,
          ...(id === "background" &&
          value === "transparent" &&
          imageParams.output_format === "jpeg"
            ? { output_format: "png" }
            : {}),
        },
      },
    }));
  const imageInputError =
    imagePayloadError([...files, ...styleFiles]) ||
    (imageParams.background === "transparent" &&
    imageParams.output_format === "jpeg"
      ? "透明背景不能使用 JPEG，请选择 PNG 或 WebP。"
      : platformGuide.opaque && imageParams.background === "transparent"
        ? "当前主图方案需要不透明白底，请修改图片背景或图片用途。"
        : tool === "viral-replicate" && !styleFiles.length
          ? "请添加一张爆款参考图，用于复刻构图与风格。"
          : "");
  const videoConfig = getVideoModelConfig(selectedModel as any);
  const viduContract = getViduVideoContract(selectedModel);
  const viduMix = selectedModel.toLowerCase() === VIDU_MIX_MODEL;
  const videoParameters = ecommerceVideoParameters(selectedModel);
  const videoParams = resolveEcommerceVideoParameters(selectedModel, {
    ...creation.paramsByModel[selectedModels.video],
    ...videoDrafts[selectedModels.video],
  });
  const updateVideoParam = (id: string, value: string) => {
    if (videoParameters.find((p) => p.id === id)?.valueType === "string") {
      setVideoDrafts((drafts) => ({
        ...drafts,
        [selectedModels.video]: {
          ...drafts[selectedModels.video],
          [id]: value,
        },
      }));
    } else {
      setCreation((c) => ({
        ...c,
        paramsByModel: {
          ...c.paramsByModel,
          [selectedModels.video]: {
            ...c.paramsByModel[selectedModels.video],
            [id]: value,
          },
        },
      }));
    }
  };
  const viduInput = ecommerceViduInput(
    selectedModel,
    videoParams,
    files.length,
  );
  const videoDurations = viduInput.durations || videoConfig.durationOptions;
  const maxProductImages =
    currentTool.media === "video"
      ? videoConfig.imageUpload.maxCount
      : MAX_PRODUCT_IMAGES;
  const selectedVideoDuration = videoDurations.some(
    (option) => option.value === videoDuration,
  )
    ? videoDuration
    : videoDurations.find((o) => o.value === videoConfig.defaultDuration)
        ?.value ||
      videoDurations[0]?.value ||
      videoConfig.defaultDuration;
  const selectedVideoSize = videoConfig.sizeOptions.some(
    (option) => option.value === videoSize,
  )
    ? videoSize
    : videoConfig.defaultSize;
  const sizeRatio = videoConfig.sizeOptions.find(
    (option) => option.value === selectedVideoSize,
  )?.aspectRatio;
  const followsFirstFrame = ecommerceVideoFollowsFirstFrame(
    selectedModel,
    files.length,
    Boolean(referenceVideo),
  );
  const happyWan = isHappyWanModel(selectedModel);
  const effectiveVideoRatio = happyWan
    ? HAPPYWAN_RATIOS.includes(videoRatio)
      ? videoRatio
      : "adaptive"
    : viduMix
      ? VIDU_MIX_RATIOS.includes(videoRatio as any)
        ? videoRatio
        : "16:9"
      : viduContract
        ? "adaptive"
        : followsFirstFrame
          ? "adaptive"
          : sizeRatio && /^\d+:\d+$/.test(sizeRatio)
            ? sizeRatio
            : ["16:9", "9:16"].includes(videoRatio)
              ? videoRatio
              : "16:9";
  const videoRatioLabel =
    happyWan && effectiveVideoRatio === "adaptive"
      ? "自适应"
      : viduContract && !viduMix
        ? "由参考图片和模型决定"
        : followsFirstFrame
          ? "跟随首帧图片"
          : effectiveVideoRatio;
  const videoToolSupported =
    tool === "video-commerce" || tool === "video-replicate";
  const videoInputError = !videoToolSupported
    ? "此工具尚未接入专用视频处理服务，暂不能执行。普通视频生成不能替代压缩、超分或背景移除。"
    : tool === "video-replicate" &&
        !referenceVideo &&
        !(happyWan && videoParams.reference_videos?.trim())
      ? "请上传参考视频，再生成复刻视频。"
      : referenceVideo && referenceVideo.size > 20 * 1024 * 1024
        ? "参考视频超过 20 MB，请选择较短的视频片段。"
        : referenceVideo &&
            selectedModel.toLowerCase() === "minimax-h3" &&
            !["video/mp4", "video/quicktime"].includes(referenceVideo.type)
          ? "MiniMax-H3 的参考视频只支持 MP4 或 MOV。"
          : referenceVideo && !supportsEcommerceVideoReference(selectedModel)
            ? "本地参考视频请使用 MiniMax-H3 或 Gemini Omni 1.2 Flash。Seedance 目前要求公网视频地址，尚未接入素材上传服务。"
            : files.length > videoConfig.imageUpload.maxCount
              ? `当前模型最多支持 ${videoConfig.imageUpload.maxCount} 张商品图。`
              : happyWanInputError(
                  selectedModel,
                  videoParams,
                  files.length,
                  effectiveVideoRatio,
                  selectedVideoDuration,
                ) ||
                viduInput.error ||
                (videoConfig.imageUpload.required && !files.length
                  ? "当前视频模型需要商品参考图。"
                  : "");
  const activeQuickOptions =
    tool === "detail-page"
      ? detailModules(artDirection.category)
      : tool === "product-set"
        ? productSetModules(artDirection.category)
        : quickOptions[tool];
  const selectedQuickLabels = activeQuickOptions
    .filter(
      (option) =>
        (quickSelections[tool].has(option.id) ||
          (tool === "detail-page" && option.id === "hero")) &&
        !["variation", "platform"].includes(option.id),
    )
    .map((option) => option.label);
  const customTotal = Object.values(customCounts).reduce(
    (sum, count) => sum + count,
    0,
  );
  const plannerFacts = [artDirection.facts, prompt].filter(Boolean).join("\n");
  const plannerContext = `${currentTool.title}。${platformGuide.prompt}。市场：${market}。语言：${language}。${artDirectionPrompt(artDirection, tool === "detail-page")}`;
  const productIdentity = useProductSourceKey({
    facts: plannerFacts,
    context: plannerContext,
    files,
    styleFiles,
  });
  const bindingError =
    currentTool.media === "image" && creationMode === "ai"
      ? productIdentity.error ||
        designBindingError(designDraft, productIdentity.key, plannerFacts)
      : "";
  const planInput = {
    tool,
    structure,
    labels: selectedQuickLabels,
    apparelTypes: tool === "apparel-set" ? selectedQuickLabels : [],
    counts: customCounts,
    prompt: `${currentTool.title}。${platformGuide.prompt}。市场：${market}。语言：${language}。${referenceRolePrompt(files.length, styleFiles.length, category === "apparel")}。${artDirectionPrompt(artDirection, tool === "detail-page")}。${prompt.trim() || "保持商品外观、材质和结构准确，画面自然且适合商业投放"}。${separateOutputs ? "按本张指定方向处理，其他方向不要混入本张。" : `整体要求：${selectedQuickLabels.join("、")}`}`,
    outputMode,
  };
  const baseImagePlan = planEcommerceImages(planInput);
  const manualImagePlan = planEcommerceImages({
    ...planInput,
    outputCount: separateOutputs ? 1 : outputCount,
    perOutputCounts: separateOutputs ? perOutputCounts : {},
  });
  let designError = "";
  const awaitingDesign =
    currentTool.media === "image" && creationMode === "ai" && !designDraft;
  let imagePlan = manualImagePlan;
  if (designDraft && currentTool.media === "image") {
    try {
      imagePlan = expandDesignDirection(
        designDraft.direction,
        designDraft.context,
        designDraft.editable,
        artDirection.textMode,
      );
    } catch (cause) {
      imagePlan = [];
      designError = cause instanceof Error ? cause.message : "策划方案无效";
    }
  }
  const outputPlanError =
    bindingError ||
    designError ||
    (designDraft
      ? ""
      : separateOutputs &&
          !selectedQuickLabels.length &&
          !(tool === "product-set" && structure === "custom")
        ? "请至少选择一个作品方向。"
        : imagePlan.length > 48
          ? "单组最多生成 48 张，请减少数量。"
          : "");
  const resumeBatch = async (itemId?: string) => {
    if (!batch) return;
    setError("");
    try {
      await ecommerceJobs.resume(
        batch.id,
        createEcommerceExecutor(accountBridge),
        taskOwner,
        itemId,
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "无法继续任务。");
    }
  };
  const deleteResult = async (itemId?: string | string[]) => {
    if (!batch) throw new Error("请先选择生成记录。");
    await ecommerceJobs.remove(batch.id, taskOwner, itemId, true);
    setEditingItem(null);
    setActiveResult(0);
    setPreviewGroup("all");
  };
  const regenerateItem = async (itemId: string, promptOverride?: string) => {
    if (!batch) return;
    setError("");
    try {
      const id = await ecommerceJobs.regenerateItem(
        batch.id,
        itemId,
        createEcommerceExecutor(accountBridge),
        taskOwner,
        promptOverride,
      );
      setSelectedBatchId(id);
      setActiveResult(0);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "无法重新生成。");
    }
  };
  const saveImage = async (blob: Blob, name: string) => {
    try {
      if (!batch) throw new Error("请先选择生成记录。");
      const output = batch.generationParams
        ? blob
        : await prepareEcommerceImageExport(blob, batch.size);
      const extension =
        output.type === "image/jpeg"
          ? "jpg"
          : output.type === "image/webp"
            ? "webp"
            : "png";
      const outputName = name.replace(/\.[^.]+$/, `.${extension}`);
      if (accountBridge?.imageAction)
        await accountBridge.imageAction("save", output, outputName);
      else {
        const url = URL.createObjectURL(output);
        const link = document.createElement("a");
        link.href = url;
        link.download = outputName;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
      }
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "保存图片失败，请重试。",
      );
    }
  };

  useEffect(() => {
    setSelectedModels((current) => {
      const imageDefault = presetDefaultModelIds.image;
      const videoDefault = presetDefaultModelIds.video;
      const image =
        explicitModelSelection.current.image ||
        imageModels.some(
          (model) =>
            model.id === current.image ||
            ecommerceModelSelectionKey(model) === current.image,
        )
          ? current.image
          : imageDefault || imageModels[0]?.id || current.image;
      const video =
        explicitModelSelection.current.video ||
        videoModels.some(
          (model) =>
            model.id === current.video ||
            ecommerceModelSelectionKey(model) === current.video,
        )
          ? current.video
          : videoDefault || videoModels[0]?.id || current.video;
      if (image === current.image && video === current.video) return current;
      return { image, video };
    });
  }, [
    imageModels,
    videoModels,
    presetDefaultModelIds.image,
    presetDefaultModelIds.video,
  ]);

  const addProductFiles = (incoming: File[]) => {
    hasInputDraft.current = true;
    const next = mergeProductImages(files, incoming, maxProductImages);
    setFiles(next.files);
    // Uploading a new product starts a new creative task. History stays available
    // through the selector, but it must never remain the active result by accident.
    setWorkspaceMode("fresh");
    setSelectedBatchId(null);
    setActiveResult(0);
    setPreviewGroup("all");
    setError(next.message);
  };
  const removeProductFile = (index: number) => {
    hasInputDraft.current = true;
    const removed = files[index];
    const source = inputRecords.find((record) =>
      record.references.includes(removed),
    );
    if (
      source &&
      removed &&
      !dismissInput(source.id, source.references.indexOf(removed))
    )
      setError(
        "图片已从本次输入移除，但本地偏好保存失败，重新打开后可能恢复。请检查本地存储空间。",
      );
    setFiles((current) => current.filter((_, i) => i !== index));
  };
  const selectFiles = (event: React.ChangeEvent<HTMLInputElement>) => {
    addProductFiles(Array.from(event.currentTarget.files || []));
    event.currentTarget.value = "";
  };
  const copyImage = async (blob: Blob) => {
    setCopyNotice("");
    try {
      if (accountBridge?.imageAction)
        await accountBridge.imageAction("copy", blob);
      else await copyEcommerceImage(blob);
      setCopyNotice("图片已复制，可粘贴到聊天或设计工具。");
    } catch (cause) {
      setCopyNotice(
        cause instanceof Error ? cause.message : "复制失败，请使用保存图片。",
      );
    }
  };
  const saveAllImages = async (ids?: string[]) => {
    if (!batch || exportBusy) return;
    setExportBusy(true);
    setError("");
    try {
      const { ecommerceBatchArchive } = await import(
        "./ecommerce-batch-export"
      );
      const archive = await ecommerceBatchArchive(
        ids
          ? {
              ...batch,
              items: batch.items.filter((item) => ids.includes(item.id)),
            }
          : batch,
      );
      if (accountBridge?.saveMedia)
        await accountBridge.saveMedia(
          archive,
          "ecommerce-images.zip",
          "archive",
        );
      else {
        const url = URL.createObjectURL(archive);
        const a = document.createElement("a");
        a.href = url;
        a.download = "ecommerce-images.zip";
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "打包下载失败。");
    } finally {
      setExportBusy(false);
    }
  };
  const toggleQuickOption = (id: string) =>
    setQuickSelections((current) => {
      const nextForTool = new Set(current[tool]);
      if (nextForTool.has(id)) nextForTool.delete(id);
      else nextForTool.add(id);
      return { ...current, [tool]: nextForTool };
    });
  const restoreQuickDefaults = () =>
    setQuickSelections((current) => ({
      ...current,
      [tool]: new Set(
        activeQuickOptions
          .filter((option) => option.defaultSelected)
          .map((option) => option.id),
      ),
    }));

  const updateCustomCount = (key: keyof typeof customCounts, value: number) =>
    setCustomCounts((current) =>
      normalizeEcommerceModuleCounts({ ...current, [key]: value || 0 }),
    );

  const buildVideoPrompt = () =>
    [
      currentTool.title,
      `平台：${platform}`,
      `市场：${market}`,
      `语言：${language}`,
      `视频比例：${videoRatioLabel}；时长：${selectedVideoDuration === "-1" ? "智能" : selectedVideoDuration + "秒"}；尺寸：${selectedVideoSize}`,
      prompt.trim() || "保持商品外观、材质和结构准确，画面自然且适合商业投放",
      `快捷优化：${selectedQuickLabels.length ? selectedQuickLabels.join("、") : "按默认商业规范处理"}`,
      `模型：${selectedModel}`,
      tool === "video-replicate" ? videoMode : "",
      "商品事实约束：只使用用户明确提供的事实；禁止推断或虚构功效、舒适度、耐用性、材质、认证。保持商品几何结构、颜色、标识和数量；未明确要求时不要添加字幕或营销文案。",
      tool === "video-replicate"
        ? "参考视频是场景、背景、构图和镜头运动的唯一依据。除用户明确指定的修改外，不得重新布景，不得新增桌布、植物、道具或其他商品，不得添加或删改镜头。白底必须保留白底；单一商品始终只保留一个。相似复刻仅允许微调节奏，不能改变原片场景。未提供替换商品图时保留原商品。"
        : "",
    ]
      .filter(Boolean)
      .join("。");

  const createVideoExecutor = (): VideoExecutor => ({
    async generate(job, signal, onSubmitted, onProgress) {
      const plan = resolveInvocationPlanFromRoute("video", job.modelRef);
      const accountReference = await resolveEcommerceAccountReference(
        plan?.provider.apiKey,
        accountBridge,
      );
      const referenceImages = job.taskId
        ? []
        : await Promise.all(
            (job.references || []).map((file) =>
              readEcommerceImage(file, signal),
            ),
          );
      const sourceVideo = job.referenceVideo;
      if (!job.taskId && sourceVideo && sourceVideo.size > 20 * 1024 * 1024)
        throw new Error("参考视频超过 20 MB，请选择较短的视频片段。");
      const video =
        !job.taskId && sourceVideo
          ? await readEcommerceImage(sourceVideo, signal)
          : undefined;
      const urls = await generateEcommerceVideo({
        ...job,
        referenceImages,
        referenceVideo: video,
        signal,
        accountReference,
        onSubmitted,
        onProgress,
      });
      return urls[0];
    },
    async download(url, signal) {
      return downloadEcommerceVideo(url, signal);
    },
  });
  const generate = async () => {
    if ((!files.length && currentTool.media === "image") || busy) return;
    if (modelSelectionUnavailable) {
      setError("之前选择的模型配置暂不可用，请刷新模型列表或重新选择。");
      return;
    }
    if (currentTool.media === "image") {
      if (imageInputError || outputPlanError) {
        setError(imageInputError || outputPlanError);
        return;
      }
      setError("");
      try {
        const id = await ecommerceJobs.start(
          {
            title: currentTool.title,
            tool,
            modelRef: selectedModelRef,
            owner: taskOwner,
            size: imageParams.size || "auto",
            generationParams: imageParams,
            references: [...files, ...styleFiles],
            referenceRoles: [
              ...files.map(() => "product" as const),
              ...styleFiles.map(() => "style" as const),
            ],
            items: imagePlan,
          },
          createEcommerceExecutor(accountBridge),
        );
        setSelectedBatchId(id);
        setWorkspaceMode("record");
        setActiveResult(0);
        return true;
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "无法创建图片任务。");
      }
      return;
    }
    if (videoInputError) {
      setError(videoInputError);
      return;
    }
    setError("");
    setActiveResult(0);
    try {
      const requestPrompt = buildVideoPrompt();
      const id = await ecommerceVideos.start(
        {
          tool,
          owner: taskOwner,
          modelRef: selectedModelRef,
          prompt: `${requestPrompt}。${platformGuide.prompt}`,
          size: selectedVideoSize,
          seconds: selectedVideoDuration,
          aspectRatio: effectiveVideoRatio,
          generationParams: videoParams,
          references: files,
          referenceVideo: referenceVideo || undefined,
        },
        createVideoExecutor(),
        outputCount,
      );
      setSelectedVideoId(id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "视频任务创建失败。");
    }
  };

  const queueCanvasInsert = async (blob: Blob) => {
    if (resultKind !== "image") return;
    if (!blob) return;
    const url = await readEcommerceImage(
      new File([blob], "ecommerce.png", { type: blob.type }),
      new AbortController().signal,
    );
    sessionStorage.setItem(PENDING_CANVAS_IMAGE_KEY, url);
    window.dispatchEvent(new CustomEvent(PENDING_CANVAS_IMAGE_EVENT));
    onOpenCanvas?.();
  };

  const restoreToolInputs = (next: ToolId) => {
    const draft = inputDraftsByTool.current[next];
    hasInputDraft.current = Boolean(draft);
    setFiles(draft?.files || []);
    setReferenceVideo(draft?.referenceVideo || null);
    setSelectedBatchId(draft?.selectedBatchId || null);
    setWorkspaceMode(
      draft?.workspaceMode !== "fresh" && draft?.selectedBatchId
        ? "record"
        : "fresh",
    );
  };
  const startFreshTask = () => {
    hasInputDraft.current = true;
    setWorkspaceMode("fresh");
    setSelectedBatchId(null);
    setFiles([]);
    setReferenceVideo(null);
    setReferencesByTool((current) => ({ ...current, [tool]: [] }));
    setActiveResult(0);
    setPreviewGroup("all");
    setError("");
    ecommercePlannerSessions.setDraft(tool, null);
  };
  const changeCategory = (next: Category) => {
    setCategory(next);
    setTool(tools[next][0].id);
    restoreToolInputs(tools[next][0].id);
    setSelectedVideoId("");
    setPreviewGroup("all");
    setActiveResult(0);
    setError("");
  };
  const changeTool = (next: ToolId) => {
    if (taskPicker.current) taskPicker.current.open = false;
    if (sidebar.collapsed) sidebar.restore();
    setTool(next);
    restoreToolInputs(next);
    setSelectedVideoId("");
    setPreviewGroup("all");
    setActiveResult(0);
    setError("");
  };

  const ecommerceHistory =
    resultKind === "image" && batches.length ? (
      <div className="ecommerce-history" aria-label="生成记录管理">
        <label>
          生成记录
          <select
            aria-label="生成记录"
            value={workspaceMode === "fresh" ? "" : batch?.id || ""}
            onChange={(event) => {
              hasInputDraft.current = false;
              setSelectedBatchId(event.target.value);
              setWorkspaceMode("record");
              setActiveResult(0);
            }}
          >
            <option value="" disabled>
              选择历史记录
            </option>
            {batches.map((record) => (
              <option key={record.id} value={record.id}>
                {new Date(record.createdAt).toLocaleString()} ·{" "}
                {
                  record.items.filter((item) => item.status === "complete")
                    .length
                }
                /{record.items.length} 张
              </option>
            ))}
          </select>
        </label>
      </div>
    ) : null;

  return (
    <section
      className="ecommerce-workbench ecommerce-studio"
      ref={sidebar.rootRef}
      data-sidebar={sidebar.collapsed ? "collapsed" : "open"}
      data-resizing={sidebar.resizing || undefined}
      data-tool={tool}
      style={{ "--ec-sidebar-width": `${sidebar.width}px` } as CSSProperties}
      aria-label="电商生图工作台"
    >
      {(jobState.skipped > 0 || videoState.skipped > 0) && (
        <p className="ec-history-notice" role="status">
          部分历史记录读取失败，原记录已保留。
        </p>
      )}
      {copyNotice && (
        <div className="ec-copy-notice" role="status">
          {copyNotice}
          <button type="button" onClick={() => setCopyNotice("")}>
            关闭
          </button>
        </div>
      )}
      {editingItem &&
        (() => {
          const record = batches.find((b) => b.id === editingItem.batchId);
          const item = record?.items.find((i) => i.id === editingItem.itemId);
          return item?.image ? (
            <EcommercePosterEditor
              item={item}
              onClose={() => setEditingItem(null)}
              onSave={(layout, image) =>
                ecommerceJobs.savePoster(
                  editingItem.batchId,
                  editingItem.itemId,
                  layout,
                  image,
                  taskOwner,
                )
              }
            />
          ) : null;
        })()}
      <header className="ecommerce-workbench__header">
        <div className="ec-studio-heading">
          <span>
            电商创作 / {categories.find((item) => item.id === category)?.label}
          </span>
          <h1 title={batch?.title || currentTool.title}>
            {batch?.title || currentTool.title}
          </h1>
          <p>
            {batch
              ? `${imageItems.length} / ${batch.items.length} 张作品 · 保存在本机`
              : currentTool.description}
          </p>
        </div>
        <div className="ec-studio-header-actions">
          {ecommerceHistory}
          {resultKind === "image" && (
            <button
              type="button"
              className="ec-studio-new"
              onClick={startFreshTask}
            >
              <Plus size={15} aria-hidden="true" />
              新建创作
            </button>
          )}
          {resultKind === "image" && imageItems.length > 0 && (
            <button
              type="button"
              className="ec-studio-export"
              disabled={exportBusy}
              onClick={() => void saveAllImages()}
            >
              <Download size={15} aria-hidden="true" />
              {exportBusy ? "正在导出…" : "导出作品"}
            </button>
          )}
        </div>
      </header>
      <div className="ec-sidebar-resizer" {...sidebar.separatorProps}>
        <span className="ec-sidebar-resizer__grip" aria-hidden="true">
          <GripVertical size={16} />
        </span>
      </div>
      <div className="ec-task-dock">
        <div className="ec-task-dock__heading">
          <span>创作设置</span>
          <button
            type="button"
            className="ec-sidebar-toggle"
            aria-label={sidebar.collapsed ? "展开配置侧栏" : "收起配置侧栏"}
            title={sidebar.collapsed ? "展开配置侧栏" : "收起配置侧栏"}
            aria-expanded={!sidebar.collapsed}
            onClick={sidebar.toggle}
          >
            <PanelRight size={17} aria-hidden="true" />
          </button>
        </div>
        <details
          className="ec-task-picker"
          ref={taskPicker}
          onKeyDown={(event) => {
            if (event.key === "Escape" && taskPicker.current?.open) {
              taskPicker.current.open = false;
              taskPicker.current.querySelector("summary")?.focus();
              event.preventDefault();
            }
          }}
        >
          <summary aria-label="选择创作任务">
            <span>
              {tools[category].find((item) => item.id === tool)?.label}
            </span>
            <ChevronDown size={15} aria-hidden="true" />
          </summary>
          <div className="ec-task-picker__menu">
            <nav className="ecommerce-category-tabs" aria-label="工具分类">
              {categories.map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  className={category === id ? "is-active" : ""}
                  aria-pressed={category === id}
                  onClick={() => changeCategory(id)}
                >
                  <Icon size={19} aria-hidden="true" />
                  {label}
                </button>
              ))}
            </nav>
            <nav className="ecommerce-tool-tabs" aria-label="工具类型">
              {tools[category].map(({ id, label }) => {
                const Icon = toolIcons[id] || LayoutTemplate;
                return (
                  <button
                    key={id}
                    className={tool === id ? "is-active" : ""}
                    aria-pressed={tool === id}
                    aria-label={label}
                    title={label}
                    onClick={() => changeTool(id)}
                  >
                    <Icon size={17} aria-hidden="true" />
                    <span className="ecommerce-tool-tabs__name">{label}</span>
                  </button>
                );
              })}
            </nav>
          </div>
        </details>
      </div>
      {tool === "video-compress" ? (
        <VideoCompressionPanel bridge={accountBridge} />
      ) : (
        <>
          <main className="ecommerce-workbench__main">
            <div className="ec-results-heading">
              {resultKind === "image" && jobState.more.includes(tool) && (
                <button
                  type="button"
                  disabled={jobState.paging}
                  onClick={() => void ecommerceJobs.loadMore(tool)}
                >
                  {jobState.paging ? "正在读取…" : "加载更早的图片记录"}
                </button>
              )}
              {resultKind === "video" && videoState.more.includes(tool) && (
                <button
                  type="button"
                  disabled={videoState.paging}
                  onClick={() => void ecommerceVideos.loadMore(tool)}
                >
                  {videoState.paging ? "正在读取…" : "加载更早的视频记录"}
                </button>
              )}
            </div>
            <details
              className="ec-preview-region ec-preview-disclosure"
              ref={resultPreview}
              open={previewExpanded}
              onToggle={(event) => {
                setPreviewExpanded(event.currentTarget.open);
              }}
            >
              <summary>
                大图与素材预览{" "}
                <span>{previewExpanded ? "收起预览" : "展开预览"}</span>
              </summary>
              {resultKind === "image" ? (
                <EcommerceImagePreview
                  key={tool + ":" + (batch?.id || "draft")}
                  viewMode={previewView}
                  onViewModeChange={setPreviewView}
                  resultSelectionRequest={resultSelectionRequest}
                  onStartProduct={() => {
                    changeCategory("product");
                    if (sidebar.collapsed) sidebar.restore();
                  }}
                  onStartApparel={() => {
                    changeCategory("apparel");
                    if (sidebar.collapsed) sidebar.restore();
                  }}
                  onOpenCanvas={onOpenCanvas}
                  images={
                    imageItems.map((item, index) => ({
                      id: item.id,
                      label: item.label,
                      blob: item.image!,
                      url: imageUrls[index],
                    })) || []
                  }
                  originals={files}
                  originalUrls={previews}
                  planned={batch?.items || (awaitingDesign ? [] : imagePlan)}
                  group={previewGroup}
                  onGroupChange={setPreviewGroup}
                  activeIndex={activeResult}
                  onSelect={setActiveResult}
                  maxOriginals={maxProductImages}
                  onAddFiles={addProductFiles}
                  onCopy={(image) => void copyImage(image.blob)}
                  onEdit={(id) =>
                    batch && setEditingItem({ batchId: batch.id, itemId: id })
                  }
                  onUpload={() => imageInput.current?.click()}
                  onRemove={removeProductFile}
                  onInsert={(blob) =>
                    void queueCanvasInsert(blob).catch(() =>
                      setError("图片插入失败，请重试。"),
                    )
                  }
                  onSave={(image) =>
                    void saveImage(image.blob, "opentu-" + image.label + ".png")
                  }
                  busy={busy}
                  status={generationStatus}
                />
              ) : (
                <div className="ecommerce-preview">
                  <div className="ecommerce-preview__strip">
                    {previews.map((src, index) => (
                      <div className="ecommerce-preview__source" key={index}>
                        <img src={src} alt={"上传素材 " + (index + 1)} />
                        <button
                          aria-label="移除素材"
                          onClick={() => removeProductFile(index)}
                        >
                          <X size={13} />
                        </button>
                      </div>
                    ))}
                    {files.length < maxProductImages && (
                      <button
                        type="button"
                        className="ecommerce-preview__empty"
                        aria-label={
                          files.length
                            ? "继续添加商品原图"
                            : "从预览区上传商品原图"
                        }
                        onClick={() => imageInput.current?.click()}
                      >
                        <ImagePlus size={24} />
                        <span>
                          {files.length ? "添加商品原图" : "上传商品原图"}
                        </span>
                        <small>
                          {files.length}/{maxProductImages} 张
                        </small>
                      </button>
                    )}
                  </div>
                  <div className="ecommerce-preview__canvas">
                    {videoResultUrls.length ? (
                      <div className="ecommerce-preview__media">
                        <video
                          src={videoResultUrls[0]}
                          controls
                          playsInline
                          aria-label="生成视频"
                        />
                      </div>
                    ) : (
                      <div>
                        <Sparkles size={34} />
                        <strong>
                          {busy ? generationStatus : "生成结果将在这里展示"}
                        </strong>
                        <span>
                          {busy
                            ? "生成通常需要数分钟，请勿重复提交"
                            : "添加素材和创作要求，完成的作品会保存在这里"}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </details>
            {resultKind === "image" && batch?.tool === "detail-page" && (
              <EcommerceDetailExport
                key={`detail-export:${batch.id}`}
                batch={batch}
                batches={batches}
                onSave={async (blob, name) => {
                  if (accountBridge?.imageAction)
                    await accountBridge.imageAction("save", blob, name);
                  else {
                    const url = URL.createObjectURL(blob);
                    const link = document.createElement("a");
                    link.href = url;
                    link.download = name;
                    link.click();
                    setTimeout(() => URL.revokeObjectURL(url), 60_000);
                  }
                }}
              />
            )}
            {resultKind === "image" && batch && (
              <EcommerceBatchPanel
                onSaveAll={() => void saveAllImages()}
                exportBusy={exportBusy}
                onCopy={(blob) => void copyImage(blob)}
                onEdit={(id) =>
                  setEditingItem({ batchId: batch.id, itemId: id })
                }
                onRegenerate={regenerateItem}
                onDelete={deleteResult}
                onDeleteSelected={deleteResult}
                onSaveSelected={(ids) => void saveAllImages(ids)}
                key={batch.id}
                batch={batch}
                busy={busy}
                onResume={() => void resumeBatch()}
                onRetry={(id) => void resumeBatch(id)}
                onSave={(blob, name) => void saveImage(blob, name)}
                previewUrls={Object.fromEntries(
                  imageItems.map((item, i) => [item.id, imageUrls[i]]),
                )}
                selectedItemId={
                  imageItems.find(
                    (item, index) =>
                      index === activeResult &&
                      (previewGroup === "all" ||
                        imageDirection(item.label) === previewGroup),
                  )?.id
                }
                onPreview={(id) => {
                  const index = imageItems.findIndex((item) => item.id === id);
                  if (index >= 0) {
                    setPreviewExpanded(true);
                    setPreviewView("single");
                    setResultSelectionRequest((request) => request + 1);
                    setPreviewGroup("all");
                    setActiveResult(index);
                    resultPreview.current?.scrollIntoView?.({
                      block: "nearest",
                    });
                  }
                }}
              />
            )}
            {resultKind === "video" && videoJob && (
              <section
                className="ecommerce-plan ecommerce-video-record"
                aria-label="视频任务记录"
              >
                <label>
                  生成记录{" "}
                  <select
                    aria-label="视频生成记录"
                    value={videoJob.id}
                    onChange={(event) => setSelectedVideoId(event.target.value)}
                  >
                    {videoRecords.map((job) => (
                      <option key={job.id} value={job.id}>
                        {new Date(job.createdAt).toLocaleString()} ·{" "}
                        {job.label ? `${job.label} · ` : ""}
                        {job.modelRef.modelId} ·{" "}
                        {job.status === "complete"
                          ? "已保存"
                          : job.status === "pending"
                            ? "待发送"
                            : job.status === "waiting"
                              ? "生成中"
                              : "待核对"}
                      </option>
                    ))}
                  </select>
                </label>
                <p>
                  {videoJob.status === "complete"
                    ? "视频已保存到本机，可播放和导出。"
                    : videoJob.error ||
                      "正在生成视频，切换页面后仍可查看任务。"}
                </p>
                {videoJob.taskId && <small>任务编号：{videoJob.taskId}</small>}
                {videoJob.video && (
                  <button
                    type="button"
                    onClick={() =>
                      void (async () => {
                        try {
                          const blob = videoJob.video!;
                          const name = `ecommerce-${videoJob.id}.${blob.type.includes("webm") ? "webm" : blob.type === "video/quicktime" ? "mov" : "mp4"}`;
                          if (accountBridge?.saveMedia)
                            await accountBridge.saveMedia(blob, name, "video");
                          else {
                            const a = document.createElement("a");
                            a.href = videoResultUrls[0];
                            a.download = name;
                            a.click();
                          }
                        } catch {
                          setError("视频导出失败，请重试。");
                        }
                      })()
                    }
                  >
                    保存视频
                  </button>
                )}
                {!videoBusy &&
                  videoJob.status !== "complete" &&
                  (videoJob.status === "pending" ||
                    videoJob.taskId ||
                    videoJob.resultUrl ||
                    videoJob.video) && (
                    <button
                      type="button"
                      onClick={() =>
                        void ecommerceVideos
                          .resume(videoJob.id, taskOwner, createVideoExecutor())
                          .catch((cause) => setError(cause.message))
                      }
                    >
                      {videoJob.status === "pending"
                        ? "继续生成未发送的视频"
                        : "继续获取结果（不重新生成）"}
                    </button>
                  )}
                {!videoBusy &&
                  videoJob.status === "interrupted" &&
                  !videoJob.taskId && (
                    <small>
                      未取得服务端任务编号，请核对调用记录后再决定是否新建任务，避免重复计费。
                    </small>
                  )}
              </section>
            )}
          </main>
          <aside
            className="ecommerce-workbench__panel"
            aria-label="创作设置（可上下滚动）"
            tabIndex={0}
          >
            <div className="ec-settings-scroll">
              {currentTool.media === "image" && (
                <div
                  className="ec-creation-mode"
                  role="group"
                  aria-label="创作方式"
                >
                  <button
                    type="button"
                    aria-pressed={creationMode === "ai"}
                    onClick={() =>
                      setCreationModes((c) => ({ ...c, [tool]: "ai" }))
                    }
                  >
                    AI 策划
                  </button>
                  <button
                    type="button"
                    aria-pressed={creationMode === "manual"}
                    onClick={() =>
                      setCreationModes((c) => ({ ...c, [tool]: "manual" }))
                    }
                  >
                    手动创作
                  </button>
                </div>
              )}
              <div className="ecommerce-panel-title">
                <span>商品素材</span>
                <small>
                  {referenceKind ? "商品与参考分开上传" : "保留商品外观与细节"}
                </small>
              </div>
              <input
                ref={imageInput}
                type="file"
                accept="image/*"
                multiple
                hidden
                aria-label="选择商品原图文件"
                onChange={selectFiles}
              />
              <button
                type="button"
                {...imageInputEvents(addProductFiles)}
                className="ecommerce-upload"
                onClick={() => imageInput.current?.click()}
                disabled={files.length >= maxProductImages}
              >
                <Upload size={18} />
                <span>
                  {files.length
                    ? `已选择 ${files.length}/${maxProductImages} 张商品原图`
                    : category === "apparel"
                      ? "上传服装 / 商品原图"
                      : "上传商品原图"}
                </span>
                <small>
                  {files.length >= maxProductImages
                    ? "移除一张商品原图后可继续添加"
                    : `点击、拖入或聚焦后粘贴图片，最多 ${maxProductImages} 张`}
                </small>
              </button>
              {currentTool.media === "image" && referenceKind && (
                <ReferenceUpload
                  key={tool}
                  files={styleFiles}
                  onChange={setStyleFiles}
                  kind={referenceKind}
                />
              )}
              {currentTool.media === "video" && (
                <label className="ecommerce-upload ecommerce-upload--video">
                  <input
                    type="file"
                    accept="video/mp4,video/quicktime,video/webm"
                    onChange={(event) =>
                      setReferenceVideo(event.target.files?.[0] ?? null)
                    }
                  />
                  <Video size={18} />
                  <span>
                    {referenceVideo
                      ? `已选择 ${referenceVideo.name}`
                      : "上传参考视频"}
                  </span>
                  <small>
                    MP4、MOV、WebM，最多 20 MB；需支持视频参考的模型
                  </small>
                </label>
              )}
              <div className="ecommerce-prompt">
                <span className="ecommerce-prompt__label">
                  {currentTool.media === "video"
                    ? "商品卖点（可选）"
                    : category === "apparel"
                      ? "补充要求"
                      : "画面要求"}
                </span>
                <textarea
                  aria-label={
                    currentTool.media === "video"
                      ? "商品卖点（可选）"
                      : category === "apparel"
                        ? "补充要求"
                        : "画面要求"
                  }
                  value={prompt}
                  onChange={(event) => setPrompt(event.target.value)}
                  placeholder={
                    currentTool.media === "video"
                      ? "例如：突出材质、核心卖点、使用场景和画面风格"
                      : "例如：卧室晨光、暖色背景、突出面料细节。商品名称与真实卖点请填在商品信息中。"
                  }
                />
              </div>
              {currentTool.media === "image" && (
                <EcommerceArtDirection
                  value={artDirection}
                  detail={tool === "detail-page"}
                  onChange={(next) => {
                    if (next.category !== artDirection.category) {
                      setQuickSelections((current) => ({
                        ...current,
                        "detail-page": new Set(
                          detailModules(next.category)
                            .filter((option) => option.defaultSelected)
                            .map((option) => option.id),
                        ),
                      }));
                    }
                    setArtDirection(next);
                  }}
                />
              )}
              <details
                className="ecommerce-advanced ec-creation-settings"
                open={currentTool.media === "video" ? true : undefined}
              >
                <summary>
                  更多设置{" "}
                  <span>
                    {platform} · {language}
                    {imageParams.size ? ` · ${imageParams.size}` : ""}
                  </span>
                </summary>
                {currentTool.media === "image" && (
                  <div className="ec-model-cards" aria-label="常用生图模型">
                    {recommendedImageModels.map((m) => (
                      <EcommerceModelCard
                        key={ecommerceModelSelectionKey(m)}
                        modelId={m.id}
                        providerName={m.sourceProfileName}
                        selected={
                          ecommerceModelSelectionKey(selectedModelConfig) ===
                          ecommerceModelSelectionKey(m)
                        }
                        onSelect={() => {
                          explicitModelSelection.current.image = true;
                          setSelectedModels((c) => ({
                            ...c,
                            image: ecommerceModelSelectionKey(m),
                          }));
                        }}
                      />
                    ))}
                  </div>
                )}
                {currentTool.media === "image" && (
                  <ImageParameterFields
                    parameters={imageParameters}
                    values={imageParams}
                    onChange={setImageParam}
                  />
                )}
                <div className="ec-section-heading">
                  <strong>02 · 使用场景</strong>
                  <small>平台与图片用途</small>
                </div>
                <div className="ecommerce-fields">
                  <label>
                    上架平台
                    <select
                      value={platform}
                      onChange={(event) => setPlatform(event.target.value)}
                    >
                      {ECOMMERCE_PLATFORMS.map((item) => (
                        <option key={item}>{item}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    市场地区
                    <select
                      value={market}
                      onChange={(event) => setMarket(event.target.value)}
                    >
                      <option>美国</option>
                      <option>中国</option>
                      <option>日本</option>
                    </select>
                  </label>
                  <label>
                    语言
                    <select
                      value={language}
                      onChange={(event) => setLanguage(event.target.value)}
                    >
                      {ECOMMERCE_LANGUAGES.map((item) => (
                        <option key={item}>{item}</option>
                      ))}
                    </select>
                  </label>
                  {currentTool.media === "image" ? (
                    <label>
                      图片用途
                      <select
                        value={creation.purpose}
                        onChange={(event) =>
                          setCreation((c) => ({
                            ...c,
                            purpose: event.target
                              .value as CreationPreferences["purpose"],
                          }))
                        }
                      >
                        {IMAGE_PURPOSES.map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : (
                    <>
                      <label>
                        视频时长
                        <select
                          aria-label="视频时长"
                          value={selectedVideoDuration}
                          onChange={(event) =>
                            setVideoDuration(event.target.value)
                          }
                        >
                          {videoDurations.map((option) => (
                            <option key={option.value} value={option.value}>
                              {option.label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        视频尺寸
                        <select
                          aria-label="视频尺寸"
                          value={selectedVideoSize}
                          onChange={(event) => setVideoSize(event.target.value)}
                        >
                          {videoConfig.sizeOptions.map((option) => (
                            <option key={option.value} value={option.value}>
                              {option.label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        视频比例
                        <select
                          aria-label="视频比例"
                          disabled={
                            Boolean(viduContract && !viduMix) ||
                            followsFirstFrame ||
                            Boolean(sizeRatio && /^\d+:\d+$/.test(sizeRatio))
                          }
                          value={effectiveVideoRatio}
                          onChange={(event) =>
                            setVideoRatio(event.target.value)
                          }
                        >
                          {[
                            ...new Set(
                              viduContract && !viduMix
                                ? ["adaptive"]
                                : happyWan
                                  ? HAPPYWAN_RATIOS
                                  : viduMix
                                    ? VIDU_MIX_RATIOS
                                    : ["16:9", "9:16", effectiveVideoRatio],
                            ),
                          ].map((value) => (
                            <option key={value} value={value}>
                              {value === "adaptive"
                                ? happyWan
                                  ? "自适应"
                                  : videoRatioLabel
                                : value === "auto"
                                  ? "自动"
                                  : value}
                            </option>
                          ))}
                        </select>
                        {followsFirstFrame && (
                          <small>
                            输出比例由第一张图片决定。横屏或竖屏视频请上传对应比例的首图。
                          </small>
                        )}
                      </label>
                    </>
                  )}
                </div>
                {currentTool.media === "video" && (
                  <EcommerceVideoParameters
                    parameters={videoParameters}
                    values={videoParams}
                    onChange={updateVideoParam}
                  />
                )}
                <div className="ec-platform-guide">
                  <div>
                    <strong>{platformGuide.label}</strong>
                    <span>建议 {platformGuide.ratio}</span>
                  </div>
                  <p>{platformGuide.guidance}</p>
                  <button
                    type="button"
                    disabled={
                      currentTool.media === "video" &&
                      (Boolean(viduContract && !viduMix) ||
                        followsFirstFrame ||
                        Boolean(sizeRatio && /^\d+:\d+$/.test(sizeRatio)))
                    }
                    onClick={() => {
                      if (currentTool.media === "video") {
                        setVideoRatio(platformGuide.ratio);
                        return;
                      }
                      const sizeOption = imageParameters
                        .find((p) => p.id === "size")
                        ?.options?.find(
                          (o) =>
                            o.value === platformGuide.ratio.replace(":", "x") ||
                            (platformGuide.ratio === "1:1" &&
                              o.value === "1024x1024"),
                        );
                      if (!sizeOption) {
                        setError(
                          "当前模型没有对应比例选项，请在生成参数中选择可用尺寸。",
                        );
                        return;
                      }
                      setCreation((c) => ({
                        ...c,
                        paramsByModel: {
                          ...c.paramsByModel,
                          [selectedModels.image]: {
                            ...imageParams,
                            size: sizeOption.value,
                            ...(platformGuide.opaque &&
                            imageParameters.some((p) => p.id === "background")
                              ? { background: "opaque" }
                              : {}),
                          },
                        },
                      }));
                      setError("");
                    }}
                  >
                    {currentTool.media === "video" && viduContract && !viduMix
                      ? "比例由参考图片和模型决定"
                      : currentTool.media === "video" && followsFirstFrame
                        ? "比例跟随首帧图片"
                        : currentTool.media === "video" &&
                            sizeRatio &&
                            /^\d+:\d+$/.test(sizeRatio)
                          ? "比例由视频尺寸决定"
                          : `应用建议比例${platformGuide.opaque ? "与背景" : ""}`}
                  </button>
                  <small>
                    建议会写入生成要求；上架前仍需按站点与品类检查成图。
                  </small>
                </div>
              </details>
              <label className="ecommerce-model-field">
                生成模型
                <select
                  key={activeModelType}
                  aria-label="生成模型"
                  value={
                    modelSelectionUnavailable
                      ? selectedModels[activeModelType]
                      : ecommerceModelSelectionKey(selectedModelConfig)
                  }
                  onChange={(event) => {
                    explicitModelSelection.current[activeModelType] = true;
                    setSelectedModels((current) => ({
                      ...current,
                      [activeModelType]: event.target.value,
                    }));
                  }}
                >
                  {modelSelectionUnavailable && (
                    <option value={selectedModels[activeModelType]} disabled>
                      之前选择暂不可用，请刷新或重新选择
                    </option>
                  )}
                  {normalizedModelOptions.map((model) => (
                    <option
                      key={ecommerceModelSelectionKey(model)}
                      value={ecommerceModelSelectionKey(model)}
                    >
                      {model.shortLabel || model.label || model.id}
                      {normalizedModelOptions.filter(
                        (other) => other.id === model.id,
                      ).length > 1
                        ? ` · ${model.sourceProfileName || model.sourceProfileId || "默认配置"}`
                        : ""}
                    </option>
                  ))}
                </select>
                <small hidden={currentTool.media === "image"}>
                  {selectedModelConfig?.description ||
                    `${activeModels.length} 个已配置${currentTool.media === "image" ? "图片" : "视频"}模型`}
                </small>
                <small
                  hidden={Boolean(
                    selectedInvocationPlan && !modelSelectionUnavailable,
                  )}
                  className={
                    selectedInvocationPlan && !modelSelectionUnavailable
                      ? "ecommerce-model-status"
                      : "ecommerce-model-status is-warning"
                  }
                >
                  {modelSelectionUnavailable
                    ? "已保留原选择；模型列表恢复前不会自动换用其他配置。"
                    : selectedInvocationPlan
                      ? `已配置：${selectedInvocationPlan.provider.profileName} · ${selectedInvocationPlan.binding.submitPath}`
                      : "未找到有效接口绑定，请刷新模型列表或重新保存创作配置"}
                </small>
              </label>
              {currentTool.media === "image" && (
                <div ref={plannerRef} hidden={creationMode !== "ai"}>
                  <EcommerceDesignPlanner
                    key={tool}
                    sessionKey={tool}
                    actionContainer={actionContainer}
                    active={creationMode === "ai"}
                    onManual={() =>
                      setCreationModes((c) => ({ ...c, [tool]: "manual" }))
                    }
                    facts={plannerFacts}
                    sourceKey={productIdentity.key}
                    sourceToken={productIdentity.token}
                    context={plannerContext}
                    files={files}
                    styleFiles={referenceKind === "person" ? [] : styleFiles}
                    artDirection={artDirection}
                    value={designDrafts[tool] || null}
                    imageModel={
                      selectedModel?.label ||
                      selectedModel?.id ||
                      selectedModelRef.modelId ||
                      "未选择模型"
                    }
                    generationBlocked={
                      busy
                        ? "当前有任务正在生成，请等待完成或暂停后再提交。"
                        : !jobState.ready
                          ? "正在读取生成记录…"
                          : modelSelectionUnavailable
                            ? "所选生图模型不可用，请检查模型配置。"
                            : !files.length
                              ? "请先上传商品原图。"
                              : imageInputError || outputPlanError || ""
                    }
                    generationError={error || jobState.storageError || ""}
                    onGenerate={generate}
                    onChange={(value) => {
                      ecommercePlannerSessions.setDraft(tool, value);
                      if (!value)
                        setCreationModes((c) => ({ ...c, [tool]: "manual" }));
                    }}
                  />
                </div>
              )}
              <div
                className="ecommerce-modules ecommerce-quick-options"
                hidden={creationMode === "ai" && currentTool.media === "image"}
              >
                <div className="ec-section-heading">
                  <strong>03 · 生成作品</strong>
                  <small>
                    {currentTool.media === "video"
                      ? "每条独立生成"
                      : "先选方向，再确认数量"}
                  </small>
                </div>
                {currentTool.media === "image" && !moduleTool && (
                  <div
                    className="ec-output-mode"
                    role="group"
                    aria-label="出图方式"
                  >
                    {(
                      [
                        ["combined", "合并优化", "所选要求作用于同一张图"],
                        ["separate", "分别出图", "每个方向生成独立作品"],
                      ] as const
                    ).map(([value, label, hint]) => (
                      <button
                        type="button"
                        key={value}
                        aria-pressed={outputMode === value}
                        onClick={() =>
                          setCreation((c) => ({
                            ...c,
                            modes: { ...c.modes, [tool]: value },
                          }))
                        }
                      >
                        <strong>{label}</strong>
                        <small>{hint}</small>
                      </button>
                    ))}
                  </div>
                )}
                <div className="ecommerce-modules__title">
                  <span>
                    <strong>
                      {currentTool.media === "video"
                        ? "视频共同要求"
                        : separateOutputs
                          ? "选择作品方向"
                          : "快捷优化项"}
                    </strong>
                    <em>
                      {separateOutputs && currentTool.media === "image"
                        ? "各方向分别出图"
                        : "多选共同生效，不增加数量"}
                    </em>
                  </span>
                  <button type="button" onClick={restoreQuickDefaults}>
                    恢复推荐
                  </button>
                </div>
                <div className="ecommerce-modules__grid">
                  {activeQuickOptions
                    .filter(
                      (option) =>
                        !["variation", "platform"].includes(option.id),
                    )
                    .map((option) => {
                      const required =
                        tool === "detail-page" && option.id === "hero";
                      const checked =
                        required || quickSelections[tool].has(option.id);
                      return (
                        <div
                          key={option.id}
                          className={`ec-direction-row ${checked ? "is-selected" : ""}`}
                        >
                          <button
                            type="button"
                            className={checked ? "is-selected" : ""}
                            aria-pressed={checked}
                            disabled={required}
                            onClick={() => toggleQuickOption(option.id)}
                          >
                            <span className="ecommerce-check">
                              {checked && <Check size={12} />}
                            </span>
                            <span>
                              <strong>{option.label}</strong>
                              <small>{option.hint}</small>
                            </span>
                          </button>
                          {checked &&
                            separateOutputs &&
                            currentTool.media === "image" &&
                            !(
                              tool === "product-set" && structure === "custom"
                            ) && (
                              <OutputCounter
                                label={`${option.label}数量`}
                                value={perOutputCounts[option.label] || 1}
                                onChange={(n) =>
                                  setCreation((c) => ({
                                    ...c,
                                    perOutput: {
                                      ...c.perOutput,
                                      [tool]: {
                                        ...perOutputCounts,
                                        [option.label]: n,
                                      },
                                    },
                                  }))
                                }
                              />
                            )}
                        </div>
                      );
                    })}
                </div>
              </div>
              {((tool === "product-set" && creationMode === "manual") ||
                tool === "video-replicate") && (
                <details className="ecommerce-advanced">
                  <summary>
                    更多设置 <span>按需调整</span>
                  </summary>
                  {tool === "product-set" && (
                    <div className="ecommerce-choice">
                      <strong>套图结构配置</strong>
                      <label>
                        <input
                          type="radio"
                          checked={structure === "smart"}
                          onChange={() => setStructure("smart")}
                        />
                        按所选模块<span>每个快捷优化模块生成一张独立图片</span>
                      </label>
                      <label>
                        <input
                          type="radio"
                          checked={structure === "custom"}
                          onChange={() => setStructure("custom")}
                        />
                        自定义配置<span>自由调整各类型图片数量</span>
                      </label>
                      {structure === "custom" && (
                        <div
                          className="ecommerce-counts"
                          aria-label="商品套图数量"
                        >
                          {(
                            [
                              ["whiteBackground", "白底图"],
                              ["scene", "场景图"],
                              ["sellingPoint", "卖点图"],
                              ["other", "其他图片"],
                            ] as const
                          ).map(([key, label]) => (
                            <label key={key}>
                              <span>{label}</span>
                              <input
                                type="number"
                                min={0}
                                max={12}
                                value={customCounts[key]}
                                onChange={(event) =>
                                  updateCustomCount(
                                    key,
                                    Number(event.target.value),
                                  )
                                }
                              />
                            </label>
                          ))}
                          <small>
                            共{" "}
                            {Object.values(customCounts).reduce(
                              (sum, count) => sum + count,
                              0,
                            )}{" "}
                            张，至少保留 1 张
                          </small>
                        </div>
                      )}
                    </div>
                  )}
                  {tool === "video-replicate" && (
                    <div className="ecommerce-choice">
                      <strong>视频复刻模式</strong>
                      <label>
                        <input
                          type="radio"
                          checked={videoMode === "商品替换优先"}
                          onChange={() => setVideoMode("商品替换优先")}
                        />
                        商品替换优先<span>参考原片生成，不能保证逐帧一致</span>
                      </label>
                      <label>
                        <input
                          type="radio"
                          checked={videoMode === "相似复刻"}
                          onChange={() => setVideoMode("相似复刻")}
                        />
                        相似复刻<span>复刻镜头和转场但保持差异</span>
                      </label>
                    </div>
                  )}
                </details>
              )}
              {currentTool.media === "image" && creationMode === "manual" && (
                <div className="ecommerce-plan" aria-label="本次生成计划">
                  <div className="ec-section-heading">
                    <strong>本次生成 {imagePlan.length} 张 · 逐张出图</strong>
                    <span className="ec-total">{imagePlan.length} 张</span>
                  </div>
                  {designDraft ? (
                    <div className="ec-output-list">
                      {designDraft.direction.modules
                        .filter((m) => m.selected)
                        .map((m) => (
                          <div key={m.id}>
                            <span>{m.label}</span>
                            <span>× {m.count}</span>
                          </div>
                        ))}
                    </div>
                  ) : tool === "product-set" && structure === "custom" ? (
                    <p>{imagePlan.map((item) => item.label).join(" · ")}</p>
                  ) : separateOutputs ? (
                    <div className="ec-output-list">
                      {baseImagePlan.map((item) => (
                        <div key={item.label}>
                          <span>
                            {item.label}
                            <small>
                              {ecommerceImageBrief(item.label).summary}
                            </small>
                          </span>
                          <span>× {perOutputCounts[item.label] || 1}</span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="ec-output-list">
                      <div>
                        <span>优化后的图片方案</span>
                        <OutputCounter
                          label="图片方案数量"
                          value={outputCount}
                          onChange={setOutputCount}
                        />
                      </div>
                    </div>
                  )}
                  <small>
                    商品保持一致，各方向独立构图。尺寸与参数请在要求中提供真实数据。
                  </small>
                  <small>每张单独请求和计费，完成后立即显示并保存。</small>
                </div>
              )}
              {currentTool.media === "video" && (
                <div className="ecommerce-plan" aria-label="本次视频计划">
                  <div className="ec-section-heading">
                    <strong>本次生成 {outputCount} 条视频</strong>
                    <OutputCounter
                      label="视频方案数量"
                      value={outputCount}
                      onChange={setOutputCount}
                    />
                  </div>
                  <p>全部应用上方要求，逐条生成不同方案。</p>
                  <small>每条单独请求和计费；失败暂停后续任务。</small>
                </div>
              )}
            </div>
            <div className="ec-action-dock">
              <div
                ref={setActionContainer}
                hidden={currentTool.media !== "image" || creationMode !== "ai"}
              />
              {currentTool.media === "image" &&
                (imageInputError || outputPlanError) && (
                  <p className="ecommerce-error" role="status">
                    {imageInputError || outputPlanError}
                  </p>
                )}
              {resultKind === "video" && videoInputError && (
                <p className="ecommerce-error" role="status">
                  {videoInputError}
                </p>
              )}
              {(error || jobState.storageError || videoState.storageError) && (
                <p className="ecommerce-error" role="alert">
                  {error || jobState.storageError || videoState.storageError}
                </p>
              )}
              <button
                className="ecommerce-generate"
                hidden={currentTool.media === "image" && creationMode === "ai"}
                disabled={
                  busy ||
                  modelSelectionUnavailable ||
                  (currentTool.media === "video" &&
                    (!videoState.ready || Boolean(videoInputError))) ||
                  (currentTool.media === "image" &&
                    (!jobState.ready ||
                      Boolean(imageInputError) ||
                      Boolean(outputPlanError))) ||
                  (currentTool.media === "image" && !files.length) ||
                  (currentTool.media === "video" &&
                    !files.length &&
                    !referenceVideo &&
                    !happyWan &&
                    !viduContract?.actions.includes("textGenerate")) ||
                  (!designDraft &&
                    tool === "product-set" &&
                    structure === "custom" &&
                    customTotal < 1)
                }
                onClick={() => void generate()}
              >
                {busy ? (
                  <>
                    <LoaderCircle className="spin" size={17} />
                    {generationStatus}
                  </>
                ) : (
                  <>
                    <Sparkles size={17} />
                    {currentTool.media === "video"
                      ? `生成 ${outputCount} 条视频`
                      : `生成 ${imagePlan.length} 张图片`}
                  </>
                )}
              </button>
              {Boolean(jobState.activeId) && resultKind === "image" && (
                <button
                  type="button"
                  className="ecommerce-stop"
                  onClick={() => ecommerceJobs.pause()}
                >
                  暂停生成
                </button>
              )}
              {videoBusy && (
                <button
                  type="button"
                  className="ecommerce-stop"
                  onClick={() => ecommerceVideos.pause()}
                >
                  停止等待视频
                </button>
              )}
            </div>
          </aside>
        </>
      )}
    </section>
  );
}

export default EcommerceWorkbench;
