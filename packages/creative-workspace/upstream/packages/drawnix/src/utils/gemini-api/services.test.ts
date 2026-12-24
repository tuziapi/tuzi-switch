import { beforeEach, describe, expect, it, vi } from 'vitest';
import { generateImageDirect, normalizeAspectRatio, sendChatWithGemini } from './services';
import { providerTransport, readProviderResponseJson } from '../../services/provider-routing';

const mocks = vi.hoisted(() => ({
  callApiWithRetry: vi.fn(),
  callGoogleGenerateContentRaw: vi.fn(),
  providerTransportSend: vi.fn(),
  readProviderResponseJson: vi.fn(),
  readProviderResponseText: vi.fn(),
}));

vi.mock('./apiCalls', () => ({
  callApiWithRetry: mocks.callApiWithRetry,
  callApiStreamRaw: vi.fn(),
  callGoogleGenerateContentRaw: mocks.callGoogleGenerateContentRaw,
  callVideoApiStreamRaw: vi.fn(),
}));

vi.mock('../settings-manager', () => ({
  resolveInvocationRoute: vi.fn(() => ({
    apiKey: 'secret',
    baseUrl: 'https://api.example.com',
    modelId: 'text-model',
    providerType: 'custom',
  })),
  settingsManager: {
    waitForInitialization: vi.fn(async () => undefined),
  },
}));

vi.mock('../../services/provider-routing', () => ({
  providerTransport: { send: (...args: unknown[]) => mocks.providerTransportSend(...args) },
  readProviderResponseJson: (...args: unknown[]) => mocks.readProviderResponseJson(...args),
  readProviderResponseText: (...args: unknown[]) => mocks.readProviderResponseText(...args),
  resolveInvocationPlanFromRoute: vi.fn(() => null),
}));

vi.mock('./auth', () => ({
  validateAndEnsureConfig: vi.fn(async (config) => config),
}));

vi.mock('../../services/media-executor/llm-api-logger', () => ({
  startLLMApiLog: vi.fn(() => 'log-1'),
  completeLLMApiLog: vi.fn(),
  failLLMApiLog: vi.fn(),
}));

describe('normalizeAspectRatio', () => {
  it('preserves canonical Gemini aspect ratio enums', () => {
    expect(normalizeAspectRatio('21x9')).toBe('21:9');
    expect(normalizeAspectRatio('16x9')).toBe('16:9');
    expect(normalizeAspectRatio('9x16')).toBe('9:16');
  });

  it('normalizes pixel sizes to reduced aspect ratios', () => {
    expect(normalizeAspectRatio('1280x720')).toBe('16:9');
    expect(normalizeAspectRatio('1024x1792')).toBe('4:7');
  });

  it('returns ratio strings as-is', () => {
    expect(normalizeAspectRatio('21:9')).toBe('21:9');
    expect(normalizeAspectRatio('auto')).toBeUndefined();
  });
});

