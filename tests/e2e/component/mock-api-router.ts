/**
 * @file 为 L2 组件浏览器测试提供声明式 Mock HTTP/SSE 路由与竞态门闩工具。
 * @implementation 封装按 HTTP 方法与路径/正则匹配的路由表、请求体录制、可控 defer() 挂起/取消门闩与多窗口 SSE 推流频道，消除组件测试中大量重复的 if (url.pathname === ...) 样板代码。
 * @updated 2026-12-30T23:59:00+08:00
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  readJsonBody,
  sendJsonResponse,
  type ComponentRouteHandler,
} from '#e2e/drivers/component-bundle.js';

type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'ALL';

interface RecordedRequest {
  readonly method: string;
  readonly pathname: string;
  readonly search: string;
  readonly body: Record<string, unknown>;
}

interface MockRouteContext {
  readonly req: IncomingMessage;
  readonly res: ServerResponse;
  readonly url: URL;
  readonly method: string;
  readonly body: Record<string, unknown>;
  readonly match: RegExpMatchArray | null;
  readonly json: (payload: unknown, statusCode?: number) => void;
  readonly text: (payload: string, statusCode?: number, contentType?: string) => void;
}

type RouteResponder =
  | ((ctx: MockRouteContext) => unknown | Promise<unknown>)
  | Record<string, unknown>
  | readonly unknown[];

interface DeferredRouteControl {
  readonly waitForRequest: () => Promise<MockRouteContext>;
  readonly waitForAbort: () => Promise<void>;
  readonly release: (payload?: unknown, statusCode?: number) => void;
  readonly isPending: () => boolean;
}

interface MockSseChannel {
  readonly push: (eventName: string, data: unknown) => void;
  readonly pushRaw: (chunk: string) => void;
  readonly connectionCount: () => number;
  readonly closeAll: () => void;
}

export interface MockApiRouter {
  readonly get: (path: string | RegExp, responder: RouteResponder) => MockApiRouter;
  readonly post: (path: string | RegExp, responder: RouteResponder) => MockApiRouter;
  readonly put: (path: string | RegExp, responder: RouteResponder) => MockApiRouter;
  readonly patch: (path: string | RegExp, responder: RouteResponder) => MockApiRouter;
  readonly delete: (path: string | RegExp, responder: RouteResponder) => MockApiRouter;
  readonly all: (path: string | RegExp, responder: RouteResponder) => MockApiRouter;
  readonly defer: (
    method: HttpMethod,
    path: string | RegExp,
    options?: {
      readonly predicate?: (ctx: MockRouteContext) => boolean;
      readonly defaultPayload?: unknown;
      readonly defaultStatus?: number;
    },
  ) => DeferredRouteControl;
  readonly sse: (path: string | RegExp) => MockSseChannel;
  readonly requests: (filter?: {
    readonly method?: HttpMethod;
    readonly path?: string | RegExp;
  }) => readonly RecordedRequest[];
  readonly handler: ComponentRouteHandler;
  readonly close: () => void;
}

interface RouteEntry {
  readonly method: HttpMethod;
  readonly pattern: string | RegExp;
  readonly handler: (ctx: MockRouteContext) => Promise<boolean>;
}

function matchesPattern(pattern: string | RegExp, pathname: string): RegExpMatchArray | null {
  if (typeof pattern === 'string') {
    return pathname === pattern ? [pathname] : null;
  }
  return pathname.match(pattern);
}

export function createMockApiRouter(): MockApiRouter {
  const routes: RouteEntry[] = [];
  const recorded: RecordedRequest[] = [];
  const sseChannels: MockSseChannel[] = [];
  const activeReleaseFns = new Set<() => void>();

  const register = (
    method: HttpMethod,
    pattern: string | RegExp,
    responder: RouteResponder,
  ): MockApiRouter => {
    routes.push({
      method,
      pattern,
      async handler(ctx) {
        if (typeof responder === 'function') {
          const result = await responder(ctx);
          if (!ctx.res.headersSent && !ctx.res.writableEnded && !ctx.res.destroyed) {
            ctx.json(result ?? { ok: true }, 200);
          }
          return true;
        }
        ctx.json(responder, 200);
        return true;
      },
    });
    return router;
  };

  const defer: MockApiRouter['defer'] = (method, pattern, options) => {
    let pendingCtx: MockRouteContext | null = null;
    let releaseResolver: ((value: { payload?: unknown; statusCode?: number }) => void) | null =
      null;
    let requestWaiters: Array<(ctx: MockRouteContext) => void> = [];
    let abortWaiters: Array<() => void> = [];
    let aborted = false;

    const cleanupRelease = (): void => {
      if (releaseResolver) {
        const resolve = releaseResolver;
        releaseResolver = null;
        pendingCtx = null;
        resolve({ payload: options?.defaultPayload, statusCode: options?.defaultStatus });
      }
    };
    activeReleaseFns.add(cleanupRelease);

    routes.push({
      method,
      pattern,
      async handler(ctx) {
        if (options?.predicate && !options.predicate(ctx)) {
          return false;
        }
        aborted = false;
        pendingCtx = ctx;
        const waiters = requestWaiters;
        requestWaiters = [];
        for (const notify of waiters) {
          notify(ctx);
        }

        const outcome = await new Promise<{
          aborted?: boolean;
          payload?: unknown;
          statusCode?: number;
        }>((resolve) => {
          releaseResolver = (value) => {
            resolve(value);
          };
          ctx.res.once('close', () => {
            if (!ctx.res.writableEnded) {
              aborted = true;
              releaseResolver = null;
              pendingCtx = null;
              const currentAbortWaiters = abortWaiters;
              abortWaiters = [];
              for (const notifyAbort of currentAbortWaiters) {
                notifyAbort();
              }
              resolve({ aborted: true });
            }
          });
        });

        if (outcome.aborted || ctx.res.destroyed || ctx.res.writableEnded) {
          return true;
        }
        const payload = outcome.payload !== undefined ? outcome.payload : options?.defaultPayload;
        const statusCode = outcome.statusCode ?? options?.defaultStatus ?? 200;
        ctx.json(payload ?? { ok: true }, statusCode);
        return true;
      },
    });

    return {
      waitForRequest(): Promise<MockRouteContext> {
        if (pendingCtx) {
          return Promise.resolve(pendingCtx);
        }
        return new Promise<MockRouteContext>((resolve) => {
          requestWaiters.push(resolve);
        });
      },
      waitForAbort(): Promise<void> {
        if (aborted) {
          return Promise.resolve();
        }
        return new Promise<void>((resolve) => {
          abortWaiters.push(resolve);
        });
      },
      release(payload?: unknown, statusCode?: number): void {
        if (!releaseResolver) {
          return;
        }
        const resolve = releaseResolver;
        releaseResolver = null;
        pendingCtx = null;
        resolve({ payload, statusCode });
      },
      isPending(): boolean {
        return pendingCtx !== null;
      },
    };
  };

  const sse: MockApiRouter['sse'] = (pattern) => {
    const streams = new Set<ServerResponse>();
    routes.push({
      method: 'GET',
      pattern,
      async handler(ctx) {
        ctx.res.writeHead(200, {
          'content-type': 'text/event-stream; charset=utf-8',
          'cache-control': 'no-cache',
          connection: 'keep-alive',
        });
        ctx.res.write(': connected\n\n');
        streams.add(ctx.res);
        ctx.res.once('close', () => {
          streams.delete(ctx.res);
        });
        return true;
      },
    });

    const channel: MockSseChannel = {
      push(eventName: string, data: unknown): void {
        const frame = `event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`;
        for (const stream of streams) {
          if (!stream.writableEnded && !stream.destroyed) {
            stream.write(frame);
          }
        }
      },
      pushRaw(chunk: string): void {
        for (const stream of streams) {
          if (!stream.writableEnded && !stream.destroyed) {
            stream.write(chunk);
          }
        }
      },
      connectionCount(): number {
        return streams.size;
      },
      closeAll(): void {
        for (const stream of streams) {
          if (!stream.writableEnded && !stream.destroyed) {
            stream.end();
          }
        }
        streams.clear();
      },
    };

    sseChannels.push(channel);
    return channel;
  };

  const handler: ComponentRouteHandler = async (req, res, url) => {
    const method = (req.method ?? 'GET').toUpperCase();
    const body = method === 'GET' || method === 'HEAD' ? {} : await readJsonBody(req);
    recorded.push({
      method,
      pathname: url.pathname,
      search: url.search,
      body,
    });

    for (const route of routes) {
      if (route.method !== 'ALL' && route.method !== method) {
        continue;
      }
      const match = matchesPattern(route.pattern, url.pathname);
      if (!match) {
        continue;
      }
      const ctx: MockRouteContext = {
        req,
        res,
        url,
        method,
        body,
        match,
        json(payload: unknown, statusCode = 200): void {
          sendJsonResponse(res, statusCode, payload);
        },
        text(payload: string, statusCode = 200, contentType = 'text/plain; charset=utf-8'): void {
          res.writeHead(statusCode, {
            'content-type': contentType,
            'content-length': Buffer.byteLength(payload, 'utf8'),
          });
          res.end(payload);
        },
      };
      const handled = await route.handler(ctx);
      if (handled) {
        return;
      }
    }

    sendJsonResponse(res, 404, { ok: false, path: url.pathname, method });
  };

  const router: MockApiRouter = {
    get: (path, responder) => register('GET', path, responder),
    post: (path, responder) => register('POST', path, responder),
    put: (path, responder) => register('PUT', path, responder),
    patch: (path, responder) => register('PATCH', path, responder),
    delete: (path, responder) => register('DELETE', path, responder),
    all: (path, responder) => register('ALL', path, responder),
    defer,
    sse,
    requests(filter) {
      if (!filter) {
        return [...recorded];
      }
      return recorded.filter((item) => {
        if (filter.method && filter.method !== 'ALL' && item.method !== filter.method) {
          return false;
        }
        if (filter.path && !matchesPattern(filter.path, item.pathname)) {
          return false;
        }
        return true;
      });
    },
    handler,
    close(): void {
      for (const release of activeReleaseFns) {
        release();
      }
      activeReleaseFns.clear();
      for (const channel of sseChannels) {
        channel.closeAll();
      }
    },
  };

  return router;
}
