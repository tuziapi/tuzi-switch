import { describe, expect, it } from 'vitest';
import fixture from './opentu-web-parameters-485876c1.json';
import { getCompatibleParams, getStaticModelsByType, type ModelType } from '../upstream/packages/drawnix/src/constants/model-config';

describe('committed web 485876c1 model parameters plus verified 844277bc MJ update', () => {
  for (const model of fixture.models) it(`${model.type}: ${model.id}`, () => {
    expect(getStaticModelsByType(model.type as ModelType).some(m => m.id === model.id)).toBe(true);
    const params = getCompatibleParams(model.id).map(({ compatibleModels, compatibleTags, ...param }) => param);
    // Web commit 844277bc added V9 immediately after the default version.
    const expected = model.params.map(param =>
      model.id === 'mj-imagine' && param.id === 'mj_v' && param.options
        ? { ...param, options: [param.options[0], { value: '9', label: 'V9' }, ...param.options.slice(1)] }
        : param
    );
    expect(params).toEqual(expected);
  });
  it('retains desktop legacy models', () => {
    expect(getCompatibleParams('gpt-image-2-1k').find(p => p.id === 'size')?.options).toHaveLength(4);
    expect(getCompatibleParams('gemini-omni-1.1-flash').find(p => p.id === 'duration')?.options?.map(o => o.value)).toEqual(['3','4','5','6','7','8','9','10']);
  });
});

import { normalizeSeedream55Params } from '../upstream/packages/drawnix/src/constants/seedream55-params';
import { seedream55GenerationBody } from '../upstream/packages/drawnix/src/services/model-adapters/seedream55';
import { sanitizeImageToolExtraParams } from '../upstream/packages/drawnix/src/services/ai-generation-preferences-service';

it('restores old Seedream proportions and tier, then sends both selections', () => {
  const model = 'doubao-seedream-5-5-261028';
  for (const tier of ['1k', '1.5k', '2k']) {
    const params = normalizeSeedream55Params(model, { size: '16x9', seedream_quality: tier, watermark: 'false' });
    expect(params).toEqual({ size: tier.toUpperCase(), aspect_ratio: '16x9', watermark: 'false' });
    expect(sanitizeImageToolExtraParams(model, { size: '16x9', seedream_quality: tier })).toMatchObject(paramsWithoutWatermark(params));
    const body = seedream55GenerationBody({ model, prompt: 'synthetic', params });
    expect(body).toMatchObject({ watermark: false, size: tier === '1k' ? '1280x720' : tier === '1.5k' ? '1920x1080' : '2560x1440' });
  }
});
function paramsWithoutWatermark({ watermark, ...params }: Record<string, string>) { return params; }

it('restores GPT 2.6 pixel presets as independent ratio and resolution', () => {
  expect(sanitizeImageToolExtraParams('gpt-image-2.6-flare', { size: '4096x4096' }))
    .toMatchObject({ size: '1x1', resolution: '4k' });
});
