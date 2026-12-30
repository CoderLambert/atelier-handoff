/**
 * @file 提供单接口文档导出（TypeScript 类型、Markdown 文档、OpenAPI 片段、脱敏 cURL 与 AI 提示词）。
 * @implementation 所有生成内容均经统一脱敏管线处理，避免敏感凭据或参数值泄露。
 * @updated 2026-12-29T23:25:00-08:00
 */
import {
  buildRedactedCurl,
  isSensitiveQueryKey,
  redactSecretsInString,
} from '../../redaction.js';
import { buildRedactedGraphqlPayload } from '../../graphql.js';
import { applyPathParamsToUrl, syncPathParams } from '../../template.js';
import { REDACTED_VALUE, type ApiEndpoint } from '../../types.js';
import {
  collectEndpointSecrets,
  escapeTsPropKey,
  getEffectiveParams,
  getEffectiveResponses,
  getEffectiveSecurity,
  isTemplatePlaceholder,
  mapParamTsType,
  redactBodyContent,
  redactEndpointBodyConfig,
  redactEndpointUrl,
  safeJsonStringify,
  schemaToTsType,
  toPascalIdentifier,
} from '../redaction.js';

export function exportEndpointAsTypeScript(ep: ApiEndpoint): string {
  const baseName = toPascalIdentifier(ep.source?.operationId || ep.name || 'Endpoint', 'Endpoint');
  const blocks: string[] = [];

  const params = getEffectiveParams(ep).filter((p) => p.in === 'path' || p.in === 'query');
  if (params.length > 0) {
    const lines = params.map((p) => {
      const opt = p.required ? '' : '?';
      const tsType =
        p.enum && p.enum.length > 0
          ? p.enum.map((v) => JSON.stringify(v)).join(' | ')
          : mapParamTsType(p.type);
      return `  ${escapeTsPropKey(p.name)}${opt}: ${tsType};`;
    });
    blocks.push(`export interface ${baseName}Params {\n${lines.join('\n')}\n}`);
  }

  if (ep.requestSchema) {
    blocks.push(`export type ${baseName}Request = ${schemaToTsType(ep.requestSchema, 0)};`);
  }

  const responses = getEffectiveResponses(ep);
  const primaryResp =
    responses.find((r) => /^2\d\d$/u.test(r.statusCode) && r.schema) ??
    responses.find((r) => r.schema);
  const respSchema = primaryResp?.schema ?? ep.responseSchema;
  if (respSchema) {
    blocks.push(`export type ${baseName}Response = ${schemaToTsType(respSchema, 0)};`);
  }

  if (blocks.length === 0) {
    return `// ${ep.method} ${redactEndpointUrl(ep)}\nexport type ${baseName}Response = unknown;\n`;
  }

  return `// Generated from ${ep.method} ${redactEndpointUrl(ep)}\n${blocks.join('\n\n')}\n`;
}