describe('Nano Banana 2.1 generateContent', () => {
  const config = {
    baseUrl: 'https://api.tu-zi.com/v1', apiKey: 'test-key',
    modelName: 'gemini-nano-banana-2.1', protocol: 'google.generateContent' as const,
  };
  beforeEach(() => {
    mocks.callGoogleGenerateContentRaw.mockReset();
    mocks.providerTransportSend.mockReset();
    mocks.readProviderResponseJson.mockReset();
    mocks.readProviderResponseText.mockReset();
    mocks.callGoogleGenerateContentRaw.mockResolvedValue({
      choices: [{ message: { content: 'https://example.com/final.jpg' } }],
    });
    mocks.providerTransportSend.mockResolvedValue(
      new Response(JSON.stringify({ data: [{ url: 'https://example.com/final.jpg' }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    mocks.readProviderResponseJson.mockImplementation((response: Response) => response.json());
    mocks.readProviderResponseText.mockImplementation((response: Response) => response.text());
  });

  it('rejects an invalid Nano Banana 3 tier or too many references before submission', async () => {
    const name = 'gemini-nano-banana-3';
    for (const [options, message] of [
      [{ params: { imageSize: '16K' } }, '分辨率'],
      [{ image: Array(15).fill('https://example.com/ref.png') }, '14'],
    ] as const) {
      await expect(generateImageDirect('edit', options, name, undefined, { ...config, modelName: name })).rejects.toThrow(message);
    }
    expect(mocks.callGoogleGenerateContentRaw).not.toHaveBeenCalled();
  });

  it('defaults prompt-free upscale to 2K without an aspect ratio', async () => {
    const modelName = 'gemini-nano-banana-3';
    await generateImageDirect('', { image: 'https://example.com/a.png', params: { bananaOperation: 'UPSCALE' } }, modelName, undefined, { ...config, modelName });
    expect(mocks.callGoogleGenerateContentRaw.mock.calls[0][2].generationConfig.imageConfig).toEqual({ imageSize: '2K', task: 'UPSCALE' });
    expect(mocks.callGoogleGenerateContentRaw.mock.calls[0][2].bananaOutput).toBe(true);
  });

  it.each([
    { bananaBackground: 'transparent' },
    { bananaOperation: 'SVG_LAYERING' },
    { bananaOperation: 'UPSCALE', imageSize: '1K' },
    { bananaOperation: 'RASTER_LAYERS' },
    { bananaThinking: 'HIGH' }, { bananaSearch: 'web' }, { bananaMedia: '[]' },
  ])('rejects unsupported or contradictory Nano Banana 3 controls %j before POST', async params => {
    const modelName = 'gemini-nano-banana-3';
    await expect(generateImageDirect('edit', { image: 'https://example.com/a.png', params }, modelName, undefined, { ...config, modelName })).rejects.toThrow();
    expect(mocks.callGoogleGenerateContentRaw).not.toHaveBeenCalled();
    expect(mocks.providerTransportSend).not.toHaveBeenCalled();
  });

  it.each([
    { baseUrl: 'https://example.test', protocol: 'google.generateContent' },
    { baseUrl: 'https://api.tu-zi.com', protocol: 'openai.images.generations' },
  ])('refuses advanced controls on a different provider or protocol %j', async route => {
    const modelName = 'gemini-nano-banana-3';
    await expect(generateImageDirect('edit', { params: { bananaBackground: 'TRANSPARENT' } }, modelName, undefined, { ...config, ...route, modelName })).rejects.toThrow('原供应商');
    expect(mocks.callGoogleGenerateContentRaw).not.toHaveBeenCalled();
    expect(mocks.providerTransportSend).not.toHaveBeenCalled();
  });

  it('refuses to move advanced controls to a fallback profile', async () => {
    const modelName = 'gemini-nano-banana-3';
    await expect(generateImageDirect('edit', {
      modelRef: { profileId: 'deleted-profile', modelId: modelName },
      params: { bananaBackground: 'TRANSPARENT' },
    }, modelName, undefined, { ...config, modelName })).rejects.toThrow('原供应商');
    expect(mocks.callGoogleGenerateContentRaw).not.toHaveBeenCalled();
  });

  it('forwards 14 references, resolution, extreme ratio and Thinking', async () => {
    const images = Array.from({ length: 14 }, (_, i) => `https://example.com/ref-${i}.png`);
    const result = await generateImageDirect('edit', {
      image: images, size: '1x8', quality: '4k', thinking: 'high',
    }, config.modelName, undefined, config);
    const [, messages, options] = mocks.callGoogleGenerateContentRaw.mock.calls[0];
    expect(messages[0].content).toHaveLength(15);
    expect(options.generationConfig).toEqual({
      responseModalities: ['IMAGE'],
      imageConfig: { aspectRatio: '1:8', imageSize: '4K' },
      thinkingConfig: { thinkingLevel: 'high' },
    });
    expect(result.data).toEqual([{ url: 'https://example.com/final.jpg' }]);
  });

  it('defaults to medium Thinking and 1K, omitting auto aspect ratio', async () => {
    await generateImageDirect('draw', { size: 'auto' }, config.modelName, undefined, config);
    expect(mocks.callGoogleGenerateContentRaw.mock.calls[0][2].generationConfig).toEqual({
      responseModalities: ['IMAGE'], imageConfig: { imageSize: '1K' },
      thinkingConfig: { thinkingLevel: 'medium' },
    });
  });

  it('serializes Nano Banana 3 background and upscale controls in native imageConfig', async () => {
    const name = 'gemini-nano-banana-3';
    await generateImageDirect('upscale', {
      image: 'https://example.com/source.png',
      params: { imageSize: '4K', bananaBackground: 'TRANSPARENT', bananaOperation: 'UPSCALE' },
    }, name, undefined, { ...config, modelName: name });
    expect(mocks.callGoogleGenerateContentRaw.mock.calls[0][2].generationConfig).toEqual({
      responseModalities: ['IMAGE'],
      imageConfig: { imageSize: '4K', background: 'TRANSPARENT', task: 'UPSCALE' },
    });
  });

  it('rejects invalid Nano Banana 3 operations and upscale without one source image before submission', async () => {
    const name = 'gemini-nano-banana-3';
    await expect(generateImageDirect('upscale', {
      image: ['https://example.com/a.png', 'https://example.com/b.png'],
      params: { imageSize: '4K', bananaOperation: 'UPSCALE' },
    }, name, undefined, { ...config, modelName: name })).rejects.toThrow('一张原图');
    await expect(generateImageDirect('draw', {
      params: { bananaOperation: 'SVG_LAYERING' },
    }, name, undefined, { ...config, modelName: name })).rejects.toThrow('操作选项无效');
    expect(mocks.callGoogleGenerateContentRaw).not.toHaveBeenCalled();
  });

  it.each([
    ['gemini-3.1-flash-image-preview-2k', '2K'],
    ['gemini-3.1-flash-image-preview-4k', '4K'],
    ['gemini-3-pro-image-preview-4k-vip', '4K'],
  ])('preserves the fixed resolution encoded by %s', async (modelName, imageSize) => {
    await generateImageDirect(
      'draw',
      { size: '1x1' },
      modelName,
      undefined,
      { ...config, modelName }
    );

    expect(mocks.callGoogleGenerateContentRaw.mock.calls[0][2].generationConfig)
      .toMatchObject({ imageConfig: { imageSize } });
  });

  it('prefers an explicit resolution over the model suffix', async () => {
    await generateImageDirect(
      'draw',
      { size: 'auto', quality: '2k' },
      'gemini-3.1-flash-image-preview-4k',
      undefined,
      { ...config, modelName: 'gemini-3.1-flash-image-preview-4k' }
    );

    expect(mocks.callGoogleGenerateContentRaw.mock.calls[0][2].generationConfig)
      .toMatchObject({ imageConfig: { imageSize: '2K' } });
  });

  it.each([
    ['gemini-3.1-flash-image-preview-2k', '2k'],
    ['gemini-3.1-flash-image-preview-4k', '4k'],
    ['gemini-3-pro-image-preview-4k-vip', '4k'],
  ])('sends fixed %s quality through /images/generations', async (modelName, quality) => {
    await generateImageDirect(
      'draw',
      { size: '1x1' },
      modelName,
      undefined,
      {
        ...config,
        modelName,
        protocol: 'openai.images.generations',
        providerType: 'openai-compatible',
        binding: { submitPath: '/images/generations' },
      }
    );

    const request = mocks.providerTransportSend.mock.calls[0][1];
    expect(JSON.parse(request.body)).toMatchObject({
      model: modelName,
      quality,
    });
    expect(JSON.parse(request.body).size).toBe(
      quality === '2k' ? '2048x2048' : '4096x4096'
    );
  });

  it('maps a selected ratio to the selected Nano quality tier', async () => {
    await generateImageDirect(
      'draw',
      { size: '16x9', quality: '4k' },
      'gemini-3.1-flash-image-preview',
      undefined,
      {
        ...config,
        modelName: 'gemini-3.1-flash-image-preview',
        protocol: 'openai.images.generations',
        providerType: 'openai-compatible',
        binding: { submitPath: '/images/generations' },
      }
    );

    const request = mocks.providerTransportSend.mock.calls[0][1];
    expect(JSON.parse(request.body)).toMatchObject({
      size: '3840x2160',
      quality: '4k',
    });
  });

  it.each(['1k', '2k', '4k'] as const)(
    'preserves explicit %s with a reference image and fixed aspect ratio',
    async (quality) => {
      const modelName = 'gemini-3.1-flash-image-preview';
      await generateImageDirect('edit', {
        size: '16x9', quality, image: ['data:image/jpeg;base64,AAAA'],
      }, modelName, undefined, { ...config, modelName });

      const [, messages, options] = mocks.callGoogleGenerateContentRaw.mock.calls[0];
      expect(messages[0].content[1]).toEqual({
        type: 'image_url', image_url: { url: 'data:image/jpeg;base64,AAAA' },
      });
      expect(options.generationConfig).toEqual({
        responseModalities: ['IMAGE'],
        imageConfig: { aspectRatio: '16:9', imageSize: quality.toUpperCase() },
      });
    }
  );

  it('keeps unsuffixed Gemini models at their provider default when quality is unset', async () => {
    const modelName = 'gemini-3.1-flash-image-preview';
    await generateImageDirect('draw', { size: 'auto' }, modelName,
      undefined, { ...config, modelName });

    expect(mocks.callGoogleGenerateContentRaw.mock.calls[0][2].generationConfig)
      .toEqual({ responseModalities: ['IMAGE'], imageConfig: {} });
  });

  it('rejects excess references and unsupported parameters before submission', async () => {
    await expect(generateImageDirect('edit', {
      image: Array(15).fill('https://example.com/ref.png'),
    }, config.modelName, undefined, config)).rejects.toThrow('14');
    await expect(generateImageDirect('draw', {
      quality: '512' as '1k',
    }, config.modelName, undefined, config)).rejects.toThrow('分辨率');
    await expect(generateImageDirect('draw', {
      thinking: 'low' as 'minimal',
    }, config.modelName, undefined, config)).rejects.toThrow('Thinking');
    expect(mocks.callGoogleGenerateContentRaw).not.toHaveBeenCalled();
  });

  it('preserves inline JPEG MIME and keeps Thinking out of older models', async () => {
    mocks.callGoogleGenerateContentRaw.mockResolvedValue({
      choices: [{ message: { content: 'data:image/jpeg;base64,AAAA' } }],
    });
    const result = await generateImageDirect('draw', { thinking: 'high' },
      'gemini-3.1-flash-image-preview', undefined, config);
    expect(result.data[0].url).toBe('data:image/jpeg;base64,AAAA');
    expect(mocks.callGoogleGenerateContentRaw.mock.calls[0][2].generationConfig)
      .not.toHaveProperty('thinkingConfig');
  });
});

describe('sendChatWithGemini', () => {
  beforeEach(() => {
    mocks.callApiWithRetry.mockReset();
    mocks.callApiWithRetry.mockResolvedValue({
      choices: [
        {
          message: { role: 'assistant', content: '{"title":"outline"}' },
        },
      ],
    });
  });

  it('forwards AbortSignal to non-stream text requests', async () => {
    const controller = new AbortController();
    const messages = [
      {
        role: 'user' as const,
        content: [{ type: 'text' as const, text: 'build a PPT outline' }],
      },
    ];

    await sendChatWithGemini(
      messages,
      undefined,
      controller.signal,
      'text-model'
    );

    expect(mocks.callApiWithRetry).toHaveBeenCalledWith(
      expect.any(Object),
      messages,
      controller.signal
    );
  });
});

describe('Nano Banana 2.1 generateContent', () => {
  const config = {
    baseUrl: 'https://api.tu-zi.com/v1',
    apiKey: 'test-key',
    modelName: 'gemini-nano-banana-2.1',
    protocol: 'google.generateContent' as const,
  };

  beforeEach(() => {
    mocks.callGoogleGenerateContentRaw.mockReset();
    mocks.callGoogleGenerateContentRaw.mockResolvedValue({
      choices: [{ message: { content: 'https://example.com/final.jpg' } }],
    });
  });

  it('forwards references, resolution, ratio, and Thinking', async () => {
    const images = Array.from(
      { length: 14 },
      (_, index) => `https://example.com/ref-${index}.png`
    );
    const result = await generateImageDirect(
      'edit',
      { image: images, size: '1x8', quality: '4k', thinking: 'high' },
      config.modelName,
      undefined,
      config
    );

    const [, messages, options] =
      mocks.callGoogleGenerateContentRaw.mock.calls[0];
    expect(messages[0].content).toHaveLength(15);
    expect(options.generationConfig).toEqual({
      responseModalities: ['IMAGE'],
      imageConfig: { aspectRatio: '1:8', imageSize: '4K' },
      thinkingConfig: { thinkingLevel: 'high' },
    });
    expect(result.data).toEqual([{ url: 'https://example.com/final.jpg' }]);
  });

  it('defaults to 1K and medium Thinking', async () => {
    await generateImageDirect(
      'draw',
      { size: 'auto' },
      config.modelName,
      undefined,
      config
    );
    expect(
      mocks.callGoogleGenerateContentRaw.mock.calls[0][2].generationConfig
    ).toEqual({
      responseModalities: ['IMAGE'],
      imageConfig: { imageSize: '1K' },
      thinkingConfig: { thinkingLevel: 'medium' },
    });
  });

  it('rejects more than 14 references before submission', async () => {
    await expect(
      generateImageDirect(
        'edit',
        { image: Array(15).fill('https://example.com/ref.png') },
        config.modelName,
        undefined,
        config
      )
    ).rejects.toThrow('14');
    expect(mocks.callGoogleGenerateContentRaw).not.toHaveBeenCalled();
  });

  it('infers a fixed Gemini tier while preserving request identity and cancellation', async () => {
    const controller = new AbortController();
    const model = 'gemini-3.1-flash-image-preview-4k';
    await generateImageDirect('draw', { size: '16x9', requestId: 'request-123', signal: controller.signal }, model, undefined, { ...config, modelName: model });
    const options = mocks.callGoogleGenerateContentRaw.mock.calls[0][2];
    expect(options.generationConfig.imageConfig).toEqual({ aspectRatio: '16:9', imageSize: '4K' });
    expect(options.requestId).toBe('request-123');
    expect(options.signal).toBe(controller.signal);
  });

  it('sends the chosen tier and dimensions through an OpenAI-compatible provider', async () => {
    mocks.providerTransportSend.mockResolvedValue({ ok: true } as Response);
    mocks.readProviderResponseJson.mockResolvedValue({ data: [{ url: 'https://example.com/image.png' }] });
    const model = 'gemini-3.1-flash-image-preview-4k';
    const controller = new AbortController();
    await generateImageDirect('draw', { size: '16x9', quality: '2k', requestId: 'request-456', signal: controller.signal }, model, undefined, { ...config, protocol: 'openai.images' as never, modelName: model });
    const request = mocks.providerTransportSend.mock.calls.at(-1)![1];
    expect(JSON.parse(request.body as string)).toMatchObject({ model, size: '2048x1152', quality: '2k' });
    expect(request.requestId).toBe('request-456');
    expect(request.signal).toBe(controller.signal);
  });
});
