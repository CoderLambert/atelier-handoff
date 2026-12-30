/**
 * @file 提供集合级 OpenAPI 3.0 / Postman v2.1 导出与环境变量 .env / Postman Environment 导出纯函数。
 * @implementation 自动脱敏集合内所有端点凭据与环境敏感变量，生成安全可分享规范文件。
 * @updated 2026-12-26T19:35:00-08:00
 */
import {
  isSensitiveEnvKey,
  isSensitiveHeaderName,
  isSensitiveQueryKey,
  redactSecretsInString,
  redactUrl,
} from '../redaction.js';
import { buildRedactedGraphqlPayload, redactGraphqlBodyConfig } from '../graphql.js';
import {
  REDACTED_VALUE,
  type ApiCollection,
  type ApiEndpoint,
  type ApiEnvironment,
  type ApiServerSpec,
} from '../types.js';
import {
  collectEndpointSecrets,
  getEffectiveParams,
  getEffectiveResponses,
  getEffectiveSecurity,
  isTemplatePlaceholder,
  redactBodyContent,
  redactEndpointBodyConfig,
  redactEndpointUrl,
  safeJsonStringify,
  slugifyDownloadName,
} from './redaction.js';

function stripBaseUrlToOpenApiPath(ep: ApiEndpoint, baseServerUrl?: string): string {
  const cleanUrl = redactEndpointUrl(ep);
  const withoutFrag = cleanUrl.split('#')[0] ?? cleanUrl;
  const withoutQuery = withoutFrag.split('?')[0] ?? withoutFrag;

  if (baseServerUrl && baseServerUrl !== '/') {
    const normalizedBase = baseServerUrl.replace(/\/+$/u, '');
    if (withoutQuery.startsWith(normalizedBase)) {
      const rest = withoutQuery.slice(normalizedBase.length);
      return (rest.startsWith('/') ? rest : `/${rest}`)
        .replace(/%7B/giu, '{')
        .replace(/%7D/giu, '}');
    }
  }

  try {
    const parsed = new URL(withoutQuery);
    return (parsed.pathname || '/').replace(/%7B/giu, '{').replace(/%7D/giu, '}');
  } catch {
    const tplMatch = withoutQuery.match(/^\{\{[^}]+\}\}(\/.*)$/u);
    if (tplMatch && tplMatch[1]) {
      return tplMatch[1];
    }
    return withoutQuery.startsWith('/') ? withoutQuery : `/${withoutQuery}`;
  }
}

