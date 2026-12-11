/** Upgrade the old desktop ratio/quality pair without changing saved intent. */
export function normalizeSeedream55Params(modelId: string, params: Record<string, string>): Record<string, string> {
  if (modelId !== 'doubao-seedream-5-5-261028') return params;
  const size = params.size?.trim();
  const tier = params.seedream_quality?.toUpperCase();
  const resolution = tier && ['1K', '1.5K', '2K'].includes(tier) ? tier : '2K';
  const legacyRatio = /^(1x1|16x9|9x16|3x2|2x3|4x3|3x4|21x9)$/.test(size?.replace(':', 'x') || '');
  const { seedream_quality: _legacy, ...rest } = params;
  if (legacyRatio) return { ...rest, size: resolution, aspect_ratio: params.aspect_ratio || size!.replace(':', 'x') };
  if (!size || size === 'auto') return { ...rest, size: resolution, aspect_ratio: params.aspect_ratio || '1x1' };
  return { ...rest, size: size.toUpperCase(), aspect_ratio: params.aspect_ratio || '1x1' };
}
