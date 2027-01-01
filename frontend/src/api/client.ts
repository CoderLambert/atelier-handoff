/**
 * @file 提供前端 JSON、原始文件上传和二进制读取传输。
 * @implementation 统一错误解码与取消，修改请求复用 CSRF 引导及令牌续期；JSON 响应可携带 Zod Schema 在边界一次解析，并在编译期与运行时禁止非 rawBody 场景传入 string body 以防双重 JSON.stringify。
 * @updated 2027-01-01T14:00:00+08:00
 */
import { z, type ZodType } from 'zod';
import { bootstrapSchema } from './session-schemas';
import type { Bootstrap } from './types';

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
    readonly details?: Readonly<Record<string, unknown>>,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

type RequestOptions = {
  method?: string;
  signal?: AbortSignal;
  headers?: Readonly<Record<string, string>>;
} & ({ body?: unknown; rawBody?: never } | { body?: never; rawBody: Blob });

type RejectStringBody<Options> = Options extends { rawBody: Blob }
  ? Options
  : Options extends { body?: infer Body }
    ? unknown extends Body
      ? Options
      : [Extract<Exclude<Body, undefined>, string>] extends [never]
        ? Options
        : Options & { body?: never }
    : Options;

const csrfResponseSchema = z.looseObject({ csrfToken: z.string() });

let token: string | undefined;
let bootstrapRequest: Promise<Bootstrap> | undefined;
let csrfRequest: Promise<string> | undefined;

function assertNonStringBody(body: unknown): void {
  if (typeof body === 'string') {
    throw new TypeError(
      'api() automatically serializes options.body with JSON.stringify; pass a plain object instead of a string, or use rawBody for raw uploads.',
    );
  }
}

async function request(
  path: string,
  options: RequestOptions = {},
  csrf?: string,
): Promise<Response> {
  if (!options.rawBody) assertNonStringBody(options.body);
  const response = await fetch(path, {
    method: options.method ?? 'GET',
    signal: options.signal,
    headers: {
      ...(options.rawBody
        ? { 'Content-Type': 'application/octet-stream' }
        : options.body === undefined
          ? {}
          : { 'Content-Type': 'application/json' }),
      ...(options.headers ?? {}),
      ...(csrf ? { 'X-Atelier-Token': csrf } : {}),
    },
    body:
      options.rawBody ?? (options.body === undefined ? undefined : JSON.stringify(options.body)),
  });
  if (!response.ok) {
    const payload: unknown = await response.json().catch(() => undefined);
    const detail =
      typeof payload === 'object' && payload !== null && 'error' in payload
        ? payload.error
        : undefined;
    const message =
      typeof detail === 'object' && detail !== null && 'message' in detail
        ? detail.message
        : undefined;
    const code =
      typeof detail === 'object' && detail !== null && 'code' in detail ? detail.code : undefined;
    const rawDetails =
      typeof detail === 'object' && detail !== null && 'details' in detail
        ? detail.details
        : undefined;
    const details =
      typeof rawDetails === 'object' && rawDetails !== null && !Array.isArray(rawDetails)
        ? (rawDetails as Readonly<Record<string, unknown>>)
        : undefined;
    throw new ApiError(
      typeof message === 'string' ? message : `HTTP ${response.status}`,
      response.status,
      typeof code === 'string' ? code : undefined,
      details,
    );
  }
  return response;
}

async function requestJson(
  path: string,
  options: RequestOptions = {},
  csrf?: string,
): Promise<unknown> {
  const response = await request(path, options, csrf);
  return response.status === 204 ? undefined : response.json();
}

export async function apiRawResponse(
  path: string,
  options: { signal?: AbortSignal; headers?: Readonly<Record<string, string>> } = {},
): Promise<Response> {
  return request(path, options);
}

export async function apiBytes(path: string, options: { signal?: AbortSignal } = {}) {
  const response = await request(path, options);
  return response.arrayBuffer();
}

export async function apiAudio<Options extends { body?: unknown; signal?: AbortSignal } = {}>(
  path: string,
  options?: Options & RejectStringBody<Options>,
): Promise<{ blob: Blob; contentType: string }> {
  const resolved: { body?: unknown; signal?: AbortSignal } = options ?? {};
  assertNonStringBody(resolved.body);
  const run = async (csrf?: string) => {
    const response = await request(
      path,
      { method: 'POST', body: resolved.body, signal: resolved.signal },
      csrf,
    );
    const rawContentType = response.headers.get('content-type') ?? '';
    const contentType = rawContentType.split(';')[0]?.trim().toLowerCase() || '';
    const bytes = await response.arrayBuffer();
    if (!contentType.startsWith('audio/') || bytes.byteLength === 0) {
      throw new ApiError(
        `语音合成返回了无效音频响应（${contentType || 'unknown'}，${bytes.byteLength} 字节）`,
        response.status,
        'TTS_INVALID_AUDIO',
      );
    }
    const blob = new Blob([bytes], { type: contentType });
    return { blob, contentType };
  };
  const current = token ?? (await readCsrfToken());
  resolved.signal?.throwIfAborted();
  try {
    return await run(current);
  } catch (error) {
    if (!(error instanceof ApiError) || error.code !== 'TOKEN_REQUIRED') throw error;
    const nextToken = token && token !== current ? token : await readCsrfToken();
    resolved.signal?.throwIfAborted();
    return run(nextToken);
  }
}

function readCsrfToken(): Promise<string> {
  csrfRequest ??= requestJson('/api/bootstrap')
    .then((payload) => {
      const { csrfToken } = csrfResponseSchema.parse(payload);
      token = csrfToken;
      return csrfToken;
    })
    .finally(() => {
      csrfRequest = undefined;
    });
  return csrfRequest;
}

function readBootstrap(signal?: AbortSignal): Promise<Bootstrap> {
  return requestJson('/api/bootstrap', { signal }).then((payload) => {
    signal?.throwIfAborted();
    const result = bootstrapSchema.parse(payload);
    token = result.csrfToken;
    return result;
  });
}

export function bootstrap(signal?: AbortSignal): Promise<Bootstrap> {
  // Query reads must be cancellable without aborting callers that only need a CSRF token.
  if (signal) return readBootstrap(signal);
  bootstrapRequest ??= readBootstrap().finally(() => {
    bootstrapRequest = undefined;
  });
  return bootstrapRequest;
}

export function api<Result, Options extends RequestOptions = RequestOptions>(
  path: string,
  options: Options & { schema: ZodType<Result> } & RejectStringBody<Options>,
): Promise<Result>;
export function api<Options extends RequestOptions = RequestOptions>(
  path: string,
  options?: Options & RejectStringBody<Options>,
): Promise<unknown>;
export async function api<Result>(
  path: string,
  options: RequestOptions & { schema?: ZodType<Result> } = {},
): Promise<Result | unknown> {
  if (!options.rawBody) assertNonStringBody(options.body);
  const read = (csrf?: string) => requestJson(path, options, csrf).then((result) => parse(result));
  const parse = (result: unknown): Result | unknown =>
    options.schema ? options.schema.parse(result) : result;

  if (!options.method || ['GET', 'HEAD'].includes(options.method)) return read();
  const current = token ?? (await readCsrfToken());
  options.signal?.throwIfAborted();
  try {
    return await read(current);
  } catch (error) {
    if (!(error instanceof ApiError) || error.code !== 'TOKEN_REQUIRED') throw error;
    const nextToken = token && token !== current ? token : await readCsrfToken();
    options.signal?.throwIfAborted();
    return read(nextToken);
  }
}
