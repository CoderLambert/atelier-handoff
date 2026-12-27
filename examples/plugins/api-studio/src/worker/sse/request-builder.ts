/**
 * @file 提供 SSE 流式请求的 URL、查询参数、认证头与请求体构建器。
 * @implementation 完成模板变量替换、敏感参数/Header 收集、GraphQL/Form/JSON 请求体构造以及静态 SSRF URL 校验。
 * @updated 2026-12-27T05:25:00-06:00
 */
import { buildGraphqlRequestPayload, extractGraphqlVariableSecrets } from '../../shared/graphql.js';
import {
  isSensitiveHeaderName,
  isSensitiveQueryKey,
  redactSecretsInString,
  redactUrl,
} from '../../shared/redaction.js';
import { validateRequestUrlSafety } from '../../shared/ssrf.js';
import { resolveTemplateString } from '../../shared/template.js';
import type { HttpMethod, SseSessionState } from '../../shared/types.js';
import { collectUrlSecrets, createInitialSseState, type SseConnectOptions } from './transport.js';

export interface BuildSseRequestSpecParams {
  options: SseConnectOptions;
  method: HttpMethod;
  rawUrl: string;
  blockCloudMetadata: boolean;
  vars: Record<string, string>;
  secretValues: string[];
  startedAt: string;
}

export type BuildSseRequestSpecResult =
  | {
      ok: true;
      parsedUrl: URL;
      safeUrl: string;
      headersRecord: Record<string, string>;
      requestBodyBuf: Buffer | undefined;
      authApiKeyHeaderLower: string | null;
    }
  | {
      ok: false;
      errorState: SseSessionState;
    };