export function exportCollectionAsOpenApiJson(collection: ApiCollection): string {
  const folderNameMap = new Map<string, string>();
  for (const folder of collection.folders) {
    folderNameMap.set(folder.id, folder.name);
  }

  const servers: ApiServerSpec[] =
    collection.servers && collection.servers.length > 0
      ? collection.servers.map((s) => ({
          url: redactUrl(s.url),
          ...(s.description ? { description: s.description } : {}),
        }))
      : [];

  if (servers.length === 0) {
    for (const ep of collection.endpoints) {
      try {
        const parsed = new URL(redactEndpointUrl(ep));
        servers.push({ url: parsed.origin });
        break;
      } catch {
        /* ignore template-only URLs */
      }
    }
  }

  const primaryServerUrl = servers[0]?.url;
  const securitySchemes: Record<string, unknown> = {};
  const paths: Record<string, Record<string, unknown>> = {};

  for (const ep of collection.endpoints) {
    const pathStr = stripBaseUrlToOpenApiPath(ep, primaryServerUrl);
    const methodKey = ep.method.toLowerCase();
    const secrets = collectEndpointSecrets(ep);

    const params = getEffectiveParams(ep).map((p) => {
      const isSecret =
        (p.in === 'header' && isSensitiveHeaderName(p.name)) ||
        (p.in === 'query' && isSensitiveQueryKey(p.name)) ||
        p.in === 'cookie';
      const safeDefault =
        p.defaultValue !== undefined
          ? isSecret
            ? isTemplatePlaceholder(String(p.defaultValue))
              ? String(p.defaultValue)
              : REDACTED_VALUE
            : redactSecretsInString(String(p.defaultValue), secrets)
          : undefined;
      const safeExample =
        p.example !== undefined
          ? isSecret
            ? isTemplatePlaceholder(String(p.example))
              ? String(p.example)
              : REDACTED_VALUE
            : redactSecretsInString(String(p.example), secrets)
          : undefined;
      return {
        name: p.name,
        in: p.in,
        required: p.required,
        ...(p.description ? { description: redactSecretsInString(p.description, secrets) } : {}),
        ...(safeExample !== undefined ? { example: safeExample } : {}),
        schema: {
          type: p.type.startsWith('array<') ? 'array' : p.type,
          ...(p.format ? { format: p.format } : {}),
          ...(p.enum ? { enum: p.enum } : {}),
          ...(safeDefault !== undefined ? { default: safeDefault } : {}),
        },
      };
    });

    const responsesObj: Record<string, unknown> = {};
    const responses = getEffectiveResponses(ep);
    if (responses.length > 0) {
      for (const r of responses) {
        responsesObj[r.statusCode] = {
          description: r.description || 'Response',
          ...(r.schema
            ? {
                content: {
                  [r.contentType || 'application/json']: {
                    schema: r.schema,
                  },
                },
              }
            : {}),
        };
      }
    } else {
      responsesObj['200'] = { description: 'OK' };
    }

    const opSecurity: Array<Record<string, string[]>> = [];
    for (const sec of getEffectiveSecurity(ep)) {
      const schemeKey = sec.name || `${sec.type}Auth`;
      if (!securitySchemes[schemeKey]) {
        if (sec.type === 'http') {
          securitySchemes[schemeKey] = {
            type: 'http',
            scheme: sec.scheme ?? 'bearer',
            ...(sec.bearerFormat ? { bearerFormat: sec.bearerFormat } : {}),
          };
        } else if (sec.type === 'apiKey') {
          securitySchemes[schemeKey] = {
            type: 'apiKey',
            in: sec.in ?? 'header',
            name: sec.paramName ?? 'X-API-Key',
          };
        } else if (sec.type === 'oauth2') {
          securitySchemes[schemeKey] = {
            type: 'oauth2',
            flows: {
              clientCredentials: {
                tokenUrl: 'https://example.com/oauth/token',
                scopes: Object.fromEntries((sec.scopes ?? []).map((sc) => [sc, sc])),
              },
            },
          };
        }
      }
      if (securitySchemes[schemeKey]) {
        opSecurity.push({ [schemeKey]: sec.scopes ?? [] });
      }
    }

    const folderTag = ep.folderId ? folderNameMap.get(ep.folderId) : undefined;
    const tags =
      ep.docMeta?.tags && ep.docMeta.tags.length > 0
        ? ep.docMeta.tags
        : folderTag
          ? [folderTag]
          : undefined;

    let requestBody: Record<string, unknown> | undefined;
    if (ep.requestSchema) {
      requestBody = {
        ...(ep.docMeta?.requestBodyRequired ? { required: true } : {}),
        ...(ep.docMeta?.requestBodyDescription
          ? { description: redactSecretsInString(ep.docMeta.requestBodyDescription, secrets) }
          : {}),
        content: {
          [ep.docMeta?.requestBodyContentType || 'application/json']: {
            schema: ep.requestSchema,
          },
        },
      };
    } else if (ep.body.mode === 'graphql') {
      const safeGql = buildRedactedGraphqlPayload(ep.body.graphql, ep.body.content, secrets);
      let exampleVal: unknown = safeGql;
      try {
        exampleVal = JSON.parse(safeGql);
      } catch {
        /* keep string */
      }
      requestBody = {
        content: {
          'application/json': {
            example: exampleVal,
          },
        },
      };
    } else if (ep.body.mode === 'json' && ep.body.content.trim()) {
      const safeBody = redactBodyContent(ep.body.content, ep);
      let exampleVal: unknown = safeBody;
      try {
        exampleVal = JSON.parse(safeBody);
      } catch {
        /* keep redacted string */
      }
      requestBody = {
        content: {
          'application/json': {
            example: exampleVal,
          },
        },
      };
    } else if (ep.body.mode === 'form-urlencoded' && (ep.body.formRows?.length ?? 0) > 0) {
      const safeBodyCfg = redactEndpointBodyConfig(ep);
      const props: Record<string, unknown> = {};
      for (const row of safeBodyCfg.formRows ?? []) {
        if (!row.enabled || !row.key.trim()) continue;
        props[row.key.trim()] = {
          type: 'string',
          ...(row.value ? { example: row.value } : {}),
        };
      }
      if (Object.keys(props).length > 0) {
        requestBody = {
          content: {
            'application/x-www-form-urlencoded': {
              schema: {
                type: 'object',
                properties: props,
              },
            },
          },
        };
      }
    }

    const operation: Record<string, unknown> = {
      summary: ep.name,
      ...(ep.description ? { description: redactSecretsInString(ep.description, secrets) } : {}),
      ...(ep.source?.operationId ? { operationId: ep.source.operationId } : {}),
      ...(tags && tags.length > 0 ? { tags } : {}),
      ...(ep.docMeta?.deprecated ? { deprecated: true } : {}),
      ...(opSecurity.length > 0 ? { security: opSecurity } : {}),
      ...(params.length > 0 ? { parameters: params } : {}),
      ...(requestBody ? { requestBody } : {}),
      responses: responsesObj,
    };

    let pathEntry = paths[pathStr];
    if (!pathEntry) {
      pathEntry = {};
      paths[pathStr] = pathEntry;
    }
    pathEntry[methodKey] = operation;
  }

  const allCollectionSecrets = collection.endpoints.flatMap(collectEndpointSecrets);
  const safeColDesc = collection.description
    ? redactSecretsInString(collection.description, allCollectionSecrets)
    : undefined;
  const doc: Record<string, unknown> = {
    openapi: '3.0.3',
    info: {
      title: collection.name || 'API Collection',
      version: collection.version || '1.0.0',
      ...(safeColDesc ? { description: safeColDesc } : {}),
    },
    ...(servers.length > 0 ? { servers } : {}),
    ...(() => {
      const componentsObj: Record<string, unknown> = {};
      if (collection.schemas && collection.schemas.length > 0) {
        const schemasMap: Record<string, unknown> = {};
        for (const model of collection.schemas) {
          if (!model.name.trim()) continue;
          const schemaCopy = structuredClone(model.schema);
          if (model.description && typeof schemaCopy.description !== 'string') {
            schemaCopy.description = redactSecretsInString(model.description, allCollectionSecrets);
          }
          if (model.folderPath) {
            schemaCopy['x-apifox-folder'] = model.folderPath;
          }
          Object.defineProperty(schemasMap, model.name, {
            value: schemaCopy,
            enumerable: true,
            writable: true,
            configurable: true,
          });
        }
        if (Object.keys(schemasMap).length > 0) {
          componentsObj.schemas = schemasMap;
        }
      }
      if (Object.keys(securitySchemes).length > 0) {
        componentsObj.securitySchemes = securitySchemes;
      }
      return Object.keys(componentsObj).length > 0 ? { components: componentsObj } : {};
    })(),
    paths,
  };

  return `${safeJsonStringify(doc)}
`;
}

