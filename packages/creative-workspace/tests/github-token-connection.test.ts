import { afterEach, describe, expect, it, vi } from 'vitest';
import { tokenService } from '../upstream/packages/drawnix/src/services/github-sync/token-service';

const candidateToken = 'ghp_' + 's'.repeat(40); // 合成 Token，只用于测试
const response = (status: number, headers: Record<string, string> = {}, body: unknown = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });

const mockFetch = (implementation: typeof fetch) => vi.stubGlobal('fetch', vi.fn(implementation));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('GitHub token connection diagnostics', () => {
  it('keeps network failures distinct from invalid credentials', async () => {
    mockFetch(async () => { throw new TypeError('Failed to fetch'); });
    await expect(tokenService.validateAndGetUserInfo(candidateToken)).resolves.toMatchObject({
      isValid: false,
      error: '无法连接 GitHub API，请检查网络或代理设置后重试',
    });
  });

  it('reports invalid tokens, permission failures, rate limits and server errors', async () => {
    const cases = [
      [response(401), 'Token 无效或已过期'],
      [response(403), 'GitHub 拒绝了此 Token'],
      [response(403, { 'X-RateLimit-Remaining': '0' }), '请求过于频繁'],
      [response(429), '请求过于频繁'],
      [response(503), 'HTTP 503'],
    ] as const;
    for (const [failedResponse, expectedError] of cases) {
      mockFetch(async () => failedResponse);
      const result = await tokenService.validateAndGetUserInfo(candidateToken);
      expect(result.isValid).toBe(false);
      expect(result.error).toContain(expectedError);
    }
  });

  it('does not accept a failed Gist response even when it advertises gist scope', async () => {
    mockFetch(async () => response(403, { 'X-OAuth-Scopes': 'gist, repo' }));
    await expect(tokenService.validateGistAccess(candidateToken)).resolves.toMatchObject({
      hasGistScope: false,
      error: 'GitHub 拒绝了此 Token，请检查账号策略和 Token 权限',
    });
  });

  it('requires exact gist scope and accepts a successful fine-grained token response', async () => {
    mockFetch(async () => response(200, { 'X-OAuth-Scopes': 'read:gist' }, []));
    await expect(tokenService.validateGistAccess(candidateToken)).resolves.toMatchObject({
      hasGistScope: false,
      error: expect.stringContaining('缺少 gist 权限'),
    });
    mockFetch(async () => response(200, {}, []));
    await expect(tokenService.validateGistAccess(candidateToken)).resolves.toEqual({ hasGistScope: true });
  });

  it('does not load or persist a candidate token when validation fails', async () => {
    const getToken = vi.spyOn(tokenService, 'getToken');
    const saveToken = vi.spyOn(tokenService, 'saveToken');
    mockFetch(async () => response(401));
    await tokenService.validateAndGetUserInfo(candidateToken);
    expect(getToken).not.toHaveBeenCalled();
    expect(saveToken).not.toHaveBeenCalled();
  });
});
