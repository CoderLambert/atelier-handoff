/**
 * @file 提供带逐跳 SSRF 拦截、跨源敏感头剥离与 Cookie Jar 更新的 HTTP 重定向执行循环。
 * @implementation 强制 manual redirect，对每跳协议、目标地址、跨源敏感头及 301/302/303 方法降级进行校验与同步处理。
 * @updated 2026-12-27T05:25:00-06:00
 */
import {
  applySetCookiesToJar,
  buildMergedCookieHeader,
  matchCookiesForUrl,
  parseSetCookiesForUrl,
} from '../../shared/cookie-jar.js';
import { validateRequestUrlSafety } from '../../shared/ssrf.js';
import type { ApiEndpoint, CookieJarEntry, HttpMethod } from '../../shared/types.js';
import {
  REDIRECT_STATUSES,
  extractRawSetCookies,
  getManualCookieHeaderKey,
  stripSensitiveHeadersForCrossOrigin,
} from './response-codec.js';

export interface ExecuteWithRedirectsParams {
  endpoint: ApiEndpoint;
  resolvedUrl: string;
  initialOrigin: string;
  headers: Record<string, string>;
  bodyPayload: BodyInit | undefined;
  outboundBodySummary: string | undefined;
  manualCookieHeader: string;
  authApiKeyHeaderLower: string | null;
  followRedirects: boolean;
  maxRedirects: number;
  useCookieJar: boolean;
  blockCloudMetadata: boolean;
  workingJar: CookieJarEntry[];
  secretValues: string[];
  deadlineSignal: AbortSignal;
  safeTransport: (url: string, init: RequestInit) => Promise<Response>;
  resolveStr: (input: string) => string;
}

export interface RedirectLoopMeta {
  lastOutboundMethod: HttpMethod;
  lastOutboundUrl: string;
  lastOutboundHeaders: Record<string, string>;
  lastOutboundBody: string | undefined;
  workingJar: CookieJarEntry[];
}

export type ExecuteWithRedirectsResult =
  | {
      blocked: false;
      res: Response;
      meta: RedirectLoopMeta;
    }
  | {
      blocked: true;
      reason: string;
      url: string;
      meta: RedirectLoopMeta;
    };

export async function executeWithRedirects(
  params: ExecuteWithRedirectsParams,
): Promise<ExecuteWithRedirectsResult> {
  const {
    endpoint,
    outboundBodySummary,
    manualCookieHeader,
    authApiKeyHeaderLower,
    followRedirects,
    maxRedirects,
    useCookieJar,
    blockCloudMetadata,
    secretValues,
    deadlineSignal,
    safeTransport,
    resolveStr,
  } = params;

  let currentUrl = params.resolvedUrl;
  let currentOrigin = params.initialOrigin;
  let isInitialOrigin = true;
  let currentMethod = endpoint.method;
  let currentHeaders = { ...params.headers };
  let currentBody = params.bodyPayload;
  let workingJar = params.workingJar;
  let lastOutboundMethod = endpoint.method;
  let lastOutboundUrl = params.resolvedUrl;
  let lastOutboundHeaders: Record<string, string> = { ...params.headers };
  let lastOutboundBody: string | undefined = outboundBodySummary;
  let hops = 0;

  while (true) {
    lastOutboundMethod = currentMethod;
    lastOutboundUrl = currentUrl;
    lastOutboundHeaders = { ...currentHeaders };
    lastOutboundBody =
      typeof currentBody === 'string' ? currentBody : currentBody ? outboundBodySummary : undefined;
    const res = await safeTransport(currentUrl, {
      method: currentMethod,
      headers: currentHeaders,
      body: currentBody,
      redirect: 'manual',
      signal: deadlineSignal,
    });
    if (useCookieJar) {
      const hopSetCookies = extractRawSetCookies(res);
      if (hopSetCookies.length > 0) {
        const parsedHopCookies = parseSetCookiesForUrl(hopSetCookies, currentUrl);
        if (parsedHopCookies.length > 0) {
          workingJar = applySetCookiesToJar(workingJar, parsedHopCookies);
        }
      }
    }
    const meta: RedirectLoopMeta = {
      lastOutboundMethod,
      lastOutboundUrl,
      lastOutboundHeaders,
      lastOutboundBody,
      workingJar,
    };
    if (!followRedirects || !REDIRECT_STATUSES.has(res.status)) {
      return { blocked: false, res, meta };
    }
    const location = res.headers.get('location');
    if (!location) {
      return { blocked: false, res, meta };
    }
    await res.body?.cancel().catch(() => undefined);
    hops += 1;
    if (hops > maxRedirects) {
      throw new Error(`Too many redirects (exceeded ${maxRedirects} hops).`);
    }
    const nextUrlObj = new URL(location, currentUrl);
    if (nextUrlObj.protocol !== 'http:' && nextUrlObj.protocol !== 'https:') {
      return {
        blocked: true,
        reason: `Blocked unsupported redirect protocol "${nextUrlObj.protocol}".`,
        url: nextUrlObj.toString(),
        meta,
      };
    }
    if (blockCloudMetadata) {
      const hopCheck = validateRequestUrlSafety(nextUrlObj.toString(), {
        blockCloudMetadata: true,
      });
      if (!hopCheck.allowed || !hopCheck.parsed) {
        return {
          blocked: true,
          reason: hopCheck.reason || `Blocked SSRF redirect target "${nextUrlObj.hostname}".`,
          url: nextUrlObj.toString(),
          meta,
        };
      }
    }
    const isSameOrigin = nextUrlObj.origin === currentOrigin;
    if (!isSameOrigin) {
      isInitialOrigin = false;
      currentHeaders = stripSensitiveHeadersForCrossOrigin(currentHeaders, authApiKeyHeaderLower);
      currentOrigin = nextUrlObj.origin;
    }
    if (useCookieJar) {
      const nextJarMatches = matchCookiesForUrl(workingJar, nextUrlObj.toString());
      const ckKey = getManualCookieHeaderKey(currentHeaders);
      if (ckKey) delete currentHeaders[ckKey];
      const nextMerged = buildMergedCookieHeader(
        isInitialOrigin
          ? {
              jarCookies: nextJarMatches,
              endpointCookies: endpoint.cookies,
              manualCookieHeader,
              resolveValue: resolveStr,
            }
          : { jarCookies: nextJarMatches },
      );
      for (const sv of nextMerged.cookieSecretValues) {
        if (sv && !secretValues.includes(sv)) secretValues.push(sv);
      }
      if (nextMerged.cookieHeader) {
        currentHeaders = { ...currentHeaders, Cookie: nextMerged.cookieHeader };
      }
    }
    if (
      res.status === 303 ||
      ((res.status === 301 || res.status === 302) && currentMethod === 'POST')
    ) {
      currentMethod = 'GET';
      currentBody = undefined;
      const cleanedHeaders: Record<string, string> = {};
      for (const [k, v] of Object.entries(currentHeaders)) {
        const lower = k.toLowerCase();
        if (lower === 'content-type' || lower === 'content-length') continue;
        cleanedHeaders[k] = v;
      }
      currentHeaders = cleanedHeaders;
    }
    currentUrl = nextUrlObj.toString();
  }
}
