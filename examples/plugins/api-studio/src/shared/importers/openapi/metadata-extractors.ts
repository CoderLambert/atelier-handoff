/**
 * @file 提供 OpenAPI 3.0 / Swagger 2.0 的 Servers、响应元数据与安全方案提取器。
 * @implementation 支持 servers 变量默认替换、Swagger 2.0 host/basePath 转换、状态码排序及 securitySchemes 推断默认 AuthConfig。
 * @updated 2026-12-27T05:25:00-06:00
 */
import { resolveSchemaRef } from '../../schema-engine.js';
import type {
  ApiServerSpec,
  AuthConfig,
  EndpointResponseDoc,
  EndpointSecurityDoc,
} from '../../types.js';
import { dereferenceSchema, extractMediaExample } from './schema-deref.js';

function substituteServerVariables(rawUrl: string, rawVars: unknown): string {
  if (!rawVars || typeof rawVars !== 'object' || Array.isArray(rawVars)) return rawUrl;
  let resolved = rawUrl;
  for (const [varName, rawDef] of Object.entries(rawVars as Record<string, unknown>)) {
    if (!rawDef || typeof rawDef !== 'object' || Array.isArray(rawDef)) continue;
    const defVal = (rawDef as Record<string, unknown>).default;
    if (defVal !== undefined && defVal !== null) {
      resolved = resolved.split(`{${varName}}`).join(String(defVal));
    }
  }
  return resolved;
}

export function extractOpenApiServers(doc: Record<string, unknown>): ApiServerSpec[] {
  const seen = new Set<string>();
  const servers: ApiServerSpec[] = [];
  const pushServer = (rawUrl: string, desc?: string) => {
    const trimmed = rawUrl.trim();
    if (!trimmed) return;
    const normalized = trimmed === '/' ? '/' : trimmed.replace(/\/+$/u, '');
    if (!normalized || seen.has(normalized)) return;
    seen.add(normalized);
    servers.push({
      url: normalized,
      ...(desc && desc.trim() ? { description: desc.trim() } : {}),
    });
  };

  // OpenAPI 3.x servers
  if (Array.isArray(doc.servers) && doc.servers.length > 0) {
    for (const rawItem of doc.servers) {
      if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) continue;
      const item = rawItem as Record<string, unknown>;
      if (typeof item.url !== 'string') continue;
      const resolvedUrl = substituteServerVariables(item.url, item.variables);
      const desc = typeof item.description === 'string' ? item.description : undefined;
      pushServer(resolvedUrl, desc);
    }
    if (servers.length > 0) return servers;
  }

  // Swagger 2.0 host + basePath
  if (typeof doc.host === 'string' && doc.host.trim()) {
    const rawSchemes = Array.isArray(doc.schemes)
      ? doc.schemes.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
      : [];
    const schemes = rawSchemes.length > 0 ? rawSchemes : ['https'];
    const rawBasePath = typeof doc.basePath === 'string' ? doc.basePath.trim() : '';
    const basePath = rawBasePath && !rawBasePath.startsWith('/') ? `/${rawBasePath}` : rawBasePath;
    for (const scheme of schemes) {
      pushServer(`${scheme.trim()}://${doc.host.trim()}${basePath}`);
    }
  }

  return servers;
}

export function extractOpenApiBaseUrl(doc: Record<string, unknown>): string {
  const servers = extractOpenApiServers(doc);
  const firstUsable = servers.find((s) => s.url !== '/');
  return firstUsable ? firstUsable.url : '{{baseUrl}}';
}

function sortStatusCodes(codes: string[]): string[] {
  const rank = (code: string): number => {
    if (code === '200') return 0;
    if (code === '201') return 1;
    if (/^2\d\d$/u.test(code)) return 10 + Number(code);
    if (/^3\d\d$/u.test(code)) return 1000 + Number(code);
    if (/^4\d\d$/u.test(code)) return 2000 + Number(code);
    if (/^5\d\d$/u.test(code)) return 3000 + Number(code);
    if (code === 'default') return 9000;
    return 9500;
  };
  return [...codes].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}

