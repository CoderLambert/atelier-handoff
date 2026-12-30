/**
 * @file 提供单接口多语言脱敏代码示例生成纯函数。
 * @implementation 支持 curl、JavaScript(fetch)、Python(requests)、Go(net/http)、Java(HttpClient)、Rust(reqwest) 与 PHP(cURL) 七种语言。
 * @updated 2026-12-29T23:25:00-08:00
 */
import {
  buildRedactedCurl,
  isSensitiveHeaderName,
  isSensitiveQueryKey,
  redactSecretsInString,
} from '../../redaction.js';
import { buildRedactedGraphqlPayload } from '../../graphql.js';
import { applyPathParamsToUrl, syncPathParams } from '../../template.js';
import { REDACTED_VALUE, type ApiEndpoint } from '../../types.js';
import {
  collectEndpointSecrets,
  isTemplatePlaceholder,
  redactBodyContent,
  redactEndpointBodyConfig,
  redactEndpointUrl,
  type CodeSampleLanguage,
} from '../redaction.js';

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
          (ch) => `\\u{${(ch.codePointAt(0) ?? 0).toString(16).padStart(4, '0')}}`,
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
