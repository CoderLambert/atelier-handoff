/**
 * @file 提供单接口导出（TypeScript 类型、Markdown 文档、OpenAPI 片段、脱敏 cURL、AI 提示词、多语言代码示例）与服务器 URL 切换纯函数。
 * @implementation 所有生成结果均经 redaction.ts 脱敏，支持 curl/js/python/go/java/rust/php 七种语言代码示例。
 * @updated 2026-12-26T19:35:00-08:00
 */
import {
  buildRedactedCurl,
  isSensitiveHeaderName,
  isSensitiveQueryKey,
  redactSecretsInString,
} from '../redaction.js';
import { buildRedactedGraphqlPayload } from '../graphql.js';
import { applyPathParamsToUrl, syncPathParams } from '../template.js';
import { REDACTED_VALUE, type ApiEndpoint, type ApiServerSpec } from '../types.js';
import {
  collectEndpointSecrets,
  escapeTsPropKey,
  isTemplatePlaceholder,
  getEffectiveParams,
  getEffectiveResponses,
  getEffectiveSecurity,
  mapParamTsType,
  redactBodyContent,
  redactEndpointBodyConfig,
  redactEndpointUrl,
  safeJsonStringify,
  schemaToTsType,
  toPascalIdentifier,
  type CodeSampleLanguage,
} from './redaction.js';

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

/**
 * Splits a combined Set-Cookie header string without splitting on commas inside `Expires=Wed, 21 Oct 2015 ...`.
 */

