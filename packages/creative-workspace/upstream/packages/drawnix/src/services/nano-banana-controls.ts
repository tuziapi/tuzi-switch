import { NANO_BANANA_3_MODEL_ID } from '../constants/nano-banana';
import { isTuziCompatibleBaseUrl } from './provider-routing/tuzi-api-endpoints';
import type { ProviderModelBinding, ResolvedProviderContext } from './provider-routing/types';
import type { ModelRef } from '../utils/settings-manager';

interface BananaRoute {
  baseUrl?: string;
  protocol?: string | null;
  provider?: ResolvedProviderContext | null;
  binding?: ProviderModelBinding | null;
}

export function supportsBananaControls(
  model: string,
  ref: ModelRef | null | undefined,
  route?: BananaRoute | null
): boolean {
  if (!route || model !== NANO_BANANA_3_MODEL_ID) return false;
  const { binding, provider } = route;
  const profile = provider?.profileId || binding?.profileId;
  return (route.protocol ?? binding?.protocol) === 'google.generateContent' &&
    (!binding || (binding.protocol === 'google.generateContent' &&
      binding.requestSchema !== 'openai.async.image.form' &&
      (!binding.modelId || binding.modelId === model) &&
      (!binding.profileId || binding.profileId === profile))) &&
    (!ref || (ref.modelId === model && ref.profileId === profile)) &&
    isTuziCompatibleBaseUrl(route.baseUrl || provider?.baseUrl) &&
    (!provider || isTuziCompatibleBaseUrl(provider.baseUrl));
}

export function requireBananaRoute(
  model: string,
  ref: ModelRef | null | undefined,
  route?: BananaRoute | null
): void {
  if (!supportsBananaControls(model, ref, route)) {
    throw new Error('Nano Banana 3 高级控制需要原供应商的兔子 Gemini 原生接口，请重新选择分组');
  }
}