export function extractResponsesMeta(
  operation: Record<string, unknown>,
  doc: Record<string, unknown>,
  knownSchemaNames?: ReadonlySet<string>,
): { responses: EndpointResponseDoc[]; primarySchema?: Record<string, unknown> } {
  const responsesRaw = operation.responses;
  if (!responsesRaw || typeof responsesRaw !== 'object') {
    return { responses: [] };
  }
  const respMap = responsesRaw as Record<string, unknown>;
  const sortedKeys = sortStatusCodes(Object.keys(respMap));
  const responses: EndpointResponseDoc[] = [];

  for (const statusCode of sortedKeys) {
    const rawResp =
      resolveSchemaRef(respMap[statusCode], doc) ??
      (respMap[statusCode] as Record<string, unknown>);
    if (!rawResp || typeof rawResp !== 'object') continue;

    const description =
      typeof rawResp.description === 'string' && rawResp.description.trim()
        ? rawResp.description.trim()
        : undefined;

    let contentType: string | undefined;
    let schema: Record<string, unknown> | undefined;
    let example: unknown;

    // OpenAPI 3.x: responses[code].content[mediaType].schema
    const content = rawResp.content;
    if (content && typeof content === 'object' && !Array.isArray(content)) {
      const contentMap = content as Record<string, unknown>;
      const entries = Object.entries(contentMap);
      const picked =
        entries.find(([k]) => k.toLowerCase() === 'application/json') ??
        entries.find(([k]) => k.toLowerCase().includes('json')) ??
        entries[0];
      if (picked && picked[1] && typeof picked[1] === 'object') {
        contentType = picked[0];
        const media = picked[1] as Record<string, unknown>;
        schema = dereferenceSchema(media.schema, doc, new Set(), 0, knownSchemaNames);
        example = extractMediaExample(media);
      }
    } else if (rawResp.schema) {
      // Swagger 2.0: responses[code].schema
      const produces = Array.isArray(operation.produces)
        ? operation.produces
        : Array.isArray(doc.produces)
          ? doc.produces
          : [];
      contentType =
        (produces.find((p): p is string => typeof p === 'string' && p.includes('json')) ??
          (typeof produces[0] === 'string' ? produces[0] : undefined)) ||
        'application/json';
      schema = dereferenceSchema(rawResp.schema, doc, new Set(), 0, knownSchemaNames);
      if (rawResp.examples && typeof rawResp.examples === 'object') {
        const exMap = rawResp.examples as Record<string, unknown>;
        example = exMap[contentType] ?? Object.values(exMap)[0];
      }
    }

    responses.push({
      statusCode,
      ...(description ? { description } : {}),
      ...(contentType ? { contentType } : {}),
      ...(schema ? { schema } : {}),
      ...(example !== undefined ? { example } : {}),
    });
  }

  const primary =
    responses.find((r) => r.statusCode === '200' && r.schema) ??
    responses.find((r) => r.statusCode === '201' && r.schema) ??
    responses.find((r) => /^2\d\d$/u.test(r.statusCode) && r.schema) ??
    responses.find((r) => r.statusCode === 'default' && r.schema);

  return { responses, primarySchema: primary?.schema };
}

