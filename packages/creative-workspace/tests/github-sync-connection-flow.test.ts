import React, { act, createElement } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { tokenService } from '../upstream/packages/drawnix/src/services/github-sync/token-service';
import { GitHubSyncProvider, useGitHubSync } from '../upstream/packages/drawnix/src/contexts/GitHubSyncContext';

const mocks = vi.hoisted(() => ({
  sync: vi.fn(), saveConfig: vi.fn(),
  getConfig: vi.fn(async () => ({ gistId: null, lastSyncTime: null })),
  getGistId: vi.fn(() => null), setGistId: vi.fn(),
  subscribe: vi.fn(() => ({ unsubscribe: vi.fn() })),
}));
vi.mock('../upstream/packages/drawnix/src/utils/crypto-utils', () => ({
  CryptoUtils: { encrypt: async (s: string) => `synthetic:${s}`, decrypt: async (s: string) => s.slice(10) },
}));
vi.mock('../upstream/packages/drawnix/src/services/github-sync', async () => ({
  tokenService: (await import('../upstream/packages/drawnix/src/services/github-sync/token-service')).tokenService,
  syncEngine: {
    sync: mocks.sync, saveConfig: mocks.saveConfig, getConfig: mocks.getConfig,
    getGistUrl: () => null, getSyncStatus: () => 'not_configured',
    addStatusListener: vi.fn(), removeStatusListener: vi.fn(), hasPendingChanges: () => false,
  },
  gitHubApiService: { getGistId: mocks.getGistId, setGistId: mocks.setGistId },
  mediaSyncService: {}, logDebug: vi.fn(), logInfo: vi.fn(), logSuccess: vi.fn(),
  logWarning: vi.fn(), logError: vi.fn(),
}));
vi.mock('../upstream/packages/drawnix/src/services/workspace-service', () => ({
  workspaceService: { observeEvents: () => ({ subscribe: mocks.subscribe }) },
}));