export function exportEndpointAsMarkdown(ep: ApiEndpoint, locale: 'zh' | 'en' = 'zh'): string {
  const isZh = locale === 'zh';
  const lines: string[] = [];
  const secrets = collectEndpointSecrets(ep);
  const safeUrl = redactEndpointUrl(ep);
  lines.push(`# ${ep.name || `${ep.method} ${safeUrl}`}`);
  lines.push('');
  lines.push(`\`${ep.method}\` \`${safeUrl}\``);
  if (ep.docMeta?.deprecated) {
    lines.push('');
    lines.push(`> **${isZh ? '已弃用 (Deprecated)' : 'Deprecated'}**`);
  }
  if (ep.description) {
    lines.push('');
    lines.push(redactSecretsInString(ep.description, secrets));
  }

  const security = getEffectiveSecurity(ep);
  if (security.length > 0) {
    lines.push('');
    lines.push(`## ${isZh ? '鉴权' : 'Authorization'}`);
    for (const sec of security) {
      const detail =
        sec.type === 'http' && sec.scheme === 'bearer'
          ? 'Header `Authorization: Bearer <token>`'
          : sec.type === 'http' && sec.scheme === 'basic'
            ? 'Header `Authorization: Basic <credentials>`'
            : sec.type === 'apiKey'
              ? `${sec.in ?? 'header'} \`${sec.paramName ?? 'X-API-Key'}\``
              : sec.type;
      lines.push(`- **${sec.name}**: ${detail}${sec.description ? ` — ${sec.description}` : ''}`);
    }
  }

  const params = getEffectiveParams(ep);
  if (params.length > 0) {
    lines.push('');
    lines.push(`## ${isZh ? '请求参数' : 'Request Parameters'}`);
    lines.push('');
    lines.push(
      isZh
        ? '| 名称 | 位置 | 类型 | 必需 | 说明 |'
        : '| Name | In | Type | Required | Description |',
    );
    lines.push('| --- | --- | --- | --- | --- |');
    for (const p of params) {
      const typeLabel = p.format ? `${p.type} <${p.format}>` : p.type;
      const reqLabel = p.required ? (isZh ? '是' : 'Yes') : isZh ? '否' : 'No';
      const desc = (p.description ?? '').replace(/\|/gu, '\\|').replace(/\r?\n/gu, ' ');
      lines.push(`| \`${p.name}\` | ${p.in} | \`${typeLabel}\` | ${reqLabel} | ${desc} |`);
    }
  }

  if (ep.requestSchema) {
    lines.push('');
    lines.push(
      `## ${isZh ? '请求体' : 'Request Body'} (${ep.docMeta?.requestBodyContentType || 'application/json'})`,
    );
    lines.push('');
    lines.push('```json');
    lines.push(safeJsonStringify(ep.requestSchema));
    lines.push('```');
  } else if (ep.body && ep.body.mode === 'graphql') {
    const secrets = collectEndpointSecrets(ep);
    const safeGql = buildRedactedGraphqlPayload(ep.body.graphql, ep.body.content, secrets);
    lines.push('');
    lines.push(`## ${isZh ? '请求体' : 'Request Body'} (application/json — GraphQL)`);
    lines.push('');
    lines.push('```json');
    try {
      lines.push(safeJsonStringify(JSON.parse(safeGql)));
    } catch {
      lines.push(safeGql);
    }
    lines.push('```');
  } else if (ep.body && ep.body.mode !== 'none' && (ep.body.content ?? '').trim()) {
    lines.push('');
    lines.push(`## ${isZh ? '请求体' : 'Request Body'}`);
    lines.push('');
    lines.push(`\`\`\`${ep.body.mode === 'json' ? 'json' : 'text'}`);
    lines.push(redactBodyContent((ep.body.content ?? '').trim(), ep));
    lines.push('```');
  }

  const responses = getEffectiveResponses(ep);
  if (responses.length > 0) {
    lines.push('');
    lines.push(`## ${isZh ? '返回响应' : 'Responses'}`);
    for (const resp of responses) {
      lines.push('');
      lines.push(
        `### ${resp.statusCode}${resp.description ? ` — ${resp.description}` : ''}${resp.contentType ? ` (\`${resp.contentType}\`)` : ''}`,
      );
      if (resp.schema) {
        lines.push('');
        lines.push('```json');
        lines.push(safeJsonStringify(resp.schema));
        lines.push('```');
      }
    }
  }

  return `${lines.join('\n')}\n`;
}

