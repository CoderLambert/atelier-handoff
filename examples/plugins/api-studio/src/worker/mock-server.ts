/**
 * @file 实现基于 OpenAPI Schema 的轻量内置本地 Mock Server（绑定 127.0.0.1）。
 * @implementation 按当前集合编译路由（支持 {id} / :id 路径参数），自动校验必填查询参数与请求体 required 字段，并基于 responseSchema 生成拟真 JSON 响应，支持随机或指定端口启停与状态同步。
 * @updated 2026-12-28T12:52:00-08:00
 */
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { buildSchemaRootDoc } from '../shared/data-models.js';
import {
  clampMockDelayMs,
  expandMockFakerTokens,
  matchMockExpectationRule,
  sanitizeMockHeaderPair,
} from '../shared/mock-rules.js';
import { generateExampleFromSchema, resolveSchemaRef } from '../shared/schema-engine.js';
import type { ApiCollection, ApiEndpoint, MockServerState } from '../shared/types.js';

interface CompiledMockRoute {
  method: string;
  pattern: string;
  regex: RegExp;
  paramNames: string[];
  endpoint: ApiEndpoint;
  schemaRootDoc?: Record<string, unknown>;
}

function extractRoutePath(rawUrl: string): string {
  const cleaned = rawUrl.replace(/\{\{[^}]+\}\}/gu, '').trim();
  if (!cleaned) return '/';
  try {
    if (/^https?:\/\//iu.test(cleaned)) {
      return new URL(cleaned).pathname || '/';
    }
  } catch {
    /* Fall through to path normalization */
  }
  const qIdx = cleaned.indexOf('?');
  const pathOnly = qIdx >= 0 ? cleaned.slice(0, qIdx) : cleaned;
  return pathOnly.startsWith('/') ? pathOnly : `/${pathOnly}`;
}

export function compileMockRoutes(collections: readonly ApiCollection[]): CompiledMockRoute[] {
  const routes: CompiledMockRoute[] = [];
  for (const col of collections) {
    const schemaRootDoc = buildSchemaRootDoc(col.schemas);
    for (const ep of col.endpoints) {
      const pathPattern = extractRoutePath(ep.url);
      const paramNames: string[] = [];
      const regexSrc = pathPattern
        .split('/')
        .map((segment) => {
          if (!segment) return '';
          if (segment.startsWith('{') && segment.endsWith('}')) {
            paramNames.push(segment.slice(1, -1));
            return '([^/]+)';
          }
          if (segment.startsWith(':')) {
            paramNames.push(segment.slice(1));
            return '([^/]+)';
          }
          return segment.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
        })
        .join('/');
      routes.push({
        method: ep.method.toUpperCase(),
        pattern: pathPattern,
        regex: new RegExp(`^${regexSrc || '/'}/?$`, 'u'),
        paramNames,
        endpoint: ep,
        schemaRootDoc,
      });
    }
  }
  return routes;
}

async function readIncomingBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total <= 256 * 1024) {
        chunks.push(chunk);
      }
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload, null, 2);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS,HEAD',
    'Access-Control-Allow-Headers': '*',
    'X-API-Studio-Mock': 'true',
  });
  res.end(body);
}

export interface LocalMockServerController {
  start(collections: readonly ApiCollection[], port?: number): Promise<MockServerState>;
  updateRoutes(collections: readonly ApiCollection[]): MockServerState;
  stop(): Promise<MockServerState>;
  getState(): MockServerState;
}