// Synthetic credentials and fake local persistence only; no real network or Gist writes.
const oldToken = 'ghp_' + 'o'.repeat(40);
const nextToken = 'ghp_' + 'n'.repeat(40);
let value: ReturnType<typeof useGitHubSync>;
let root: Root;
let container: HTMLDivElement;
const userResponse = () => new Response(JSON.stringify({ login: 'synthetic-user', name: null, avatar_url: '' }), { status: 200 });
function Probe() { value = useGitHubSync(); return null; }
async function mount() {
  container = document.createElement('div');
  root = createRoot(container);
  await act(async () => { root.render(createElement(GitHubSyncProvider, null, createElement(Probe))); });
}
beforeEach(() => {
  vi.clearAllMocks();
  mocks.getConfig.mockResolvedValue({ gistId: null, lastSyncTime: null });
  mocks.getGistId.mockReturnValue(null);
  tokenService.clearToken();
  mocks.sync.mockResolvedValue({ success: false, error: 'synthetic sync failure' });
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', vi.fn(async () => userResponse()));
});
afterEach(async () => {
  if (root) await act(async () => root.unmount());
  tokenService.clearToken();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function connect() {
  let success = false;
  await act(async () => { success = await value.setToken(nextToken); });
  return success;
}

describe('GitHub connection flow', () => {
  it.each(['network', 'missing-scope', 'http-error'])('preserves the old token and config on Gist %s failure', async (failure) => {
    await tokenService.saveToken(oldToken);
    await mount();
    const stored = localStorage.getItem('github_sync_token');
    vi.mocked(fetch).mockResolvedValueOnce(userResponse());
    if (failure === 'network') vi.mocked(fetch).mockRejectedValueOnce(new TypeError('Failed to fetch'));
    else vi.mocked(fetch).mockResolvedValueOnce(new Response('[]', {
      status: failure === 'http-error' ? 503 : 200,
      headers: { 'X-OAuth-Scopes': 'repo' },
    }));
    expect(await connect()).toBe(false);
    expect(await tokenService.getToken()).toBe(oldToken);
    expect(localStorage.getItem('github_sync_token')).toBe(stored);
    expect(mocks.saveConfig).not.toHaveBeenCalled();
    expect(mocks.sync).not.toHaveBeenCalled();
    expect(value.error).toBeTruthy();
  });

  it('does not attempt Gist access or save after authentication fails', async () => {
    await mount();
    vi.mocked(fetch).mockResolvedValueOnce(new Response('{}', { status: 401 }));
    expect(await connect()).toBe(false);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(tokenService.hasToken()).toBe(false);
    expect(value.error).toContain('Token 无效');
  });

  it('restores the previous token and config when initial sync fails', async () => {
    await tokenService.saveToken(oldToken);
    await mount();
    const save = vi.spyOn(tokenService, 'saveToken');
    vi.mocked(fetch).mockResolvedValueOnce(userResponse()).mockImplementationOnce(async (_url, init) => {
      expect(save).not.toHaveBeenCalled();
      expect(init?.headers).toMatchObject({ Authorization: `Bearer ${nextToken}` });
      return new Response('[]', { status: 200, headers: { 'X-OAuth-Scopes': 'gist' } });
    });
    expect(await connect()).toBe(false);
    expect(await tokenService.getToken()).toBe(oldToken);
    expect(value.isConnected).toBe(true);
    expect(value.error).toContain('已恢复之前的连接配置');
    expect(mocks.saveConfig).toHaveBeenCalledWith({ gistId: null });
    expect(mocks.saveConfig).toHaveBeenLastCalledWith({ gistId: null, lastSyncTime: null });
  });

  it('clears an uncommitted candidate when no previous connection existed and initial sync fails', async () => {
    await mount();
    const save = vi.spyOn(tokenService, 'saveToken');
    vi.mocked(fetch).mockResolvedValueOnce(userResponse()).mockImplementationOnce(async (_url, init) => {
      expect(save).not.toHaveBeenCalled();
      expect(init?.headers).toMatchObject({ Authorization: `Bearer ${nextToken}` });
      return new Response('[]', { status: 200, headers: { 'X-OAuth-Scopes': 'gist' } });
    });
    expect(await connect()).toBe(false);
    expect(await tokenService.getToken()).toBeNull();
    expect(tokenService.hasToken()).toBe(false);
    expect(value.isConnected).toBe(false);
    expect(value.error).toContain('首次同步失败');
  });

  it('shows initial sync exceptions without reporting authentication failure', async () => {
    await mount();
    mocks.sync.mockRejectedValueOnce(new Error('synthetic error'));
    expect(await connect()).toBe(false);
    expect(value.isConfigured).toBe(false);
    expect(value.error).toContain('首次同步失败');
  });

  it('commits the candidate after successful initial sync', async () => {
    await mount();
    mocks.sync.mockResolvedValueOnce({ success: true, downloaded: {} });
    expect(await connect()).toBe(true);
    expect(await tokenService.getToken()).toBe(nextToken);
    expect(value.isConnected).toBe(true);
    expect(value.error).toBeNull();
  });

  it('reports rollback storage failure without claiming recovery', async () => {
    await tokenService.saveToken(oldToken);
    await mount();
    mocks.sync.mockRejectedValueOnce(new Error('synthetic sync error'));
    vi.spyOn(tokenService, 'saveToken').mockImplementation(async (token) => {
      if (token === oldToken) throw new Error('synthetic storage error');
    });
    expect(await connect()).toBe(false);
    expect(value.error).toContain('恢复之前的连接配置也失败');
    expect(value.isConnected).toBe(false);
  });

  it('keeps an unverified old connection disconnected after restoring its credentials', async () => {
    await tokenService.saveToken(oldToken);
    vi.mocked(fetch).mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await mount();
    expect(value.isConnected).toBe(false);
    expect(await connect()).toBe(false);
    expect(await tokenService.getToken()).toBe(oldToken);
    expect(value.isConnected).toBe(false);
    expect(value.userInfo).toBeNull();
    expect(mocks.setGistId).toHaveBeenLastCalledWith(null);
  });

  it('shows network diagnostics when restoring an existing connection', async () => {
    await tokenService.saveToken(oldToken);
    vi.mocked(fetch).mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await mount();
    expect(value.error).toContain('无法连接 GitHub API');
    expect(await tokenService.getToken()).toBe(oldToken);
  });
});
