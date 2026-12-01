import type { WorkspaceTool } from "@/config/workspace";

export type MarketplaceKind = "mcp" | "skill" | "prompt";
export type Category =
  | "ecommerce"
  | "video"
  | "design"
  | "slides"
  | "office"
  | "finance"
  | "research"
  | "marketing"
  | "development"
  | "automation";
export const categories: Record<Category, string> = {
  ecommerce: "电商运营",
  video: "视频制作",
  design: "图片与设计",
  slides: "PPT 演示",
  office: "办公效率",
  finance: "金融分析",
  research: "搜索与研究",
  marketing: "营销增长",
  development: "编程开发",
  automation: "自动化",
};
export const videoUseCases = {
  product: "商品宣传",
  article: "文章转视频",
  editing: "字幕与剪辑",
  generation: "AI 镜头生成",
} as const;
export const videoExecutionLabels = {
  local: "本地制作 · 需运行环境",
  service: "外部服务 · 需配置与额度",
  writing: "脚本与分镜 · 不直接生成视频",
} as const;
export interface CatalogEntry {
  id: string;
  kind: MarketplaceKind;
  name: string;
  originalName: string;
  description: string;
  categories: Category[];
  author: string;
  source: string;
  references?: { title: string; url: string; note: string }[];
  license: string;
  checkedAt: string;
  verification: "source" | "package" | "protocol" | "template";
  verificationNote: string;
  requirements: string[];
  example: string;
  featured?: boolean;
  supportedTools?: WorkspaceTool[];
  video?: {
    useCases: (keyof typeof videoUseCases)[];
    execution: keyof typeof videoExecutionLabels;
  };
  mcp?: {
    package: string;
    version: string;
    args?: string[];
    env?: string[];
    credentialGuides?: Record<
      string,
      {
        provider: string;
        url: string;
        steps: string;
        connection: string;
      }
    >;
    directory?: boolean;
    node: string;
  };
  skill?: { repo: string; revision: string; directory: string; sha256: string };
  prompt?: {
    purpose: "task" | "personalization";
    content: string;
    variables: string[];
    testCriteria?: string;
  };
}