export function createLocalMockServer(
  onStatusChange?: (state: MockServerState) => void,
): LocalMockServerController {
  let server: http.Server | null = null;
  let routes: CompiledMockRoute[] = [];
  let state: MockServerState = {
    running: false,
    port: null,
    baseUrl: null,
    routeCount: 0,
    startedAt: null,
    lastRequestAt: null,
    requestCount: 0,
  };

  function emit(): void {
    onStatusChange?.({ ...state });
  }

  async function handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const method = (req.method || 'GET').toUpperCase();
    if (method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS,HEAD',
        'Access-Control-Allow-Headers': '*',
      });
      res.end();
      return;
    }

    const reqUrl = new URL(req.url || '/', `http://127.0.0.1:${state.port ?? 80}`);
    const pathname = reqUrl.pathname;

    state = {
      ...state,
      lastRequestAt: new Date().toISOString(),
      requestCount: state.requestCount + 1,
    };

    const matched = routes.find((r) => r.method === method && r.regex.test(pathname));
    if (!matched) {
      sendJson(res, 404, {
        error: 'MOCK_ROUTE_NOT_FOUND',
        message: `No mock route matched ${method} ${pathname}`,
        availableRoutes: routes.slice(0, 20).map((r) => `${r.method} ${r.pattern}`),
      });
      return;
    }

    const ep = matched.endpoint;
    const enabledMockRules = (ep.mockRules ?? []).filter((r) => r.enabled);
    const needsBodyForRule = enabledMockRules.some((r) =>
      (r.conditions ?? []).some((c) => c.location === 'body'),
    );
    const needsBodyForSchema = Boolean(ep.requestSchema && method !== 'GET' && method !== 'HEAD');

    let rawBody = '';
    let parsedBody: unknown = undefined;
    let bodyJsonInvalid = false;
    if ((needsBodyForRule || needsBodyForSchema) && method !== 'GET' && method !== 'HEAD') {
      rawBody = await readIncomingBody(req);
      if (rawBody.trim()) {
        try {
          parsedBody = JSON.parse(rawBody);
        } catch {
          bodyJsonInvalid = true;
        }
      }
    }

    // 1. Evaluate advanced conditional Mock Expectations before schema fallback
    const matchedRule = matchMockExpectationRule(enabledMockRules, {
      query: reqUrl.searchParams,
      headers: req.headers,
      parsedBody,
    });
    if (matchedRule) {
      const delayMs = clampMockDelayMs(matchedRule.delayMs);
      if (delayMs > 0) {
        await new Promise<void>((resolve) => {
          setTimeout(resolve, delayMs);
        });
      }
      const statusCode =
        Number.isInteger(matchedRule.statusCode) &&
        matchedRule.statusCode >= 100 &&
        matchedRule.statusCode <= 599
          ? matchedRule.statusCode
          : 200;
      const customHeaders: Record<string, string> = {
        'Access-Control-Allow-Origin': '*',
        'X-API-Studio-Mock': '1',
      };
      const rawRuleLabel = (matchedRule.name || matchedRule.id).trim();
      let asciiRuleLabel = matchedRule.id;
      if (/^[\x20-\x7E]+$/u.test(rawRuleLabel)) {
        asciiRuleLabel = rawRuleLabel;
      } else {
        try {
          asciiRuleLabel = encodeURIComponent(rawRuleLabel);
        } catch {
          asciiRuleLabel = matchedRule.id;
        }
      }
      const ruleNameHeader = sanitizeMockHeaderPair(
        'X-API-Studio-Mock-Rule',
        asciiRuleLabel || matchedRule.id,
      );
      if (ruleNameHeader) {
        customHeaders[ruleNameHeader[0]] = ruleNameHeader[1];
      }
      let hasContentType = false;
      for (const h of matchedRule.headers ?? []) {
        if (!h.enabled || !h.key.trim()) continue;
        const pair = sanitizeMockHeaderPair(h.key, expandMockFakerTokens(h.value));
        if (!pair) continue;
        const lowerKey = pair[0].toLowerCase();
        if (
          lowerKey === 'access-control-allow-origin' ||
          lowerKey.startsWith('x-api-studio-mock') ||
          lowerKey === 'content-length' ||
          lowerKey === 'transfer-encoding'
        ) {
          continue;
        }
        if (lowerKey === 'content-type') hasContentType = true;
        customHeaders[pair[0]] = pair[1];
      }
      if (!hasContentType) {
        customHeaders['Content-Type'] = 'application/json; charset=utf-8';
      }
      const bodyText = expandMockFakerTokens(matchedRule.body ?? '');
      res.writeHead(statusCode, customHeaders);
      res.end(bodyText);
      return;
    }

    // 2. Fallback: Validate required query params declared in OpenAPI / endpoint params
    const requiredQueryParams = ep.params.filter((p) => p.enabled && p.required && p.key.trim());
    if (requiredQueryParams.length > 0) {
      const missingParams = requiredQueryParams
        .map((p) => p.key.trim())
        .filter((k) => {
          const val = reqUrl.searchParams.get(k);
          return val === null || val.trim() === '';
        });
      if (missingParams.length > 0) {
        sendJson(res, 400, {
          error: 'MOCK_MISSING_REQUIRED_PARAMS',
          message: `Missing required query parameters: ${missingParams.join(', ')}`,
          missing: missingParams,
        });
        return;
      }
    }
    if (needsBodyForSchema && ep.requestSchema) {
      if (bodyJsonInvalid) {
        sendJson(res, 400, {
          error: 'MOCK_INVALID_JSON',
          message: 'Request body must be valid JSON.',
        });
        return;
      }
      const resolvedReqSchema =
        resolveSchemaRef(ep.requestSchema, matched.schemaRootDoc) ?? ep.requestSchema;
      const requiredFields = Array.isArray(resolvedReqSchema.required)
        ? resolvedReqSchema.required.filter((f): f is string => typeof f === 'string')
        : [];
      if (requiredFields.length > 0) {
        const bodyObj =
          parsedBody && typeof parsedBody === 'object' && !Array.isArray(parsedBody)
            ? (parsedBody as Record<string, unknown>)
            : {};
        const missing = requiredFields.filter(
          (field) =>
            !Object.prototype.hasOwnProperty.call(bodyObj, field) || bodyObj[field] === undefined,
        );
        if (missing.length > 0) {
          sendJson(res, 400, {
            error: 'MOCK_MISSING_REQUIRED_FIELDS',
            message: `Missing required request body fields: ${missing.join(', ')}`,
            missing,
          });
          return;
        }
      }
    }

    const mockPayload = ep.responseSchema
      ? generateExampleFromSchema(ep.responseSchema, matched.schemaRootDoc)
      : {
          mock: true,
          endpoint: ep.name,
          method: ep.method,
          path: pathname,
          timestamp: new Date().toISOString(),
        };

    sendJson(res, method === 'POST' ? 201 : 200, mockPayload);
  }

  return {
    async start(collections, port = 0) {
      if (server) {
        routes = compileMockRoutes(collections);
        state = { ...state, routeCount: routes.length };
        emit();
        return { ...state };
      }

      routes = compileMockRoutes(collections);
      const nextServer = http.createServer((req, res) => {
        void handleRequest(req, res).catch((err) => {
          sendJson(res, 500, {
            error: 'MOCK_INTERNAL_ERROR',
            message: err instanceof Error ? err.message : String(err),
          });
        });
      });

      const listenPort = Number.isInteger(port) && port >= 0 && port <= 65535 ? port : 0;
      await new Promise<void>((resolve, reject) => {
        nextServer.once('error', reject);
        nextServer.listen(listenPort, '127.0.0.1', () => {
          nextServer.off('error', reject);
          resolve();
        });
      });

      const addr = nextServer.address() as AddressInfo | null;
      const boundPort = addr?.port ?? listenPort;
      server = nextServer;
      state = {
        running: true,
        port: boundPort,
        baseUrl: `http://127.0.0.1:${boundPort}`,
        routeCount: routes.length,
        startedAt: new Date().toISOString(),
        lastRequestAt: null,
        requestCount: 0,
      };
      emit();
      return { ...state };
    },

    updateRoutes(collections) {
      routes = compileMockRoutes(collections);
      state = { ...state, routeCount: routes.length };
      if (state.running) emit();
      return { ...state };
    },

    async stop() {
      const current = server;
      server = null;
      if (current) {
        await new Promise<void>((resolve) => {
          current.close(() => resolve());
        });
      }
      state = {
        running: false,
        port: null,
        baseUrl: null,
        routeCount: 0,
        startedAt: null,
        lastRequestAt: null,
        requestCount: 0,
      };
      emit();
      return { ...state };
    },

    getState() {
      return { ...state };
    },
  };
}
