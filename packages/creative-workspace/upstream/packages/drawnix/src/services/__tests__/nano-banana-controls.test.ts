import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getCompatibleParams } from '../../constants/model-config';
import { updateBananaSelection, withBananaControls } from '../../components/ai-input-bar/nano-banana-controls';
import { parseAIInput } from '../../utils/ai-input-parser';
import { validateGenerationParams } from '../../utils/validation-utils';
import { TaskType } from '../../types/task.types';
import { imageGenerationTool } from '../../mcp/tools/image-generation';

const { plan, enqueue, generate } = vi.hoisted(() => ({
  plan: vi.fn(), enqueue: vi.fn(), generate: vi.fn(),
}));
vi.mock('../provider-routing', async importOriginal => ({
  ...await importOriginal<typeof import('../provider-routing')>(), resolveInvocationPlanFromRoute: plan,
}));
vi.mock('../task-queue', () => ({ taskQueueService: { createTask: enqueue } }));
vi.mock('../model-adapters', () => ({
  getAdapterContextFromSettings: () => plan(),
  resolveAdapterForInvocation: () => ({ kind: 'image', generateImage: generate }),
}));

const model = 'gemini-nano-banana-3';
const ref = { modelId: model, profileId: 'primary' };
const provider = { profileId: 'primary', baseUrl: 'https://api.tu-zi.com/v1' };
const binding = { ...ref, protocol: 'google.generateContent' };
const params = { bananaOperation: 'UPSCALE', imageSize: '4K' };
const referenceImages = ['https://example.test/synthetic.png'];

describe('Nano Banana 3 desktop contract', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    plan.mockReturnValue({ provider, binding });
    enqueue.mockReturnValue({ id: 'synthetic' });
    generate.mockResolvedValue({ url: 'https://example.test/result.png' });
  });

  it('only offers controls on the selected native profile, leaving the shared catalog unchanged', () => {
    expect(imageGenerationTool.inputSchema.required ?? []).not.toContain('prompt');
    const base = getCompatibleParams(model);
    const menu = () => withBananaControls(base, ref);
    expect(menu().map(p => p.id)).toEqual(['size', 'imageSize', 'bananaBackground', 'bananaOperation']);
    expect(menu().at(-1)?.options?.map(o => o.value)).toEqual(['', 'UPSCALE']);
    expect(base.map(p => p.id)).toEqual(['size', 'imageSize']);
    for (const other of [
      null,
      { provider, binding: { ...binding, modelId: 'gemini-nano-banana-2.1' } },
      { provider, binding: { ...binding, protocol: 'openai.images.generations' } },
      { provider: { ...provider, baseUrl: 'https://example.test' }, binding },
      { provider: { ...provider, profileId: 'other' }, binding },
      { provider: { ...provider, profileId: 'other' }, binding: { ...binding, profileId: 'other' } },
    ]) {
      plan.mockReturnValue(other);
      expect(menu()).toEqual(base);
    }
  });

  it('switches to automatic ratio and at least 2K, leaving upscale on incompatible selections', () => {
    const next = updateBananaSelection({ ...params, size: '3x2', imageSize: '1K' }, 'bananaOperation');
    expect(next).toEqual({ ...params, size: 'auto', imageSize: '2K' });
    expect(updateBananaSelection(params, 'bananaOperation').imageSize).toBe('4K');
    expect(updateBananaSelection({ ...next, imageSize: '1K' }, 'imageSize')).not.toHaveProperty('bananaOperation');
    expect(updateBananaSelection({ ...next, size: '3x2' }, 'size')).not.toHaveProperty('bananaOperation');
  });

  it('parses the original without adding a synthetic prompt and validates restored tasks', () => {
    const parsed = parseAIInput('', { images: referenceImages, texts: [], videos: [], graphics: [] }, {
      generationType: 'image', modelId: model, modelRef: ref, params: { ...params, size: 'auto' },
    });
    expect(parsed).toMatchObject({ prompt: '', size: 'auto', extraParams: params });
    const task = { modelRef: ref, prompt: '', referenceImages, params };
    expect(validateGenerationParams(task, TaskType.IMAGE).valid).toBe(true);
    expect(validateGenerationParams({ ...task, referenceImages: [] }, TaskType.IMAGE).valid).toBe(false);
    expect(validateGenerationParams({ model, prompt: 'legacy' }, TaskType.IMAGE).valid).toBe(true);
    expect(validateGenerationParams({ model, prompt: '' }, TaskType.IMAGE).valid).toBe(false);
  });

  it.each(['async', 'queue'] as const)('passes only valid prompt-free upscale through MCP %s', async mode => {
    const input = { modelRef: ref, referenceImages, params };
    for (const invalid of [{ referenceImages: [] }, { size: '1x1' }, { params: {} }, { params: { ...params, imageSize: '1K' } }]) {
      expect((await imageGenerationTool.execute({ ...input, ...invalid }, { mode })).success).toBe(false);
    }
    expect(enqueue).not.toHaveBeenCalled();
    expect(generate).not.toHaveBeenCalled();
    expect(await imageGenerationTool.execute(input, { mode })).toMatchObject({ success: true });
    const payload = mode === 'queue' ? enqueue.mock.calls[0][0] : generate.mock.calls[0][1];
    expect(payload).toMatchObject({ ...input, model, size: 'auto', prompt: '' });
  });
});
