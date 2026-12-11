import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AssetSource, AssetType, type Asset } from '../../types/asset.types';
import { TaskStatus, TaskType, type Task } from '../../types/task.types';
import type { AudioDownloadMetadata } from '../audio-id3';
import { setAssistantAccount } from '../../services/assistant-account';
import {
  buildAssetDownloadItem,
  buildTaskDownloadItems,
  smartDownload,
  downloadMediaFile,
  downloadAsZip,
  runCanvasVideoAction,
} from '../download-utils';

const {
  downloadFileMock,
  openInNewTabMock,
  downloadFromBlobMock,
  applyAudioMetadataToBlobMock,
  getCachedBlobMock,
} = vi.hoisted(() => ({
  downloadFileMock: vi.fn<(url: string, filename?: string) => Promise<void>>(),
  openInNewTabMock: vi.fn<(url: string) => void>(),
  downloadFromBlobMock: vi.fn<(blob: Blob, filename: string) => void>(),
  applyAudioMetadataToBlobMock: vi.fn<
    (
      sourceBlob: Blob,
      metadata?: AudioDownloadMetadata,
      sourceUrl?: string
    ) => Promise<Blob>
  >(),
  getCachedBlobMock: vi.fn<(url: string) => Promise<Blob | null>>(),
}));

vi.mock('@aitu/utils', async () => {
  const actual = await vi.importActual<typeof import('@aitu/utils')>('@aitu/utils');
  return {
    ...actual,
    downloadFile: downloadFileMock,
    openInNewTab: openInNewTabMock,
    downloadFromBlob: downloadFromBlobMock,
  };
});

vi.mock('../audio-id3', () => ({
  applyAudioMetadataToBlob: applyAudioMetadataToBlobMock,
}));

vi.mock('../../services/unified-cache-service', () => ({
  unifiedCacheService: {
    getCachedBlob: getCachedBlobMock,
  },
}));

function createAsset(overrides: Partial<Asset> = {}): Asset {
  return {
    id: 'asset-1',
    type: AssetType.AUDIO,
    source: AssetSource.AI_GENERATED,
    url: '/asset-library/audio/demo-track.mp3',
    name: 'demo-track',
    mimeType: 'audio/mpeg',
    createdAt: 1,
    ...overrides,
  };
}

function createTask(overrides: Partial<Task> = {}): Task {
  return {
    id: 'task-1',
    type: TaskType.AUDIO,
    status: TaskStatus.COMPLETED,
    params: {
      prompt: '写一首轻快电子乐',
      title: '电子乐',
      tags: 'electronic,pop',
      model: 'suno-v4',
    },
    createdAt: 1,
    updatedAt: 1,
    result: {
      url: '/__aitu_cache__/audio/task-1_0.mp3',
      urls: [
        '/__aitu_cache__/audio/task-1_0.mp3',
        '/__aitu_cache__/audio/task-1_1.mp3',
      ],
      format: 'mp3',
      size: 0,
      previewImageUrl: '/__aitu_cache__/image/task-1-cover.png',
      title: '电子乐',
      clips: [
        {
          audioUrl: '/__aitu_cache__/audio/task-1_0.mp3',
          title: 'clip-1',
          imageLargeUrl: '/__aitu_cache__/image/task-1-cover_0.png',
        },
        {
          audioUrl: '/__aitu_cache__/audio/task-1_1.mp3',
          title: 'clip-2',
        },
      ],
    },
    ...overrides,
  };
}