export function buildSseRequestSpec(params: BuildSseRequestSpecParams): BuildSseRequestSpecResult {
  const { options, method, rawUrl, blockCloudMetadata, vars, secretValues, startedAt } = params;

  let resolvedUrl = resolveTemplateString(rawUrl, { variables: vars }).trim();
  if (!resolvedUrl) {
    return {
      ok: false,
      errorState: {
        ...createInitialSseState(),
        status: 'error',
        method,
        lastError: 'SSE URL is required.',
      },
    };
  }

  // Append enabled query params (preserving #fragment order)
  const queryEntries: Array<[string, string]> = [];
  for (const p of options.params ?? []) {
    if (!p.enabled || !p.key.trim()) continue;
    const k = resolveTemplateString(p.key.trim(), { variables: vars });
    const v = resolveTemplateString(p.value, { variables: vars });
    queryEntries.push([k, v]);
    if (isSensitiveQueryKey(k) && v.trim().length >= 4) {
      secretValues.push(v.trim());
    }
  }

  // Apply auth config
  const headersRecord: Record<string, string> = {};
  const deleteHeaderCI = (rec: Record<string, string>, target: string) => {
    const lower = target.toLowerCase();
    for (const k of Object.keys(rec)) {
      if (k.toLowerCase() === lower) delete rec[k];
    }
  };

  for (const h of options.headers ?? []) {
    if (!h.enabled || !h.key.trim()) continue;
    const key = resolveTemplateString(h.key.trim(), { variables: vars });
    const val = resolveTemplateString(h.value, { variables: vars });
    deleteHeaderCI(headersRecord, key);
    headersRecord[key] = val;
    if (isSensitiveHeaderName(key) && val.trim().length >= 4) {
      const trimmedVal = val.trim();
      secretValues.push(trimmedVal);
      const schemeMatch = /^(?:Bearer|Basic)\s+(.+)$/iu.exec(trimmedVal);
      if (schemeMatch && schemeMatch[1] && schemeMatch[1].trim().length >= 4) {
        secretValues.push(schemeMatch[1].trim());
      }
    }
  }

  const auth = options.auth;
  let authApiKeyHeaderLower: string | null = null;
  if (auth && auth.type === 'bearer' && auth.token) {
    const tok = resolveTemplateString(auth.token, { variables: vars });
    if (tok) {
      deleteHeaderCI(headersRecord, 'Authorization');
      headersRecord['Authorization'] = `Bearer ${tok}`;
      secretValues.push(tok);
    }
  } else if (auth && auth.type === 'basic' && (auth.username || auth.password)) {
    const u = resolveTemplateString(auth.username, { variables: vars });
    const p = resolveTemplateString(auth.password, { variables: vars });
    const encoded = Buffer.from(`${u}:${p}`, 'utf8').toString('base64');
    deleteHeaderCI(headersRecord, 'Authorization');
    headersRecord['Authorization'] = `Basic ${encoded}`;
    if (p) secretValues.push(p);
    secretValues.push(encoded);
  } else if (auth && auth.type === 'apikey' && auth.key && auth.value) {
    const k = resolveTemplateString(auth.key, { variables: vars });
    const v = resolveTemplateString(auth.value, { variables: vars });
    if (v) secretValues.push(v);
    if (auth.in === 'query') {
      queryEntries.push([k, v]);
    } else {
      deleteHeaderCI(headersRecord, k);
      headersRecord[k] = v;
      authApiKeyHeaderLower = k.toLowerCase();
    }
  }

  // Append query params to URL safely
  if (queryEntries.length > 0) {
    try {
      const parsedForQuery = new URL(resolvedUrl);
      for (const [k, v] of queryEntries) {
        parsedForQuery.searchParams.append(k, v);
      }
      resolvedUrl = parsedForQuery.toString();
    } catch {
      // Will be caught by validateRequestUrlSafety below
    }
  }

  collectUrlSecrets(resolvedUrl, secretValues);

  // Prepare request body if applicable
  let requestBodyBuf: Buffer | undefined;
  const bodyCfg = options.body;
  const hasBody = method !== 'GET' && method !== 'HEAD' && bodyCfg && bodyCfg.mode !== 'none';
  if (hasBody && bodyCfg) {
    if (bodyCfg.mode === 'graphql') {
      const gqlRes = buildGraphqlRequestPayload(bodyCfg.graphql, bodyCfg.content, (s) =>
        resolveTemplateString(s, { variables: vars }),
      );
      if (!gqlRes.ok) {
        return {
          ok: false,
          errorState: {
            ...createInitialSseState(),
            status: 'error',
            method,
            url: redactUrl(rawUrl, secretValues),
            redactedUrl: redactUrl(resolvedUrl, secretValues),
            lastError: redactSecretsInString(
              gqlRes.error ?? 'Invalid GraphQL payload.',
              secretValues,
            ),
          },
        };
      }
      for (const s of extractGraphqlVariableSecrets(bodyCfg.graphql?.variables ?? '')) {
        secretValues.push(s);
      }
      requestBodyBuf = Buffer.from(gqlRes.json ?? '', 'utf8');
      if (!Object.keys(headersRecord).some((k) => k.toLowerCase() === 'content-type')) {
        headersRecord['Content-Type'] = 'application/json';
      }
    } else if (bodyCfg.mode === 'form-urlencoded') {
      const form = new URLSearchParams();
      for (const row of bodyCfg.formRows ?? []) {
        if (!row.enabled || !row.key.trim()) continue;
        const k = resolveTemplateString(row.key.trim(), { variables: vars });
        const v = resolveTemplateString(row.value, { variables: vars });
        form.append(k, v);
        if (isSensitiveQueryKey(k) && v.trim().length >= 4) {
          secretValues.push(v.trim());
        }
      }
      requestBodyBuf = Buffer.from(form.toString(), 'utf8');
      if (!Object.keys(headersRecord).some((k) => k.toLowerCase() === 'content-type')) {
        headersRecord['Content-Type'] = 'application/x-www-form-urlencoded';
      }
    } else {
      const resolvedBody = resolveTemplateString(bodyCfg.content ?? '', { variables: vars });
      if (resolvedBody) {
        requestBodyBuf = Buffer.from(resolvedBody, 'utf8');
        if (
          bodyCfg.mode === 'json' &&
          !Object.keys(headersRecord).some((k) => k.toLowerCase() === 'content-type')
        ) {
          headersRecord['Content-Type'] = 'application/json';
        }
      }
    }
  }

  // Ensure SSE Accept & Cache-Control headers exist
  if (!Object.keys(headersRecord).some((k) => k.toLowerCase() === 'accept')) {
    headersRecord['Accept'] = 'text/event-stream';
  }
  if (!Object.keys(headersRecord).some((k) => k.toLowerCase() === 'cache-control')) {
    headersRecord['Cache-Control'] = 'no-cache';
  }
  if (
    requestBodyBuf &&
    !Object.keys(headersRecord).some((k) => k.toLowerCase() === 'content-length')
  ) {
    headersRecord['Content-Length'] = String(requestBodyBuf.byteLength);
  }

  const safeUrl = redactUrl(resolvedUrl, secretValues);
  const safety = validateRequestUrlSafety(resolvedUrl, { blockCloudMetadata });
  if (!safety.allowed || !safety.parsed) {
    return {
      ok: false,
      errorState: {
        ...createInitialSseState(),
        status: 'error',
        method,
        url: redactUrl(rawUrl, secretValues),
        redactedUrl: safeUrl,
        startedAt,
        lastError: redactSecretsInString(safety.reason ?? 'Blocked SSE target URL.', secretValues),
      },
    };
  }

  return {
    ok: true,
    parsedUrl: safety.parsed,
    safeUrl,
    headersRecord,
    requestBodyBuf,
    authApiKeyHeaderLower,
  };
}
