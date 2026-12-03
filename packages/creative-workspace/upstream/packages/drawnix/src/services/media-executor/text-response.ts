import { accountReferenceFromHeaders, requestAssistantAccount } from '../assistant-account';
import { isTauriEnvironment } from '../../utils/tauri-env';
import { extractGenerationErrorDiagnostics } from '../../utils/generation-error-details';
import type { GeminiMessage } from '../../utils/gemini-api/types';
import { fetchWithTuziClientChannel, withTuziClientChannel } from '../tuzi-client-attribution';

export function textCompletionPath(baseUrl: string, submitPath?: string, multimodal = false): string {
  if (submitPath && !['/chat/completions', '/v1/chat/completions', '/responses', '/v1/responses'].includes(submitPath)) return submitPath;
  const url = new URL(baseUrl);
  if (url.origin !== 'https://api.tu-zi.com') return submitPath || '/chat/completions';
  // A reference image does not grant access to a different API. Honor the
  // model's declared binding, including Responses for text-only requests.
  if (submitPath) return submitPath.startsWith('/v1/') ? submitPath : `/v1${submitPath}`;
  return multimodal ? '/v1/responses' : '/v1/chat/completions';
}

export function textRequestBody(path: string, body: { model: string; messages: GeminiMessage[]; stream: boolean; max_tokens?: number; response_format?: unknown; temperature?: number; top_p?: number }) {
  if (!/\/responses\/?$/.test(path)) return body;
  const { messages, max_tokens, response_format, ...params } = body;
  const format = response_format as { type?: string; json_schema?: Record<string, unknown> } | undefined;
  return {
    ...params,
    input: messages.map((message) => ({
      role: message.role,
      content: message.content.map((part) => {
        if (part.type === 'text') return { type: message.role === 'assistant' ? 'output_text' : 'input_text', text: part.text || '' };
        if (part.type === 'image_url' && part.image_url?.url) return { type: 'input_image', image_url: part.image_url.url };
        if (part.type === 'inline_data' && part.mimeType.startsWith('image/')) return { type: 'input_image', image_url: `data:${part.mimeType};base64,${part.data}` };
        throw new Error('Responses 文本接口暂不支持此参考内容类型。');
      }),
    })),
    ...(max_tokens !== undefined ? { max_output_tokens: max_tokens } : {}),
    ...(format ? { text: { format: format.type === 'json_schema' ? { ...format.json_schema, type: 'json_schema' } : format } } : {}),
  };
}

// Only the local OpenTu host is known to provide this same-origin proxy.
export const fetchTextCompletion: typeof fetch = (input, init) => {
  const reference = accountReferenceFromHeaders(init?.headers);
  if(reference) return requestAssistantAccount(reference, String(input), init || {});
  if (typeof input === 'string') input = withTuziClientChannel(input);
  if (typeof input === 'string' && typeof window !== 'undefined' && !isTauriEnvironment() &&
      ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname)) {
    const url = new URL(input, window.location.origin);
    if (url.origin === 'https://api.tu-zi.com' && ['/v1/chat/completions', '/v1/responses'].includes(url.pathname)) {
      return fetch(`/__opentu_tuzi_session__${url.pathname}${url.search}`, init);
    }
  }
  return fetchWithTuziClientChannel(input, init);
};

export function extractCompletionText(payload: unknown, transport?: { httpStatus?: number; requestId?: string | null }): string {
  const data = payload as {
    error?: { message?: string } | string;
    status?: string;
    incomplete_details?: { reason?: string };
    output_text?: string;
    output?: Array<{ type?: string; content?: Array<{ type?: string; text?: string; refusal?: string }> }>;
    choices?: Array<{ message?: { content?: unknown; refusal?: string }; finish_reason?: string }>;
  } | null;
  if (data?.error) {
    throw Object.assign(
      new Error(typeof data.error === 'string' ? data.error : data.error.message || 'Text API returned an error'),
      { diagnostics: extractGenerationErrorDiagnostics(payload) }
    );
  }
  if (data?.status === 'failed' || data?.status === 'cancelled') throw new Error(`Responses 请求状态：${data.status}`);
  const choice = data?.choices?.[0];
  const content = choice?.message?.content;
  const responseParts = (Array.isArray(data?.output) ? data.output : []).filter((item) => item?.type === 'message').flatMap((item) => Array.isArray(item.content) ? item.content : []);
  const responseText = (typeof data?.output_text === 'string' ? data.output_text : '') || responseParts?.filter((part) => part.type === 'output_text').map((part) => part.text || '').join('');
  const text = responseText || (typeof content === 'string' ? content : Array.isArray(content)
    ? content.filter((part) => part?.type === 'text' && typeof part.text === 'string').map((part) => part.text).join('')
    : '');
  if (!text.trim()) {
    const kind = Array.isArray(data?.choices) ? 'Chat Completions' : Array.isArray(data?.output) ? 'Responses' : '未知响应结构';
    const finish = ['stop', 'length', 'content_filter', 'tool_calls'].includes(choice?.finish_reason || '') ? choice!.finish_reason : '未声明';
    throw Object.assign(new Error(choice?.message?.refusal || responseParts?.find((part) => part.type === 'refusal')?.refusal || (choice?.finish_reason === 'length' || data?.incomplete_details?.reason === 'max_output_tokens'
      ? '文本输出达到 token 上限，但没有返回正文；请提高最大输出 token 后重试。'
      : `文本接口未返回有效正文（${kind}，结束原因：${finish}）。已完成方案已保留。仅凭此响应无法判断是模型还是接口问题；请检查调用记录后继续或手动选择其他来源。`)), { diagnostics: { apiErrorCode: 'TEXT_EMPTY_RESPONSE', ...(transport?.httpStatus ? { httpStatus: transport.httpStatus } : {}), ...(transport?.requestId && /^[a-zA-Z0-9_-]{1,128}$/.test(transport.requestId) && !transport.requestId.startsWith('sk-') ? { requestId: transport.requestId } : {}) } });
  }
  return text;
}

/** Preserve incomplete output metadata without changing ordinary chat rendering. */
export function completionIsIncomplete(payload: unknown): boolean {
  const data = payload as { status?: string; incomplete_details?: unknown; choices?: Array<{ finish_reason?: string }> } | null;
  return data?.status === 'incomplete' || Boolean(data?.incomplete_details) ||
    ['length', 'MAX_TOKENS'].includes(data?.choices?.[0]?.finish_reason || '');
}

export function safeTextError(error: unknown, secrets: string[] = []): Error {
  let message = error instanceof Error ? error.message : '文本生成失败';
  for (const secret of secrets.filter(Boolean).sort((a, b) => b.length - a.length)) {
    message = message.split(secret).join('[redacted]');
    message = message.split(encodeURIComponent(secret)).join('[redacted]');
  }
  message = message.replace(/\bBearer\s+[^\s"',;]+/gi, 'Bearer [redacted]')
    .replace(/\bsk-[a-zA-Z0-9_-]+/g, '[redacted]');
  const result = new Error(message);
  const diagnostics = (error as {diagnostics?: Record<string, unknown>} | null)?.diagnostics;
  if (diagnostics) {
    Object.assign(result, {diagnostics: Object.fromEntries(
      ['requestId', 'apiErrorCode', 'httpStatus', 'modelId', 'remoteId']
        .filter(key => diagnostics[key] !== undefined)
        .map(key => [key, typeof diagnostics[key] === 'string'
          ? safeTextError(new Error(diagnostics[key] as string), secrets).message : diagnostics[key]])
    )});
  }
  return result;
}