export function extractSecurityDocs(
  operation: Record<string, unknown>,
  doc: Record<string, unknown>,
): { securityDocs: EndpointSecurityDoc[]; inferredAuth: AuthConfig } {
  const rawSecurity = Array.isArray(operation.security)
    ? operation.security
    : Array.isArray(doc.security)
      ? doc.security
      : [];
  if (rawSecurity.length === 0) {
    return { securityDocs: [], inferredAuth: { type: 'none' } };
  }

  const components =
    doc.components && typeof doc.components === 'object'
      ? (doc.components as Record<string, unknown>)
      : undefined;
  const schemesMap = (
    components?.securitySchemes && typeof components.securitySchemes === 'object'
      ? components.securitySchemes
      : doc.securityDefinitions && typeof doc.securityDefinitions === 'object'
        ? doc.securityDefinitions
        : {}
  ) as Record<string, unknown>;

  const seenNames = new Set<string>();
  const securityDocs: EndpointSecurityDoc[] = [];
  let inferredAuth: AuthConfig = { type: 'none' };

  for (const reqItem of rawSecurity) {
    if (!reqItem || typeof reqItem !== 'object' || Array.isArray(reqItem)) continue;
    for (const [schemeName, rawScopes] of Object.entries(reqItem as Record<string, unknown>)) {
      if (seenNames.has(schemeName)) continue;
      seenNames.add(schemeName);

      const rawScheme =
        resolveSchemaRef(schemesMap[schemeName], doc) ??
        (schemesMap[schemeName] as Record<string, unknown> | undefined);
      const scopes = Array.isArray(rawScopes)
        ? rawScopes.filter((s): s is string => typeof s === 'string' && s.length > 0)
        : undefined;

      if (!rawScheme || typeof rawScheme !== 'object') {
        securityDocs.push({
          name: schemeName,
          type: 'other',
          ...(scopes && scopes.length > 0 ? { scopes } : {}),
        });
        continue;
      }

      const rawType = String(rawScheme.type ?? '').trim();
      const desc =
        typeof rawScheme.description === 'string' && rawScheme.description.trim()
          ? rawScheme.description.trim()
          : undefined;

      if (rawType === 'http') {
        const scheme =
          typeof rawScheme.scheme === 'string' ? rawScheme.scheme.toLowerCase() : 'bearer';
        const bearerFormat =
          typeof rawScheme.bearerFormat === 'string' ? rawScheme.bearerFormat : undefined;
        securityDocs.push({
          name: schemeName,
          type: 'http',
          scheme,
          ...(bearerFormat ? { bearerFormat } : {}),
          in: 'header',
          paramName: 'Authorization',
          ...(desc ? { description: desc } : {}),
        });
        if (inferredAuth.type === 'none') {
          if (scheme === 'bearer') inferredAuth = { type: 'bearer', token: '' };
          else if (scheme === 'basic') inferredAuth = { type: 'basic', username: '', password: '' };
        }
      } else if (rawType === 'basic') {
        // Swagger 2.0 basic auth
        securityDocs.push({
          name: schemeName,
          type: 'http',
          scheme: 'basic',
          in: 'header',
          paramName: 'Authorization',
          ...(desc ? { description: desc } : {}),
        });
        if (inferredAuth.type === 'none') {
          inferredAuth = { type: 'basic', username: '', password: '' };
        }
      } else if (rawType === 'apiKey') {
        const whereRaw = String(rawScheme.in ?? 'header').toLowerCase();
        const where: 'header' | 'query' | 'cookie' =
          whereRaw === 'query' || whereRaw === 'cookie' ? whereRaw : 'header';
        const paramName =
          typeof rawScheme.name === 'string' && rawScheme.name.trim()
            ? rawScheme.name.trim()
            : 'X-API-Key';
        securityDocs.push({
          name: schemeName,
          type: 'apiKey',
          in: where,
          paramName,
          ...(desc ? { description: desc } : {}),
        });
        if (inferredAuth.type === 'none' && (where === 'header' || where === 'query')) {
          inferredAuth = { type: 'apikey', key: paramName, value: '', in: where };
        }
      } else if (rawType === 'oauth2' || rawType === 'openIdConnect') {
        securityDocs.push({
          name: schemeName,
          type: rawType,
          scheme: 'bearer',
          in: 'header',
          paramName: 'Authorization',
          ...(desc ? { description: desc } : {}),
          ...(scopes && scopes.length > 0 ? { scopes } : {}),
        });
        if (inferredAuth.type === 'none') {
          inferredAuth = { type: 'bearer', token: '' };
        }
      } else {
        securityDocs.push({
          name: schemeName,
          type: 'other',
          ...(desc ? { description: desc } : {}),
          ...(scopes && scopes.length > 0 ? { scopes } : {}),
        });
      }
    }
  }

  return { securityDocs, inferredAuth };
}
