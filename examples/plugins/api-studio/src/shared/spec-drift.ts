/**
 * @file 提供接口规范漂移检测（Spec Drift Highlighting）及一键复原 / 同步到文档纯函数。
 * @implementation 对比接口当前调试态的 Query / Header / Cookie 参数与 docMeta.parameters 文档契约，识别新增或缺失字段，支持一键复原为文档定义或同步回写至 docMeta。
 * @updated 2026-12-20T00:00:00-08:00
 */
import { isSensitiveHeaderName, isSensitiveQueryKey } from './redaction.js';
import type {
  ApiEndpoint,
  EndpointDocMeta,
  EndpointParameterDoc,
  EndpointParameterLocation,
  KeyValueRow,
} from './types.js';

export interface SpecDriftItem {
  location: EndpointParameterLocation;
  name: string;
  kind: 'added_in_debug' | 'missing_from_debug';
}

export interface EndpointSpecDrift {
  hasDrift: boolean;
  items: SpecDriftItem[];
}

function normParamKey(loc: EndpointParameterLocation, name: string): string {
  return loc === 'header' ? name.trim().toLowerCase() : name.trim();
}

/**
 * Detects structural drift between live debug params/headers/cookies and `endpoint.docMeta.parameters`.
 * Only triggers when `docMeta.parameters` already exists so newly created scratch endpoints stay quiet.
 */
export function detectEndpointSpecDrift(
  endpoint: Pick<ApiEndpoint, 'params' | 'headers' | 'cookies' | 'docMeta'>,
): EndpointSpecDrift {
  const docParams = endpoint.docMeta?.parameters;
  if (!docParams || docParams.length === 0) {
    return { hasDrift: false, items: [] };
  }

  const items: SpecDriftItem[] = [];
  const locations: Array<{
    loc: EndpointParameterLocation;
    rows: readonly KeyValueRow[];
  }> = [
    { loc: 'query', rows: endpoint.params ?? [] },
    { loc: 'header', rows: endpoint.headers ?? [] },
    { loc: 'cookie', rows: endpoint.cookies ?? [] },
  ];

  for (const { loc, rows } of locations) {
    const specForLoc = docParams.filter((p) => p.in === loc && p.name.trim());
    const specMap = new Map<string, EndpointParameterDoc>();
    for (const sp of specForLoc) {
      specMap.set(normParamKey(loc, sp.name), sp);
    }

    const liveKeys = new Set<string>();
    for (const r of rows) {
      if (!r.enabled || !r.key.trim()) continue;
      const nk = normParamKey(loc, r.key);
      liveKeys.add(nk);
      if (!specMap.has(nk)) {
        items.push({ location: loc, name: r.key.trim(), kind: 'added_in_debug' });
      }
    }

    for (const [nk, sp] of specMap.entries()) {
      if (sp.required && !liveKeys.has(nk)) {
        items.push({ location: loc, name: sp.name.trim(), kind: 'missing_from_debug' });
      }
    }
  }

  return {
    hasDrift: items.length > 0,
    items,
  };
}

/**
 * Reverts debug query/header/cookie parameter rows to match `endpoint.docMeta.parameters`,
 * preserving existing values for parameters that are still present in the spec.
 */
export function revertEndpointToSpec(endpoint: ApiEndpoint): ApiEndpoint {
  const docParams = endpoint.docMeta?.parameters;
  if (!docParams || docParams.length === 0) return endpoint;

  const rebuildRows = (
    loc: EndpointParameterLocation,
    currentRows: readonly KeyValueRow[],
  ): KeyValueRow[] => {
    const existingByKey = new Map<string, KeyValueRow>();
    for (const r of currentRows) {
      if (r.key.trim()) existingByKey.set(normParamKey(loc, r.key), r);
    }
    const specForLoc = docParams.filter((p) => p.in === loc && p.name.trim());
    return specForLoc.map((sp, idx) => {
      const prev = existingByKey.get(normParamKey(loc, sp.name));
      return {
        id: prev?.id ?? `spec-${loc}-${idx}-${sp.name}`,
        key: sp.name.trim(),
        value: prev?.value ?? sp.example ?? sp.defaultValue ?? '',
        enabled: true,
        required: sp.required,
        description: sp.description,
      };
    });
  };

  return {
    ...endpoint,
    params: rebuildRows('query', endpoint.params ?? []),
    headers: rebuildRows('header', endpoint.headers ?? []),
    cookies: rebuildRows('cookie', endpoint.cookies ?? []),
  };
}

/**
 * Syncs live enabled debug query/header/cookie parameters back into `endpoint.docMeta.parameters`.
 */
export function syncEndpointToSpec(endpoint: ApiEndpoint): ApiEndpoint {
  const prevDocMeta: EndpointDocMeta = endpoint.docMeta ?? {};
  const prevParams = prevDocMeta.parameters ?? [];
  const pathParams = prevParams.filter((p) => p.in === 'path');

  const buildLocDocs = (
    loc: EndpointParameterLocation,
    rows: readonly KeyValueRow[],
  ): EndpointParameterDoc[] => {
    const prevByKey = new Map<string, EndpointParameterDoc>();
    for (const p of prevParams) {
      if (p.in === loc && p.name.trim()) {
        prevByKey.set(normParamKey(loc, p.name), p);
      }
    }
    const seen = new Set<string>();
    const out: EndpointParameterDoc[] = [];
    for (const r of rows) {
      if (!r.enabled || !r.key.trim()) continue;
      const nk = normParamKey(loc, r.key);
      if (seen.has(nk)) continue;
      seen.add(nk);
      const existing = prevByKey.get(nk);
      out.push({
        name: r.key.trim(),
        in: loc,
        required: existing?.required ?? Boolean(r.required),
        type: existing?.type ?? (r.type || 'string'),
        ...(existing?.format ? { format: existing.format } : {}),
        ...(r.description || existing?.description
          ? { description: r.description || existing?.description }
          : {}),
        ...(() => {
          const sensitive =
            loc === 'header'
              ? isSensitiveHeaderName(r.key)
              : isSensitiveQueryKey(r.key) || isSensitiveHeaderName(r.key);
          const isTpl = /^\s*\{\{[^{}]+\}\}\s*$/u.test(r.value);
          if (existing?.example) return { example: existing.example };
          if (r.value && (!sensitive || isTpl)) return { example: r.value };
          return {};
        })(),
      });
    }
    return out;
  };

  const nextParameters: EndpointParameterDoc[] = [
    ...pathParams,
    ...buildLocDocs('query', endpoint.params ?? []),
    ...buildLocDocs('header', endpoint.headers ?? []),
    ...buildLocDocs('cookie', endpoint.cookies ?? []),
  ];

  return {
    ...endpoint,
    docMeta: {
      ...prevDocMeta,
      parameters: nextParameters,
    },
  };
}