function buildRedactedPostmanItem(ep: ApiEndpoint): Record<string, unknown> {
  const secrets = collectEndpointSecrets(ep);
  const safeUrl = redactEndpointUrl(ep);
  const safeBodyCfg = redactEndpointBodyConfig(ep);

  const headers = ep.headers
    .filter((h) => h.key.trim())
    .map((h) => ({
      key: h.key,
      value: isSensitiveHeaderName(h.key)
        ? isTemplatePlaceholder(h.value)
          ? h.value
          : REDACTED_VALUE
        : redactSecretsInString(h.value, secrets),
      disabled: !h.enabled,
    }));

  const query = ep.params
    .filter((p) => p.key.trim())
    .map((p) => ({
      key: p.key,
      value: isSensitiveQueryKey(p.key)
        ? isTemplatePlaceholder(p.value)
          ? p.value
          : REDACTED_VALUE
        : redactSecretsInString(p.value, secrets),
      disabled: !p.enabled,
    }));

  let auth: Record<string, unknown> | undefined;
  if (ep.auth.type === 'bearer') {
    const val =
      ep.auth.token && isTemplatePlaceholder(ep.auth.token) ? ep.auth.token : REDACTED_VALUE;
    auth = { type: 'bearer', bearer: [{ key: 'token', value: val, type: 'string' }] };
  } else if (ep.auth.type === 'basic') {
    const passVal =
      ep.auth.password && isTemplatePlaceholder(ep.auth.password)
        ? ep.auth.password
        : REDACTED_VALUE;
    auth = {
      type: 'basic',
      basic: [
        { key: 'username', value: ep.auth.username || '', type: 'string' },
        { key: 'password', value: passVal, type: 'string' },
      ],
    };
  } else if (ep.auth.type === 'apikey') {
    const keyVal =
      ep.auth.value && isTemplatePlaceholder(ep.auth.value) ? ep.auth.value : REDACTED_VALUE;
    auth = {
      type: 'apikey',
      apikey: [
        { key: 'key', value: ep.auth.key || 'X-API-Key', type: 'string' },
        { key: 'value', value: keyVal, type: 'string' },
        { key: 'in', value: ep.auth.in || 'header', type: 'string' },
      ],
    };
  }

  let body: Record<string, unknown> | undefined;
  if (safeBodyCfg.mode === 'graphql') {
    const gql = redactGraphqlBodyConfig(safeBodyCfg.graphql, secrets);
    body = {
      mode: 'graphql',
      graphql: {
        query: gql.query || safeBodyCfg.content || '',
        variables: gql.variables ?? '',
      },
    };
  } else if (safeBodyCfg.mode === 'json' && safeBodyCfg.content.trim()) {
    body = {
      mode: 'raw',
      raw: safeBodyCfg.content,
      options: { raw: { language: 'json' } },
    };
  } else if (
    (safeBodyCfg.mode === 'text' || safeBodyCfg.mode === 'raw') &&
    safeBodyCfg.content.trim()
  ) {
    body = { mode: 'raw', raw: safeBodyCfg.content };
  } else if (safeBodyCfg.mode === 'form-urlencoded' && (safeBodyCfg.formRows?.length ?? 0) > 0) {
    body = {
      mode: 'urlencoded',
      urlencoded: (safeBodyCfg.formRows ?? []).map((row) => ({
        key: row.key,
        value: row.value,
        disabled: !row.enabled,
      })),
    };
  }

  return {
    name: ep.name || `${ep.method} ${safeUrl}`,
    request: {
      method: ep.method,
      header: headers,
      ...(auth ? { auth } : {}),
      ...(body ? { body } : {}),
      url: {
        raw: safeUrl,
        ...(query.length > 0 ? { query } : {}),
      },
      ...(ep.description ? { description: redactSecretsInString(ep.description, secrets) } : {}),
    },
  };
}

