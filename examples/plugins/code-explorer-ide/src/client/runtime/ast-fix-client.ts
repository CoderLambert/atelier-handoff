/**
 * @file AST 规则管理、本地偏好 SQLite 接口与无状态行内 AI 修复 SSE 流式客户端。
 * @implementation 封装 GET/PUT/POST REST 请求（自动通过 /api/bootstrap 获取并透传 X-Atelier-Token，遇 403 TOKEN_REQUIRED 自动刷新重试一次）与增量 SSE frame 解析器，并完整解包服务端 { error: { code, message } } 错误响应；仅使用 import type 引用共享契约以避免将 Zod 打入插件前端产物。
 * @updated 2026-12-27T12:26:00-08:00
 */
import type {
  AstRulePreference,
  AstRulePreferencesResponse,
  AstRulePreferenceUpsert,
  AstReplaceRequest,
  AstReplaceResponse,
  AstRulePreviewRequest,
  AstRulePreviewResponse,
  AstRulesCatalogResponse,
  AstSearchRequest,
  AstSearchResponse,
} from '@atelier/plugin-sdk';
import type { AstFixRequest, AstFixSseEvent } from '@atelier/plugin-sdk';

export const AST_RULES_BLAST_RADIUS_THRESHOLD = 50;

export interface SseParseResult {
  readonly events: readonly AstFixSseEvent[];
  readonly rest: string;
}

interface ParsedServerError {
  readonly code?: string;
  readonly message: string;
}

let cachedCsrfToken: string | null = null;
let csrfTokenPromise: Promise<string | null> | null = null;

export function resetAstFixClientCsrfCache(): void {
  cachedCsrfToken = null;
  csrfTokenPromise = null;
}

async function fetchCsrfToken(forceRefresh = false): Promise<string | null> {
  if (!forceRefresh && cachedCsrfToken) {
    return cachedCsrfToken;
  }
  if (!forceRefresh && csrfTokenPromise) {
    return csrfTokenPromise;
  }
  const request = fetch('/api/bootstrap', {
    method: 'GET',
    headers: { Accept: 'application/json' },
  })
    .then(async (res) => {
      if (!res.ok) return null;
      const payload = (await res.json()) as { csrfToken?: unknown };
      if (typeof payload?.csrfToken === 'string' && payload.csrfToken.trim()) {
        cachedCsrfToken = payload.csrfToken.trim();
        return cachedCsrfToken;
      }
      return null;
    })
    .catch(() => null)
    .finally(() => {
      if (csrfTokenPromise === request) {
        csrfTokenPromise = null;
      }
    });
  csrfTokenPromise = request;
  return request;
}

async function parseErrorResponse(
  response: Response,
  fallbackMessage: string,
): Promise<ParsedServerError> {
  try {
    const body = (await response.json()) as {
      error?: string | { code?: unknown; message?: unknown };
      code?: unknown;
      message?: unknown;
    };
    if (typeof body?.error === 'string' && body.error.trim()) {
      return {
        code: typeof body.code === 'string' ? body.code : undefined,
        message: body.error.trim(),
      };
    }
    if (body?.error && typeof body.error === 'object') {
      const nestedCode = typeof body.error.code === 'string' ? body.error.code : undefined;
      const nestedMsg =
        typeof body.error.message === 'string' && body.error.message.trim()
          ? body.error.message.trim()
          : '';
      if (nestedMsg) {
        return { code: nestedCode, message: nestedMsg };
      }
      if (nestedCode) {
        return { code: nestedCode, message: `${fallbackMessage} (${nestedCode})` };
      }
    }
    if (typeof body?.message === 'string' && body.message.trim()) {
      return {
        code: typeof body.code === 'string' ? body.code : undefined,
        message: body.message.trim(),
      };
    }
  } catch {
    // Non-JSON error body; fall back to HTTP status.
  }
  return { message: `${fallbackMessage} (${response.status})` };
}

async function fetchMutatingWithCsrf(
  url: string,
  init: Omit<RequestInit, 'headers'> & { headers?: Record<string, string> },
  fallbackMessage: string,
): Promise<Response> {
  const send = async (token: string | null): Promise<Response> =>
    fetch(url, {
      ...init,
      headers: {
        ...(init.headers ?? {}),
        ...(token ? { 'X-Atelier-Token': token } : {}),
      },
    });

  const currentToken = await fetchCsrfToken(false);
  let response = await send(currentToken);
  if (response.status === 403) {
    const cloned = response.clone();
    const parsed = await parseErrorResponse(cloned, fallbackMessage);
    if (parsed.code === 'TOKEN_REQUIRED') {
      const refreshedToken = await fetchCsrfToken(true);
      if (refreshedToken && refreshedToken !== currentToken) {
        response = await send(refreshedToken);
      }
    }
  }
  return response;
}

/**
 * Parses complete SSE frames (`data: <json>\n\n`) from a rolling text buffer.
 * Handles CRLF line endings, multi-line data fields, and partial trailing chunks.
 */
