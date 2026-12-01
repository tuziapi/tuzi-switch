/** Generic size references, not institution-certified submission rules. */
export const PHOTO_SIZES = [
  { id: "small-one", name: "小一寸", width: 22, height: 32 },
  { id: "one", name: "一寸", width: 25, height: 35 },
  { id: "large-one", name: "大一寸", width: 33, height: 48 },
  { id: "small-two", name: "小二寸", width: 35, height: 45 },
  { id: "two", name: "二寸", width: 35, height: 49 },
  { id: "large-two", name: "大二寸", width: 35, height: 53 },
  { id: "26x32", name: "26 × 32 mm", width: 26, height: 32 },
  { id: "30x40", name: "30 × 40 mm", width: 30, height: 40 },
  { id: "33x48", name: "33 × 48 mm", width: 33, height: 48 },
  { id: "35x45", name: "35 × 45 mm", width: 35, height: 45 },
  { id: "40x50", name: "40 × 50 mm", width: 40, height: 50 },
  { id: "45x55", name: "45 × 55 mm", width: 45, height: 55 },
  { id: "50x50", name: "50 × 50 mm", width: 50, height: 50 },
  { id: "2x2in", name: "2 × 2 英寸", width: 50.8, height: 50.8 },
  { id: "custom", name: "自定义尺寸", width: 25, height: 35 },
] as const;
export const PURPOSES = [
  {
    id: "general",
    name: "通用证件照",
    note: "按实际提交要求选择尺寸和底色。",
    strict: false,
  },
  {
    id: "identity",
    name: "身份证 / 通行证",
    note: "部分用途须现场采集或照片回执。本功能不生成回执，也不保证生成式照片被受理。",
    strict: true,
  },
  {
    id: "passport",
    name: "护照 / 签证 / 居留",
    note: "请核对国家、签发机构及申请类型。若要求未编辑原照，请使用原图裁切，不使用 AI 结果。",
    strict: true,
  },
  {
    id: "exam",
    name: "考试 / 资格报名",
    note: "按当年报名系统填写像素、背景、格式及文件大小；通用寸照不等于报名规格。",
    strict: true,
  },
  {
    id: "school",
    name: "入学 / 学籍 / 毕业",
    note: "先核对学校或采集机构要求；有指定采集渠道时以该渠道为准。",
    strict: true,
  },
  {
    id: "driving",
    name: "驾驶证 / 职业证件",
    note: "请核对办理地区的采集方式和尺寸，本功能不提供合规回执。",
    strict: true,
  },
  {
    id: "work",
    name: "工牌 / 员工档案",
    note: "可按单位要求设置服装、背景和尺寸。",
    strict: false,
  },
  {
    id: "resume",
    name: "求职简历 / 商务形象",
    note: "可选择服装与自然修饰；请核对结果是否仍真实体现本人。",
    strict: false,
  },
  {
    id: "child",
    name: "儿童 / 婴幼儿",
    note: "保持真实年龄和面部特征，不生成成人妆容或成人体态。具体证件另核对年龄规则。",
    strict: false,
  },
  {
    id: "custom",
    name: "自定义用途",
    note: "可在补充要求中填写单位、地区、年龄、衣着和构图要求。",
    strict: false,
  },
] as const;
export const OUTFITS = [
  {
    id: "original",
    name: "保留原衣服",
    prompt: "完整保留参考人物原有衣服、衣领、纹理和颜色，不换装",
  },
  {
    id: "suit",
    name: "商务西装",
    prompt: "合身的单排扣商务西装，简洁衬衫，肩颈自然",
  },
  {
    id: "suit-tie",
    name: "西装＋领带",
    prompt: "合身商务西装、衬衫和简洁纯色领带，领结居中，衣领自然",
  },
  {
    id: "shirt",
    name: "简洁衬衫",
    prompt: "简洁挺括的有领衬衫，领口自然，纽扣完整，无品牌标识",
  },
  {
    id: "blouse",
    name: "柔和衬衣",
    prompt: "简洁柔和的商务衬衣，领口端正，无复杂装饰",
  },
  {
    id: "knit",
    name: "针织上衣",
    prompt: "简洁纯色圆领针织上衣，面料自然，无图案",
  },
  {
    id: "polo",
    name: "Polo 衫",
    prompt: "简洁纯色有领 Polo 衫，无标志，衣领平整",
  },
  {
    id: "casual",
    name: "商务休闲",
    prompt: "简洁商务休闲外套和纯色内搭，轮廓自然，无标志",
  },
  {
    id: "child",
    name: "儿童日常服",
    prompt: "符合原图真实年龄的简洁儿童日常上衣，不成人化，不添加校徽",
  },
  {
    id: "custom",
    name: "自定义服装",
    prompt: "仅按用户服装描述换装，不创造制服徽章或身份标识",
  },
] as const;
export const BACKGROUNDS = [
  { name: "白色", value: "#ffffff" },
  { name: "浅蓝", value: "#d9eaff" },
  { name: "蓝色", value: "#438edb" },
  { name: "红色", value: "#d9363e" },
  { name: "浅灰", value: "#e8e8e8" },
  { name: "暖灰", value: "#e8e2da" },
] as const;
export type PhotoRecipe = {
  version: 1;
  purpose: string;
  sizeId: string;
  unit: "mm" | "px";
  width: number;
  height: number;
  dpi: number;
  background: string;
  outfit: string;
  clothingColor: string;
  clothingDetail: string;
  expression: "neutral" | "soft";
  retouch: "none" | "natural";
  age: "original" | "child" | "infant";
  headPercent: number;
  topPercent: number;
  notes: string;
  format: "jpeg" | "png";
  minKB: number;
  maxKB: number;
};
export type PhotoCrop = {
  zoom: number;
  x: number;
  y: number;
  rotation: number;
};
export const DEFAULT_CROP: PhotoCrop = { zoom: 1, x: 0.5, y: 0.5, rotation: 0 };
export const DEFAULT_RECIPE: PhotoRecipe = {
  version: 1,
  purpose: "general",
  sizeId: "one",
  unit: "mm",
  width: 25,
  height: 35,
  dpi: 300,
  background: "#ffffff",
  outfit: "original",
  clothingColor: "深蓝",
  clothingDetail: "",
  expression: "neutral",
  retouch: "none",
  age: "original",
  headPercent: 68,
  topPercent: 8,
  notes: "",
  format: "jpeg",
  minKB: 0,
  maxKB: 0,
};
export function photoDimensions(r: PhotoRecipe) {
  const factor = r.unit === "mm" ? r.dpi / 25.4 : 1;
  return {
    width: Math.round(r.width * factor),
    height: Math.round(r.height * factor),
  };
}
export function photoMillimeters(r: PhotoRecipe) {
  return r.unit === "mm"
    ? { width: r.width, height: r.height }
    : { width: (r.width * 25.4) / r.dpi, height: (r.height * 25.4) / r.dpi };
}
export function validateRecipe(r: PhotoRecipe): string[] {
  const errors: string[] = [];
  if (r.version !== 1 || !["mm", "px"].includes(r.unit))
    errors.push("不支持的照片规格版本。");
  if (
    !PURPOSES.some((p) => p.id === r.purpose) ||
    !PHOTO_SIZES.some((p) => p.id === r.sizeId)
  )
    errors.push("请选择有效的用途和尺寸。");
  if (
    !Number.isFinite(r.dpi) ||
    r.dpi < 72 ||
    r.dpi > 600 ||
    !Number.isInteger(r.dpi)
  )
    errors.push("DPI 须为 72–600 的整数。");
  if (![r.width, r.height].every((n) => Number.isFinite(n) && n > 0))
    errors.push("宽高必须大于 0。");
  const { width, height } = photoDimensions(r);
  if (
    ![width, height].every((n) => Number.isFinite(n) && n >= 100 && n <= 4096)
  )
    errors.push("导出宽高须各为 100–4096 像素。");
  if (r.unit === "px" && ![r.width, r.height].every(Number.isInteger))
    errors.push("像素宽高须为整数。");
  if (!/^#[0-9a-f]{6}$/i.test(r.background))
    errors.push("请选择有效的背景颜色。");
  if (!OUTFITS.some((o) => o.id === r.outfit))
    errors.push("请选择有效的服装。");
  if (r.outfit === "custom" && !r.clothingDetail.trim())
    errors.push("请填写自定义服装描述。");
  if (
    ![r.headPercent, r.topPercent].every(Number.isFinite) ||
    r.headPercent < 45 ||
    r.headPercent > 80 ||
    r.topPercent < 3 ||
    r.topPercent > 15 ||
    r.headPercent + r.topPercent > 90
  )
    errors.push("请检查头部比例与顶部留白。");
  if (!["jpeg", "png"].includes(r.format)) errors.push("请选择 JPG 或 PNG。");
  if (
    ![r.minKB, r.maxKB].every(
      (n) => Number.isFinite(n) && n >= 0 && n <= 20480,
    ) ||
    (r.maxKB > 0 && r.minKB > r.maxKB)
  )
    errors.push("文件大小范围无效，0 表示不限。");
  if (
    r.notes.length > 1500 ||
    r.clothingDetail.length > 200 ||
    r.clothingColor.length > 30
  )
    errors.push("补充描述过长。");
  if (
    !["neutral", "soft"].includes(r.expression) ||
    !["none", "natural"].includes(r.retouch) ||
    !["original", "child", "infant"].includes(r.age)
  )
    errors.push("人像选项无效。");
  return errors;
}
export function readRecipe(value: unknown): PhotoRecipe | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (v.version !== 1) return null;
  // Whitelist keys: no unrelated metadata or credentials can enter a photo recipe.
  const result = Object.fromEntries(
    Object.entries(DEFAULT_RECIPE).map(([key, fallback]) => [
      key,
      typeof v[key] === typeof fallback ? v[key] : fallback,
    ]),
  ) as PhotoRecipe;
  return validateRecipe(result).length ? null : result;
}
export function photoPrompt(r: PhotoRecipe, variant: number) {
  const errors = validateRecipe(r);
  if (errors.length) throw new Error(errors[0]);
  const purpose = PURPOSES.find((p) => p.id === r.purpose)!;
  const outfit = OUTFITS.find((o) => o.id === r.outfit)!;
  const size = photoDimensions(r);
  return [
    "根据唯一一张人物参考照片制作一张写实证件风格照片。参考图是唯一身份依据，不得生成其他人或混合身份。",
    "保持本人五官、脸型、肤色、年龄、发际线、耳朵和显著特征，不瘦脸、不放大眼睛、不变白、不添加不存在的身体特征。",
    `用途：${purpose.name}。目标成品 ${size.width}×${size.height} 像素，宽高比 ${size.width}:${size.height}。只输出单人单张照片，不拼版，不加文字、水印、边框或尺寸标记。`,
    `正面平视镜头，头部居中，双肩自然水平；保留完整头发和下巴，头顶至下巴约占画面高度 ${r.headPercent}%，头顶留白约 ${r.topPercent}%，肩部自然进入画面。`,
    `纯色背景 ${r.background}，不使用渐变、纹理、装饰或强阴影；光线均匀柔和，发丝边缘自然。`,
    `服装：${outfit.prompt}。${r.outfit !== "original" ? `服装主色：${r.clothingColor}；只调整衣服，颈部与肤色保持原样。${r.clothingDetail}` : ""}`,
    r.expression === "neutral"
      ? "自然中性表情，双眼自然睁开，闭嘴，不露齿。"
      : "自然轻微微笑，不露齿，保持真实面容。",
    r.retouch === "none"
      ? "保留真实皮肤纹理，不磨皮、不修脸、不改变痣或疤痕。"
      : "只做轻微光线与肤质优化，保留毛孔和显著特征，不改变五官。",
    r.age === "original"
      ? "保留参考照片的真实年龄。"
      : r.age === "child"
        ? "这是儿童照片，保留儿童原有体态，不成人化、不化成人妆。"
        : "这是婴幼儿照片，保留真实婴幼儿特征，不成人化，不添加支撑者的手或道具。",
    "保留原有宗教头饰；眼镜、饰品若需调整，仅遵循用户明确要求，不凭空添加。",
    `用户补充要求：${r.notes.trim() || "无"}。以上身份保持约束仍须遵守。`,
    `本次为第 ${variant} 张独立候选，细微调整自然光线，不改变人物身份或规格。`,
  ].join("\n");
}