export function exportEndpointAsOpenApiSnippet(ep: ApiEndpoint): string {
  let serverUrl: string | undefined;
  let pathStr = ep.url || '/';
  try {
    const parsed = new URL(ep.url);
    serverUrl = parsed.origin;
    pathStr = (parsed.pathname || '/').replace(/%7B/giu, '{').replace(/%7D/giu, '}');
  } catch {
    const cleanTemplate = redactEndpointUrl(ep);
    const noQuery = (cleanTemplate.split('#')[0] ?? cleanTemplate).split('?')[0] ?? cleanTemplate;
    const match = noQuery.match(/^(\{\{[^}]+\}\})(\/.*)$/u);
    if (match) {
      serverUrl = match[1];
      pathStr = match[2] || '/';
    } else {
      pathStr = noQuery.startsWith('/') ? noQuery : `/${noQuery}`;
    }
  }

  const params = getEffectiveParams(ep).map((p) => ({
    name: p.name,
    in: p.in,
    required: p.required,
    ...(p.description ? { description: p.description } : {}),
    schema: {
      type: p.type.startsWith('array<') ? 'array' : p.type,
      ...(p.format ? { format: p.format } : {}),
      ...(p.enum ? { enum: p.enum } : {}),
      ...(p.defaultValue !== undefined ? { default: p.defaultValue } : {}),
    },
  }));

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

  const snippetSecrets = collectEndpointSecrets(ep);
  const operation: Record<string, unknown> = {
    summary: ep.name,
    ...(ep.description
      ? { description: redactSecretsInString(ep.description, snippetSecrets) }
      : {}),
    ...(ep.source?.operationId ? { operationId: ep.source.operationId } : {}),
    ...(ep.docMeta?.tags?.length ? { tags: ep.docMeta.tags } : {}),
    ...(ep.docMeta?.deprecated ? { deprecated: true } : {}),
    ...(params.length > 0 ? { parameters: params } : {}),
    ...(ep.requestSchema
      ? {
          requestBody: {
            ...(ep.docMeta?.requestBodyRequired ? { required: true } : {}),
            ...(ep.docMeta?.requestBodyDescription
              ? { description: ep.docMeta.requestBodyDescription }
              : {}),
            content: {
              [ep.docMeta?.requestBodyContentType || 'application/json']: {
                schema: ep.requestSchema,
              },
            },
          },
        }
      : ep.body?.mode === 'graphql'
        ? (() => {
            const secrets = collectEndpointSecrets(ep);
            const safeGql = buildRedactedGraphqlPayload(ep.body.graphql, ep.body.content, secrets);
            let exampleVal: unknown = safeGql;
            try {
              exampleVal = JSON.parse(safeGql);
            } catch {
              /* keep string */
            }
            return {
              requestBody: {
                content: {
                  'application/json': {
                    example: exampleVal,
                  },
                },
              },
            };
          })()
        : {}),
    responses: responsesObj,
  };

  const snippet = {
    openapi: '3.0.3',
    info: {
      title: ep.name || 'API Endpoint',
      version: '1.0.0',
    },
    ...(serverUrl ? { servers: [{ url: serverUrl }] } : {}),
    paths: {
      [pathStr]: {
        [ep.method.toLowerCase()]: operation,
      },
    },
  };

  return `${safeJsonStringify(snippet)}\n`;
}

export function buildEndpointCurl(ep: ApiEndpoint): string {
  const effectivePathParams = syncPathParams(ep.url, ep.pathParams, ep.docMeta?.parameters);
  const secretsForPath = collectEndpointSecrets(ep);
  const safeUrl = applyPathParamsToUrl(
    redactEndpointUrl(ep),
    effectivePathParams.map((row) => ({
      ...row,
      value: isSensitiveQueryKey(row.key)
        ? isTemplatePlaceholder(row.value)
          ? row.value
          : REDACTED_VALUE
        : redactSecretsInString(row.value, secretsForPath),
    })),
  );
  const secrets = collectEndpointSecrets(ep);
  const safeBody = redactEndpointBodyConfig(ep);
  return buildRedactedCurl({ ...ep, url: safeUrl, body: safeBody }, safeUrl, secrets);
}

export function buildEndpointAiPrompt(ep: ApiEndpoint, locale: 'zh' | 'en' = 'zh'): string {
  const md = exportEndpointAsMarkdown(ep, locale).trim();
  const ts = exportEndpointAsTypeScript(ep).trim();
  if (locale === 'zh') {
    return [
      '请基于以下 API 接口契约帮我生成调用代码或协助联调：',
      '',
      md,
      '',
      '### TypeScript 类型参考',
      '```ts',
      ts,
      '```',
    ].join('\n');
  }
  return [
    'Use the following API endpoint contract to help me implement or integrate this call:',
    '',
    md,
    '',
    '### TypeScript Types',
    '```ts',
    ts,
    '```',
  ].join('\n');
}