describe('download-utils', () => {
  it.each(['copy', 'copy-path', 'reveal'] as const)('uses cached original video for %s even if remote URL expired', async (action) => {
    vi.stubGlobal('fetch', vi.fn());
    const original = new Blob(['original-mp4'], { type: 'video/mp4' });
    getCachedBlobMock.mockResolvedValue(original);
    const videoAction = vi.fn().mockResolvedValue(action === 'reveal' ? 'revealed' : action === 'copy-path' ? 'path-copied' : 'copied');
    setAssistantAccount({ videoAction } as any);
    await runCanvasVideoAction(action, 'https://expired.synthetic.invalid/video.mp4');
    expect(videoAction).toHaveBeenCalledWith(action, original);
    expect(fetch).not.toHaveBeenCalled();
  });
  it('reports missing virtual video without fetching a thumbnail or regenerating', async () => {
    vi.stubGlobal('fetch', vi.fn());
    getCachedBlobMock.mockResolvedValue(null);
    const videoAction = vi.fn();
    setAssistantAccount({ videoAction } as any);
    await expect(runCanvasVideoAction('copy', '/__aitu_cache__/video/missing.mp4')).rejects.toThrow('缓存');
    expect(videoAction).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });
  it('rejects oversized cached video before IPC', async () => {
    getCachedBlobMock.mockResolvedValue({ size: 128 * 1024 * 1024 + 1 } as Blob);
    const videoAction = vi.fn();
    setAssistantAccount({ videoAction } as any);
    await expect(runCanvasVideoAction('reveal', '/__aitu_cache__/video/huge.mp4')).rejects.toThrow('128 MB');
    expect(videoAction).not.toHaveBeenCalled();
  });
  it('does not claim file copy when the browser host has no native capability', async () => {
    setAssistantAccount(undefined);
    await expect(runCanvasVideoAction('copy', '/__aitu_cache__/video/1.mp4')).rejects.toThrow('桌面客户端');
    expect(getCachedBlobMock).not.toHaveBeenCalled();
  });
  it.each([['gif', 'image/gif'], ['svg', 'image/svg+xml']])(
    'downloads original cached %s bytes and corrects a stale PNG extension', async (extension, mime) => {
      const original = new Blob(['original-media'], { type: mime });
      getCachedBlobMock.mockResolvedValue(original);
      const fetcher = vi.fn();
      vi.stubGlobal('fetch', fetcher);
      await expect(downloadMediaFile(`/__aitu_cache__/image/original.${extension}`, 'result', 'png', 'image'))
        .resolves.toMatchObject({ downloadedCount: 1, failedCount: 0 });
      expect(downloadFromBlobMock).toHaveBeenCalledWith(original, `result.${extension}`);
      expect(downloadFileMock).not.toHaveBeenCalled();
      expect(fetcher).not.toHaveBeenCalled();
    }
  );

  it('uses image bytes for old FLUX task downloads with a stale PNG name and MIME type', async () => {
    const task = createTask({
      type: TaskType.IMAGE, params: { prompt: 'old image', model: 'flux-3.1-image', params: { output_format: 'jpeg' } },
      result: { url: '/__aitu_cache__/image/old.png', format: 'png', size: 0 },
    });
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
    getCachedBlobMock.mockResolvedValue(new Blob([bytes], { type: 'image/png' }));
    const items = buildTaskDownloadItems(task);
    expect(items[0].imageOutputFormat).toBe('jpeg');
    await smartDownload(items);
    expect(downloadFromBlobMock).toHaveBeenCalledWith(expect.objectContaining({ type: 'image/jpeg', size: 4 }), 'old-image.jpg');
  });

  it('uses the actual raster format for an old FLUX asset with a remote PNG link', async () => {
    const url = 'https://cdn.example.com/old.png';
    const item = buildAssetDownloadItem(createAsset({
      type: AssetType.IMAGE, url, name: 'old-image', modelName: 'flux-3.1-image',
    }));
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true, blob: async () => new Blob([bytes], { type: 'image/png' }),
    }));
    await smartDownload([item]);
    expect(downloadFromBlobMock).toHaveBeenCalledWith(expect.objectContaining({ type: 'image/jpeg' }), 'old-image.jpg');
  });

  it('reports a missing local original instead of downloading the app HTML', async () => {
    getCachedBlobMock.mockResolvedValue(null);
    await expect(downloadMediaFile('/__aitu_cache__/image/missing.gif', 'result', 'gif'))
      .rejects.toThrow('原图缓存暂不可用');
    expect(downloadFileMock).not.toHaveBeenCalled();
    expect(downloadFromBlobMock).not.toHaveBeenCalled();
  });

  beforeEach(() => {
    downloadFileMock.mockReset();
    openInNewTabMock.mockReset();
    downloadFromBlobMock.mockReset();
    applyAudioMetadataToBlobMock.mockReset();
    getCachedBlobMock.mockReset();
    applyAudioMetadataToBlobMock.mockImplementation(async (blob) => blob);
    vi.unstubAllGlobals();
  });

  afterEach(() => {
    setAssistantAccount(undefined);
    vi.unstubAllGlobals();
  });

  it('exports remote layer PNGs and the OCR manifest through the native host despite browser CORS', async () => {
    const png = new Blob([new Uint8Array([137,80,78,71,13,10,26,10])], { type: 'image/png' });
    const requestManual = vi.fn().mockResolvedValue({ ok: true, blob: async () => png });
    const saveMedia = vi.fn().mockResolvedValue('saved');
    setAssistantAccount({ requestManual, saveMedia } as any);
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('CORS')));
    const result = await downloadAsZip([{ url: 'https://cdn.example.test/layer.png?signature=synthetic', type: 'image', filename: '01-layer.png' }],
      'layers.zip', undefined, [{filename: 'manifest.json', content: JSON.stringify({ textRecognition: { text: 'TUZI 55' } })}]);
    expect(result).toMatchObject({ downloadedCount: 1, failedCount: 0 });
    expect(saveMedia).toHaveBeenCalledWith(expect.any(Blob), 'layers.zip', 'archive');
    const { default: JSZip } = await import('jszip');
    const zip = await JSZip.loadAsync(saveMedia.mock.calls[0][0]);
    expect(Object.keys(zip.files)).toEqual(['01-layer.png', 'manifest.json']);
    expect(await zip.file('manifest.json')!.async('string')).toContain('TUZI 55');
    expect(requestManual).toHaveBeenCalledTimes(1);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('saves cached video through the host media dialog without image decoding or remote fetch', async () => {
    const video = new Blob([new Uint8Array([0,0,0,24,102,116,121,112,109,112,52,50])], { type: 'video/mp4' });
    getCachedBlobMock.mockResolvedValue(video);
    const saveMedia = vi.fn().mockResolvedValueOnce('saved').mockResolvedValueOnce('cancelled');
    const imageAction = vi.fn();
    setAssistantAccount({ saveMedia, imageAction } as any);
    const fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    const item = { url: '/__aitu_cache__/video/result', type: 'video' as const, filename: 'rabbit.png' };
    await expect(smartDownload([item])).resolves.toMatchObject({ downloadedCount: 1 });
    expect(saveMedia).toHaveBeenCalledWith(video, 'rabbit.mp4', 'video');
    await expect(smartDownload([item])).resolves.toMatchObject({ downloadedCount: 0 });
    expect(imageAction).not.toHaveBeenCalled();
    expect(fetcher).not.toHaveBeenCalled();
    expect(downloadFromBlobMock).not.toHaveBeenCalled();
  });

  it('routes cached audio with metadata through the same native save capability', async () => {
    const audio = new Blob(['ID3synthetic'], { type: 'audio/mpeg' });
    getCachedBlobMock.mockResolvedValue(audio);
    const saveMedia = vi.fn().mockResolvedValue('saved');
    setAssistantAccount({ saveMedia } as any);
    await expect(downloadMediaFile('/__aitu_cache__/audio/result.mp3', 'song', 'mp3', 'audio', { title: 'song' }))
      .resolves.toMatchObject({ downloadedCount: 1 });
    expect(saveMedia).toHaveBeenCalledWith(audio, 'song.mp3', 'audio');
    expect(applyAudioMetadataToBlobMock).toHaveBeenCalledWith(audio, { title: 'song' }, '/__aitu_cache__/audio/result.mp3');
  });

  it('为素材库音频构建带封面的下载项', () => {
    const item = buildAssetDownloadItem(
      createAsset({
        thumbnail: '/covers/asset-cover.png',
        prompt: '舒缓钢琴曲',
        modelName: 'suno-v4',
      })
    );

    expect(item.type).toBe('audio');
    expect(item.filename).toBe('demo-track.mp3');
    expect(item.audioMetadata).toMatchObject({
      title: 'demo-track',
      prompt: '舒缓钢琴曲',
      coverUrl: '/covers/asset-cover.png',
      artist: 'suno-v4',
      album: 'Aitu Generated',
    });
  });

  it('为多 clip 任务下载项保留每条音频的封面回退', () => {
    const items = buildTaskDownloadItems(createTask());

    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      filename: 'clip-1-1.mp3',
      audioMetadata: {
        coverUrl: '/__aitu_cache__/image/task-1-cover_0.png',
      },
    });
    expect(items[1]).toMatchObject({
      filename: 'clip-2-2.mp3',
      audioMetadata: {
        coverUrl: '/__aitu_cache__/image/task-1-cover.png',
      },
    });
  });

  it('单文件跨域抓取失败时改为打开链接', async () => {
    downloadFileMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));

    const result = await smartDownload([
      {
        url: 'https://cdn.example.com/image.png',
        type: 'image',
        filename: 'image.png',
      },
    ]);

    expect(openInNewTabMock).toHaveBeenCalledWith(
      'https://cdn.example.com/image.png'
    );
    expect(result).toEqual({
      openedCount: 1,
      downloadedCount: 0,
      failedCount: 0,
    });
  });

  it('单音频跨域抓取失败时改为打开链接', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockRejectedValueOnce(new TypeError('Failed to fetch'))
    );

    const result = await smartDownload([
      {
        url: 'https://cdn.example.com/audio.mp3',
        type: 'audio',
        filename: 'audio.mp3',
      },
    ]);

    expect(openInNewTabMock).toHaveBeenCalledWith(
      'https://cdn.example.com/audio.mp3'
    );
    expect(downloadFromBlobMock).not.toHaveBeenCalled();
    expect(result).toEqual({
      openedCount: 1,
      downloadedCount: 0,
      failedCount: 0,
    });
  });

  it('下载内部缓存视频时读取 Blob，并按实际 WebM 格式命名', async () => {
    const webmBlob = new Blob(
      [new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x01, 0x02])],
      { type: 'video/mp4' }
    );
    getCachedBlobMock.mockResolvedValue(webmBlob);

    const result = await smartDownload([
      {
        url: '/__aitu_cache__/video/ppt-task.mp4',
        type: 'video',
        filename: 'PPT 讲解视频.mp4',
      },
    ]);

    expect(getCachedBlobMock).toHaveBeenCalledWith(
      '/__aitu_cache__/video/ppt-task.mp4'
    );
    expect(downloadFileMock).not.toHaveBeenCalled();
    expect(downloadFromBlobMock).toHaveBeenCalledWith(
      webmBlob,
      'PPT 讲解视频.webm'
    );
    expect(result).toEqual({
      openedCount: 0,
      downloadedCount: 1,
      failedCount: 0,
    });
  });

  it('内部缓存缺失时拒绝下载，不把局域网 HTML 当成视频', async () => {
    getCachedBlobMock.mockResolvedValue(null);

    await expect(
      smartDownload([
        {
          url: '/__aitu_cache__/video/missing.mp4',
          type: 'video',
          filename: 'missing.mp4',
        },
      ])
    ).rejects.toThrow('原图缓存暂不可用');

    expect(downloadFromBlobMock).not.toHaveBeenCalled();
    expect(downloadFileMock).not.toHaveBeenCalled();
  });

  it('拒绝将 HTML 响应保存为视频文件', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockResolvedValue(
        new Response('<!doctype html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html' },
        })
      )
    );

    await expect(
      smartDownload([
        {
          url: 'https://cdn.example.com/result',
          type: 'video',
          filename: 'result.mp4',
        },
      ])
    ).rejects.toThrow('不是媒体文件');

    expect(downloadFromBlobMock).not.toHaveBeenCalled();
  });

});