function buildSampleRequestUrl(ep: ApiEndpoint): string {
  const effectivePathParams = syncPathParams(ep.url, ep.pathParams, ep.docMeta?.parameters);
  const secretsForPath = collectEndpointSecrets(ep);
  const urlWithPath = applyPathParamsToUrl(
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
  const full = urlWithPath;
  const hashIdx = full.indexOf('#');
  const base = hashIdx >= 0 ? full.slice(0, hashIdx) : full;
  const hashPart = hashIdx >= 0 ? full.slice(hashIdx) : '';
  const secrets = collectEndpointSecrets(ep);
  const existingKeys = new Set<string>();
  const qIdx = base.indexOf('?');
  if (qIdx >= 0) {
    for (const pair of base.slice(qIdx + 1).split('&')) {
      const eq = pair.indexOf('=');
      const rawKey = eq >= 0 ? pair.slice(0, eq) : pair;
      if (rawKey) {
        try {
          existingKeys.add(decodeURIComponent(rawKey).toLowerCase());
        } catch {
          existingKeys.add(rawKey.toLowerCase());
        }
      }
    }
  }

  const extraPairs: string[] = [];
  for (const row of ep.params) {
    if (!row.enabled || !row.key.trim()) continue;
    const k = row.key.trim();
    if (existingKeys.has(k.toLowerCase())) continue;
    existingKeys.add(k.toLowerCase());
    const val = isSensitiveQueryKey(k) ? REDACTED_VALUE : redactSecretsInString(row.value, secrets);
    extraPairs.push(`${encodeURIComponent(k)}=${encodeURIComponent(val)}`);
  }

  if (ep.auth.type === 'apikey' && ep.auth.in === 'query') {
    const k = (ep.auth.key || 'api_key').trim();
    if (k && !existingKeys.has(k.toLowerCase())) {
      extraPairs.push(`${encodeURIComponent(k)}=${encodeURIComponent(REDACTED_VALUE)}`);
    }
  }

  if (extraPairs.length === 0) return `${base}${hashPart}`;
  const sep = base.includes('?') ? (base.endsWith('?') || base.endsWith('&') ? '' : '&') : '?';
  return `${base}${sep}${extraPairs.join('&')}${hashPart}`;
}

function buildSampleHeaders(ep: ApiEndpoint, hasBody: boolean): Array<[string, string]> {
  const secrets = collectEndpointSecrets(ep);
  const headers: Array<[string, string]> = [];
  const seenLower = new Set<string>();

  for (const row of ep.headers) {
    if (!row.enabled || !row.key.trim()) continue;
    const key = row.key.trim();
    const lower = key.toLowerCase();
    seenLower.add(lower);
    const val = isSensitiveHeaderName(key)
      ? REDACTED_VALUE
      : redactSecretsInString(row.value, secrets);
    headers.push([key, val]);
  }

  if (ep.auth.type === 'bearer' && !seenLower.has('authorization')) {
    headers.push(['Authorization', `Bearer ${REDACTED_VALUE}`]);
    seenLower.add('authorization');
  } else if (ep.auth.type === 'basic' && !seenLower.has('authorization')) {
    headers.push(['Authorization', `Basic ${REDACTED_VALUE}`]);
    seenLower.add('authorization');
  } else if (ep.auth.type === 'apikey' && ep.auth.in === 'header') {
    const key = (ep.auth.key || 'X-API-Key').trim() || 'X-API-Key';
    if (!seenLower.has(key.toLowerCase())) {
      headers.push([key, REDACTED_VALUE]);
      seenLower.add(key.toLowerCase());
    }
  }

  if (hasBody && !seenLower.has('content-type')) {
    if (ep.body.mode === 'json' || ep.body.mode === 'graphql') {
      headers.push(['Content-Type', 'application/json']);
    } else if (ep.body.mode === 'form-urlencoded') {
      headers.push(['Content-Type', 'application/x-www-form-urlencoded']);
    }
  }

  return headers;
}

function buildRedactedSampleBody(ep: ApiEndpoint): string {
  if (!ep.body || ep.body.mode === 'none') return '';
  if (ep.body.mode === 'graphql') {
    const secrets = collectEndpointSecrets(ep);
    return buildRedactedGraphqlPayload(ep.body.graphql, ep.body.content, secrets);
  }
  if (
    ep.body.mode === 'form-urlencoded' &&
    Array.isArray(ep.body.formRows) &&
    ep.body.formRows.length > 0
  ) {
    const secrets = collectEndpointSecrets(ep);
    const pairs: string[] = [];
    for (const row of ep.body.formRows) {
      if (!row.enabled || !row.key.trim()) continue;
      const k = row.key.trim();
      const v =
        isSensitiveQueryKey(k) || isSensitiveHeaderName(k)
          ? REDACTED_VALUE
          : redactSecretsInString(row.value, secrets);
      pairs.push(`${encodeURIComponent(k)}=${encodeURIComponent(v)}`);
    }
    return pairs.join('&');
  }
  return (ep.body.content ?? '').trim() ? redactBodyContent(ep.body.content.trim(), ep) : '';
}

export function buildEndpointCodeSample(ep: ApiEndpoint, lang: CodeSampleLanguage): string {
  const url = buildSampleRequestUrl(ep);
  if (lang === 'curl') {
    const secrets = collectEndpointSecrets(ep);
    const safeBody = redactEndpointBodyConfig(ep);
    return buildRedactedCurl({ ...ep, url, body: safeBody }, url, secrets);
  }

  const rawBody = buildRedactedSampleBody(ep);
  const hasBody = rawBody.length > 0 && ep.method !== 'GET' && ep.method !== 'HEAD';
  const headers = buildSampleHeaders(ep, hasBody);

  if (lang === 'javascript') {
    const opts: string[] = [`  method: ${JSON.stringify(ep.method)},`];
    if (headers.length > 0) {
      opts.push('  headers: {');
      for (const [k, v] of headers) {
        opts.push(`    ${JSON.stringify(k)}: ${JSON.stringify(v)},`);
      }
      opts.push('  },');
    }
    if (hasBody) {
      if (ep.body.mode === 'json' || ep.body.mode === 'graphql') {
        try {
          const parsed = JSON.parse(rawBody) as unknown;
          const indented = JSON.stringify(parsed, null, 2)
            .split('\n')
            .map((line, i) => (i === 0 ? line : `  ${line}`))
            .join('\n');
          opts.push(`  body: JSON.stringify(${indented}),`);
        } catch {
          opts.push(`  body: ${JSON.stringify(rawBody)},`);
        }
      } else {
        opts.push(`  body: ${JSON.stringify(rawBody)},`);
      }
    }
    return [
      `const response = await fetch(${JSON.stringify(url)}, {`,
      ...opts,
      '});',
      'const data = await response.json();',
      'console.log(data);',
    ].join('\n');
  }

  if (lang === 'python') {
    const lines: string[] = ['import requests', '', `url = ${JSON.stringify(url)}`];
    const callArgs: string[] = ['url'];
    if (headers.length > 0) {
      lines.push('headers = {');
      for (const [k, v] of headers) {
        lines.push(`    ${JSON.stringify(k)}: ${JSON.stringify(v)},`);
      }
      lines.push('}');
      callArgs.push('headers=headers');
    }
    if (hasBody) {
      lines.push(`payload = ${JSON.stringify(rawBody)}`);
      callArgs.push('data=payload');
    }
    lines.push('');
    lines.push(`response = requests.request(${JSON.stringify(ep.method)}, ${callArgs.join(', ')})`);
    lines.push('print(response.status_code, response.text)');
    return lines.join('\n');
  }

  if (lang === 'java') {
    const lines: string[] = [
      'import java.net.URI;',
      'import java.net.http.HttpClient;',
      'import java.net.http.HttpRequest;',
      'import java.net.http.HttpResponse;',
      '',
      'HttpClient client = HttpClient.newHttpClient();',
      'HttpRequest.Builder builder = HttpRequest.newBuilder()',
      `    .uri(URI.create(${JSON.stringify(url)}))`,
    ];
    for (const [k, v] of headers) {
      lines.push(`    .header(${JSON.stringify(k)}, ${JSON.stringify(v)})`);
    }
    if (hasBody) {
      lines.push(
        `    .method(${JSON.stringify(ep.method)}, HttpRequest.BodyPublishers.ofString(${JSON.stringify(rawBody)}));`,
      );
    } else {
      lines.push(`    .method(${JSON.stringify(ep.method)}, HttpRequest.BodyPublishers.noBody());`);
    }
    lines.push(
      'HttpResponse<String> response = client.send(builder.build(), HttpResponse.BodyHandlers.ofString());',
    );
    lines.push('System.out.println(response.statusCode() + " " + response.body());');
    return lines.join('\n');
  }

  if (lang === 'rust') {
    const rustQuote = (s: string): string =>
      `"${s
        .replace(/\\/gu, '\\\\')
        .replace(/"/gu, '\\"')
        .replace(/\r/gu, '\\r')
        .replace(/\n/gu, '\\n')
        .replace(/\t/gu, '\\t')
        .replace(
          /[\u0000-\u001f\u007f]/gu,
          (ch) => `\\u{${ch.codePointAt(0)!.toString(16).padStart(4, '0')}}`,
        )}"`;
    const methodUpper = String(ep.method || 'GET')
      .trim()
      .toUpperCase();
    const safeShorthand = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD']);
    let reqExpr: string;
    if (safeShorthand.has(methodUpper)) {
      reqExpr = `client.${methodUpper.toLowerCase()}(${rustQuote(url)})`;
    } else if (methodUpper === 'OPTIONS') {
      reqExpr = `client.request(reqwest::Method::OPTIONS, ${rustQuote(url)})`;
    } else {
      const safeToken = /^[A-Z0-9!#$%&'*+\-.^_`|~]+$/u.test(methodUpper) ? methodUpper : 'GET';
      reqExpr = `client.request(reqwest::Method::from_bytes(${rustQuote(safeToken)}.as_bytes())?, ${rustQuote(url)})`;
    }
    const lines: string[] = [
      'use reqwest::Client;',
      '',
      '#[tokio::main]',
      'async fn main() -> Result<(), Box<dyn std::error::Error>> {',
      '    let client = Client::new();',
      `    let res = ${reqExpr}`,
    ];
    for (const [k, v] of headers) {
      lines.push(`        .header(${rustQuote(k)}, ${rustQuote(v)})`);
    }
    if (hasBody) {
      lines.push(`        .body(${rustQuote(rawBody)})`);
    }
    lines.push('        .send()');
    lines.push('        .await?;');
    lines.push('    println!("{} {}", res.status(), res.text().await?);');
    lines.push('    Ok(())');
    lines.push('}');
    return lines.join('\n');
  }

  if (lang === 'php') {
    const phpEscape = (s: string) => `'${s.replace(/\\/gu, '\\\\').replace(/'/gu, "\\'")}'`;
    const lines: string[] = [
      '<?php',
      `$ch = curl_init(${phpEscape(url)});`,
      'curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);',
      `curl_setopt($ch, CURLOPT_CUSTOMREQUEST, ${phpEscape(ep.method)});`,
    ];
    if (headers.length > 0) {
      lines.push('curl_setopt($ch, CURLOPT_HTTPHEADER, [');
      for (const [k, v] of headers) {
        lines.push(`    ${phpEscape(`${k}: ${v}`)},`);
      }
      lines.push(']);');
    }
    if (hasBody) {
      lines.push(`curl_setopt($ch, CURLOPT_POSTFIELDS, ${phpEscape(rawBody)});`);
    }
    lines.push('$response = curl_exec($ch);');
    lines.push('$status = curl_getinfo($ch, CURLINFO_HTTP_CODE);');
    lines.push('curl_close($ch);');
    lines.push('echo "$status $response\n";');
    return lines.join('\n');
  }

  // Go (net/http)
  const imports = ['"fmt"', '"io"', '"net/http"'];
  if (hasBody) imports.push('"strings"');
  const lines: string[] = [
    'package main',
    '',
    'import (',
    ...imports.map((imp) => `\t${imp}`),
    ')',
    '',
    'func main() {',
  ];
  if (hasBody) {
    lines.push(`\tpayload := strings.NewReader(${JSON.stringify(rawBody)})`);
    lines.push(
      `\treq, err := http.NewRequest(${JSON.stringify(ep.method)}, ${JSON.stringify(url)}, payload)`,
    );
  } else {
    lines.push(
      `\treq, err := http.NewRequest(${JSON.stringify(ep.method)}, ${JSON.stringify(url)}, nil)`,
    );
  }
  lines.push('\tif err != nil {');
  lines.push('\t\tpanic(err)');
  lines.push('\t}');
  for (const [k, v] of headers) {
    lines.push(`\treq.Header.Add(${JSON.stringify(k)}, ${JSON.stringify(v)})`);
  }
  lines.push('\tres, err := http.DefaultClient.Do(req)');
  lines.push('\tif err != nil {');
  lines.push('\t\tpanic(err)');
  lines.push('\t}');
  lines.push('\tdefer res.Body.Close()');
  lines.push('\tbody, _ := io.ReadAll(res.Body)');
  lines.push('\tfmt.Println(res.StatusCode, string(body))');
  lines.push('}');
  return lines.join('\n');
}

/* ── Request Cookie Header Helpers ── */

export function matchEndpointServerUrl(
  currentUrl: string,
  knownServers: readonly ApiServerSpec[],
): string {
  const normalizedList = knownServers.map((s) => {
    const t = s.url.trim();
    return t === '/' ? '/' : t.replace(/\/+$/u, '');
  });
  const sorted = normalizedList.filter((u) => u && u !== '/').sort((a, b) => b.length - a.length);
  for (const base of sorted) {
    if (currentUrl === base) return base;
    if (currentUrl.startsWith(base)) {
      const nextChar = currentUrl.charAt(base.length);
      if (nextChar === '/' || nextChar === '?' || nextChar === '#') {
        return base;
      }
    }
  }
  if (currentUrl.startsWith('/') && normalizedList.includes('/')) {
    return '/';
  }
  return knownServers[0]?.url ?? '';
}

export function replaceEndpointServerUrl(
  currentUrl: string,
  knownServers: readonly ApiServerSpec[],
  nextServerUrl: string,
): string {
  const rawNext = nextServerUrl.trim();
  if (!rawNext) return currentUrl;
  const isRootRelative = rawNext === '/';
  const nextBase = isRootRelative ? '' : rawNext.replace(/\/+$/u, '');
  if (!isRootRelative && !nextBase) return currentUrl;

  const trimmed = currentUrl.trim();
  if (!trimmed) return isRootRelative ? '/' : nextBase;

  const joinBase = (rest: string): string => {
    if (isRootRelative) {
      if (!rest) return '/';
      return rest.startsWith('/') ? rest : `/${rest}`;
    }
    return `${nextBase}${rest}`;
  };

  // 1. Match longest known server prefix first (preserves base paths like /v2)
  const sorted = [...knownServers]
    .map((s) => s.url.trim().replace(/\/+$/u, ''))
    .filter((u) => u && u !== '/')
    .sort((a, b) => b.length - a.length);
  for (const base of sorted) {
    if (trimmed === base) return isRootRelative ? '/' : nextBase;
    if (trimmed.startsWith(base)) {
      const rest = trimmed.slice(base.length);
      if (!rest || rest.startsWith('/') || rest.startsWith('?') || rest.startsWith('#')) {
        return joinBase(rest);
      }
    }
  }

  // 2. Match {{baseUrl}} template prefix
  if (trimmed.startsWith('{{baseUrl}}')) {
    const rest = trimmed.slice('{{baseUrl}}'.length);
    if (!rest || rest.startsWith('/') || rest.startsWith('?') || rest.startsWith('#')) {
      return joinBase(rest);
    }
  }

  // 3. Fallback: replace origin of any valid absolute URL (unescape template braces on pathname only)
  try {
    const parsed = new URL(trimmed);
    const decodedPath = parsed.pathname.replace(/%7B/giu, '{').replace(/%7D/giu, '}');
    const tail = `${decodedPath}${parsed.search}${parsed.hash}`;
    if (isRootRelative) return tail || '/';
    return `${nextBase}${tail === '/' ? '' : tail}`;
  } catch {
    if (isRootRelative) return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
    return trimmed.startsWith('/') ? `${nextBase}${trimmed}` : `${nextBase}/${trimmed}`;
  }
}
