import type { ParamConfig } from '../../constants/model-config';
import { NANO_BANANA_3_MODEL_ID, isNanoBananaUpscale } from '../../constants/nano-banana';
import { supportsBananaControls } from '../../services/nano-banana-controls';
import { resolveInvocationPlanFromRoute } from '../../services/provider-routing';
import type { ModelRef } from '../../utils/settings-manager';

// Keep route-specific choices out of the shared catalog used by batch and chat.
const controls: ParamConfig[] = [
  {
    id: 'bananaBackground',
    label: '背景',
    shortLabel: '背景',
    valueType: 'enum',
    options: [
      { value: '', label: '默认' },
      { value: 'AUTO', label: '自动' },
      { value: 'OPAQUE', label: '不透明' },
      { value: 'TRANSPARENT', label: '透明' },
    ],
    compatibleModels: [NANO_BANANA_3_MODEL_ID],
    modelType: 'image',
  },
  {
    id: 'bananaOperation',
    description: '放大需一张原图，保持原比例，可选 2K、4K 或 8K。',
    label: '操作',
    shortLabel: '操作',
    valueType: 'enum',
    options: [
      { value: '', label: '生成 / 编辑' },
      { value: 'UPSCALE', label: '放大' },
    ],
    compatibleModels: [NANO_BANANA_3_MODEL_ID],
    modelType: 'image',
  },
];

export function withBananaControls(params: ParamConfig[], ref?: ModelRef | null): ParamConfig[] {
  const plan = resolveInvocationPlanFromRoute('image', ref || NANO_BANANA_3_MODEL_ID);
  return supportsBananaControls(NANO_BANANA_3_MODEL_ID, ref, plan)
    ? [...params, ...controls] : params;
}

export function updateBananaSelection(next: Record<string, string>, changed: string) {
  if (!isNanoBananaUpscale(NANO_BANANA_3_MODEL_ID, next)) return next;
  if ((changed === 'imageSize' && next.imageSize === '1K') ||
      (changed === 'size' && next.size && next.size !== 'auto')) {
    const ordinary = { ...next };
    delete ordinary.bananaOperation;
    return ordinary;
  }
  return { ...next, size: 'auto', imageSize: !next.imageSize || next.imageSize === '1K' ? '2K' : next.imageSize };
}
