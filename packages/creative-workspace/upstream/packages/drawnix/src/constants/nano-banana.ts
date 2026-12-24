export const NANO_BANANA_3_MODEL_ID = 'gemini-nano-banana-3';
export const NANO_BANANA_3_IMAGE_SIZES = ['1K', '2K', '4K', '8K'] as const;

export function usesNanoBananaImageBinding(modelId: string): boolean {
  return modelId === 'gemini-nano-banana-2.1' || modelId === NANO_BANANA_3_MODEL_ID;
}

export function getNanoBanana3ImageSize(value: unknown): (typeof NANO_BANANA_3_IMAGE_SIZES)[number] {
  if (value === undefined) return '1K';
  const size = typeof value === 'string' ? value.trim().toUpperCase() : '';
  const supported = NANO_BANANA_3_IMAGE_SIZES.find((tier) => tier === size);
  if (!supported) throw new Error('Nano Banana 3 分辨率必须为 1K、2K、4K 或 8K');
  return supported;
}

/** This desktop batch exposes only the verified Tuzi native contract. */
export function isNanoBananaUpscale(model: unknown, params?: Record<string, unknown>): boolean {
  return model === NANO_BANANA_3_MODEL_ID && params?.bananaOperation === 'UPSCALE';
}

export function hasBananaControls(params?: Record<string, unknown>, maskImage?: string): boolean {
  return !!(maskImage || ['bananaOperation', 'bananaBackground', 'bananaThinking', 'bananaSearch', 'bananaMedia'].some(key => params?.[key] !== undefined && params[key] !== ''));
}

export function validateBananaControls(
  model: string,
  params: Record<string, unknown> = {},
  images: string[] = [],
  aspectRatio?: string,
  maskImage?: string
): { imageSize: string; background?: string; operation?: string } {
  const upscale = isNanoBananaUpscale(model, params);
  const imageSize = getNanoBanana3ImageSize(params.imageSize ?? params.resolution ?? (upscale ? '2K' : '1K'));
  function choice(value: unknown, allowed: string[], label: string): string | undefined {
    if (value === undefined || value === '') return undefined;
    if (typeof value !== 'string' || !allowed.includes(value)) throw new Error(`Nano Banana 3 ${label}选项无效`);
    return value;
  }
  const background = choice(params.bananaBackground, ['AUTO', 'OPAQUE', 'TRANSPARENT'], '背景');
  const operation = choice(params.bananaOperation, ['UPSCALE'], '操作');
  if (maskImage || params.maskImage || params.mask_image) throw new Error('当前 Nano Banana 3 服务端不支持蒙版');
  if (['bananaThinking', 'bananaSearch', 'bananaMedia'].some(key => params[key] !== undefined && params[key] !== '')) {
    throw new Error('当前 Nano Banana 3 渠道尚未验证思考、搜索和视频/PDF 输入，请移除这些设置');
  }
  if (images.length > 14) throw new Error('Nano Banana 3 最多支持 14 张参考图');
  if (upscale && (images.length !== 1 || typeof images[0] !== 'string' || !images[0].trim() || imageSize === '1K')) throw new Error('Nano Banana 3 放大需要一张原图及 2K、4K 或 8K 目标');
  if (upscale && [aspectRatio, params.size, params.aspectRatio, params.aspect_ratio].some(ratio => ratio && ratio !== 'auto')) throw new Error('Nano Banana 3 放大保持原图比例，请选择自动比例');
  return { imageSize, background, operation };
}