export function exportCollectionAsPostmanJson(collection: ApiCollection): string {
  const folderItems: Array<Record<string, unknown>> = [];
  const usedEndpointIds = new Set<string>();

  for (const folder of collection.folders) {
    const eps = collection.endpoints.filter((ep) => ep.folderId === folder.id);
    if (eps.length === 0) continue;
    for (const ep of eps) usedEndpointIds.add(ep.id);
    folderItems.push({
      name: folder.name,
      item: eps.map((ep) => buildRedactedPostmanItem(ep)),
    });
  }

  const rootItems = collection.endpoints
    .filter((ep) => !usedEndpointIds.has(ep.id))
    .map((ep) => buildRedactedPostmanItem(ep));

  const allCollectionSecrets = collection.endpoints.flatMap(collectEndpointSecrets);
  const safeColDesc = collection.description
    ? redactSecretsInString(collection.description, allCollectionSecrets)
    : undefined;
  const doc = {
    info: {
      name: collection.name || 'API Collection',
      ...(safeColDesc ? { description: safeColDesc } : {}),
      schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
    },
    item: [...folderItems, ...rootItems],
  };

  return `${safeJsonStringify(doc)}
`;
}

export function buildCollectionDownloadFilename(
  collectionName: string,
  format: 'openapi' | 'postman' | 'html' | 'ts-sdk',
): string {
  const slug =
    collectionName
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9\u4e00-\u9fa5_-]+/gu, '-')
      .replace(/^-+|-+$/gu, '')
      .slice(0, 60) || 'api-collection';
  if (format === 'html') return `${slug}-api-docs.html`;
  if (format === 'ts-sdk') return `${slug}-sdk.ts`;
  return format === 'openapi' ? `${slug}.openapi.json` : `${slug}.postman_collection.json`;
}

