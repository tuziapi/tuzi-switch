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
export interface CatalogEntry {
  id: string;
  kind: MarketplaceKind;
  name: string;
  originalName: string;
  description: string;
  categories: Category[];
  author: string;
  source: string;
  license: string;
  checkedAt: string;
  verification: "source" | "package" | "protocol" | "template";
  verificationNote: string;
  requirements: string[];
  example: string;
  featured?: boolean;
  mcp?: {
    package: string;
    version: string;
    args?: string[];
    env?: string[];
    directory?: boolean;
    node: string;
  };
  skill?: { repo: string; revision: string; directory: string; sha256: string };
  prompt?: { content: string; variables: string[] };
}