export function parseSseFrames(rawBuffer: string): SseParseResult {
  const normalized = rawBuffer.replace(/\r\n/gu, '\n');
  const events: AstFixSseEvent[] = [];
  let cursor = 0;

  while (cursor < normalized.length) {
    const boundary = normalized.indexOf('\n\n', cursor);
    if (boundary === -1) break;

    const frame = normalized.slice(cursor, boundary);
    cursor = boundary + 2;

    const dataLines: string[] = [];
    for (const line of frame.split('\n')) {
      if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trimStart());
      }
    }
    if (dataLines.length === 0) continue;

    const payloadText = dataLines.join('\n').trim();
    if (!payloadText) continue;

    try {
      const parsed = JSON.parse(payloadText) as AstFixSseEvent;
      if (parsed && typeof parsed === 'object' && typeof parsed.type === 'string') {
        events.push(parsed);
      }
    } catch {
      // Ignore malformed SSE JSON frames so subsequent valid events keep streaming.
    }
  }

  return {
    events,
    rest: normalized.slice(cursor),
  };
}

async function readJsonOrThrow<T>(response: Response, fallbackMessage: string): Promise<T> {
  if (!response.ok) {
    const parsed = await parseErrorResponse(response, fallbackMessage);
    throw new Error(parsed.message);
  }
  return (await response.json()) as T;
}

export async function fetchAstRulesCatalog(
  projectId: string,
  signal?: AbortSignal,
): Promise<AstRulesCatalogResponse> {
  const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/ast-rules`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  });
  return readJsonOrThrow<AstRulesCatalogResponse>(response, 'Failed to load AST rules catalog');
}

export async function fetchAstRulePreferences(
  projectId: string,
  signal?: AbortSignal,
): Promise<AstRulePreferencesResponse> {
  const response = await fetch(
    `/api/projects/${encodeURIComponent(projectId)}/ast-rules/preferences`,
    {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal,
    },
  );
  return readJsonOrThrow<AstRulePreferencesResponse>(
    response,
    'Failed to load AST rule preferences',
  );
}

export async function upsertAstRulePreference(
  projectId: string,
  ruleId: string,
  body: AstRulePreferenceUpsert,
  signal?: AbortSignal,
): Promise<AstRulePreference> {
  const response = await fetchMutatingWithCsrf(
    `/api/projects/${encodeURIComponent(projectId)}/ast-rules/preferences/${encodeURIComponent(ruleId)}`,
    {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(body),
      signal,
    },
    'Failed to save AST rule preference',
  );
  return readJsonOrThrow<AstRulePreference>(response, 'Failed to save AST rule preference');
}

export async function previewAstRule(
  projectId: string,
  body: AstRulePreviewRequest,
  signal?: AbortSignal,
): Promise<AstRulePreviewResponse> {
  const response = await fetchMutatingWithCsrf(
    `/api/projects/${encodeURIComponent(projectId)}/ast-rules/preview-rule`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(body),
      signal,
    },
    'Failed to preview AST rule',
  );
  return readJsonOrThrow<AstRulePreviewResponse>(response, 'Failed to preview AST rule');
}

export interface StreamAstInlineFixParams {
  readonly projectId: string;
  readonly request: AstFixRequest;
  readonly signal?: AbortSignal;
  readonly onEvent: (event: AstFixSseEvent) => void;
}

export async function streamAstInlineFix(params: StreamAstInlineFixParams): Promise<void> {
  const { projectId, request, signal, onEvent } = params;
  const response = await fetchMutatingWithCsrf(
    `/api/projects/${encodeURIComponent(projectId)}/ast-fix`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
      },
      body: JSON.stringify(request),
      signal,
    },
    'Inline AI fix request failed',
  );

  if (!response.ok) {
    const parsed = await parseErrorResponse(response, 'Inline AI fix request failed');
    throw new Error(parsed.message);
  }

  if (!response.body) {
    const text = await response.text();
    const { events } = parseSseFrames(`${text}\n\n`);
    for (const event of events) {
      onEvent(event);
    }
    return;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parsed = parseSseFrames(buffer);
      buffer = parsed.rest;
      for (const event of parsed.events) {
        onEvent(event);
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) {
      const trailing = parseSseFrames(`${buffer}\n\n`);
      for (const event of trailing.events) {
        onEvent(event);
      }
    }
  } finally {
    reader.releaseLock();
  }
}

export { buildInlineDiffPreviewFromEvent } from '../ast-rules/ast-rules-state.js';
export async function searchAstWorkspace(
  projectId: string,
  body: AstSearchRequest,
  signal?: AbortSignal,
): Promise<AstSearchResponse> {
  const response = await fetchMutatingWithCsrf(
    `/api/projects/${encodeURIComponent(projectId)}/ast-rules/search`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(body),
      signal,
    },
    'Failed to run AST workspace search',
  );
  return readJsonOrThrow<AstSearchResponse>(response, 'Failed to run AST workspace search');
}

export async function replaceAstWorkspace(
  projectId: string,
  body: AstReplaceRequest,
  signal?: AbortSignal,
): Promise<AstReplaceResponse> {
  const response = await fetchMutatingWithCsrf(
    `/api/projects/${encodeURIComponent(projectId)}/ast-rules/replace`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(body),
      signal,
    },
    'Failed to run AST workspace replace',
  );
  return readJsonOrThrow<AstReplaceResponse>(response, 'Failed to run AST workspace replace');
}