/* ── Environment Export (.env & Postman Environment JSON, Secret-Redacted) ── */

function formatDotEnvValue(value: string): string {
  if (value === '') return '';
  if (/[\s#"'\\\r\n]/u.test(value)) {
    const escaped = value
      .replace(/\\/g, '\\\\')
      .replace(/"/g, '\\"')
      .replace(/\r/g, '\\r')
      .replace(/\n/g, '\\n');
    return `"${escaped}"`;
  }
  return value;
}

export function exportEnvironmentAsDotEnv(env: ApiEnvironment): string {
  const lines: string[] = [
    `# Environment: ${env.name || 'Unnamed Environment'}`,
    '# Secret variables are redacted and excluded from plaintext export.',
  ];
  for (const v of env.variables) {
    const key = v.key.trim();
    if (!key) continue;
    const isSensitive =
      v.secret ||
      (isSensitiveEnvKey(key) && v.value.trim() !== '' && !isTemplatePlaceholder(v.value));
    if (isSensitive) {
      lines.push(`# ${key}=${REDACTED_VALUE} (secret)`);
      continue;
    }
    const formatted = formatDotEnvValue(v.value);
    lines.push(v.enabled ? `${key}=${formatted}` : `# ${key}=${formatted}`);
  }
  return `${lines.join('\n')}\n`;
}

export function exportEnvironmentAsPostmanJson(env: ApiEnvironment): string {
  const doc = {
    id: env.id,
    name: env.name || 'Unnamed Environment',
    values: env.variables
      .filter((v) => v.key.trim().length > 0)
      .map((v) => {
        const key = v.key.trim();
        const isSensitive =
          v.secret ||
          (isSensitiveEnvKey(key) && v.value.trim() !== '' && !isTemplatePlaceholder(v.value));
        return {
          key,
          value: isSensitive ? '' : v.value,
          type: isSensitive ? 'secret' : 'default',
          enabled: v.enabled,
        };
      }),
    _postman_variable_scope: 'environment',
  };
  return `${safeJsonStringify(doc)}\n`;
}

export function buildEnvironmentDownloadFilename(
  envName: string,
  format: 'dotenv' | 'postman',
): string {
  const slug = slugifyDownloadName(envName, 'environment');
  return format === 'dotenv' ? `${slug}.env` : `${slug}.postman_environment.json`;
}

/* ── Collection Runner Report Export (Markdown & JSON, Redacted) ── */
