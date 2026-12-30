/**
 * @file 提供集合批量运行报告（Markdown/JSON）、静态 HTML API 文档与 TypeScript SDK 客户端代码导出纯函数。
 * @implementation 复用脱敏 URL、TypeScript Schema 生成与多语言代码示例，输出自包含可下载文档与 SDK。
 * @updated 2026-12-26T19:35:00-08:00
 */
import { buildRedactedCurl, redactSecretsInString, redactUrl } from '../redaction.js';
import { REDACTED_VALUE, type ApiCollection, type CollectionRunSummary } from '../types.js';
import {
  collectEndpointSecrets,
  getEffectiveParams,
  redactEndpointUrl,
  safeJsonStringify,
  schemaToTsType,
  slugifyDownloadName,
  toCamelIdentifier,
  toPascalIdentifier,
} from './redaction.js';

function escapeMdCell(raw: string): string {
  return raw.replace(/\|/g, '\\|').replace(/[\r\n]+/g, ' ');
}

function sanitizeRunError(error?: string): string | undefined {
  if (!error) return undefined;
  return error.replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{3,}/gi, `$1 ${REDACTED_VALUE}`);
}

export function exportCollectionRunAsMarkdown(summary: CollectionRunSummary): string {
  const title = summary.folderName
    ? `${summary.collectionName} / ${summary.folderName}`
    : summary.collectionName;
  const passRate = summary.total > 0 ? Math.round((summary.passed / summary.total) * 100) : 0;

  const lines: string[] = [
    `# Collection Run Report: ${title}`,
    '',
    `- **Run ID**: \`${summary.runId}\``,
    `- **Started**: ${summary.startedAt}`,
    `- **Finished**: ${summary.finishedAt}`,
    `- **Duration**: ${summary.durationMs} ms`,
    ...(summary.datasetName
      ? [
          `- **Dataset**: ${escapeMdCell(summary.datasetName)} (${summary.iterationCount ?? 1} rows)`,
        ]
      : []),
    `- **Result**: ${summary.passed} Passed / ${summary.failed} Failed (${summary.total} Total, ${passRate}%)`,
    '',
    '| # | Method | Endpoint | Status | Duration | Assertions | Schema | Result |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
  ];

  for (const item of summary.items) {
    const statusCell = item.status !== null ? `HTTP ${item.status}` : 'ERR';
    const assertCell =
      item.assertionsTotal > 0 ? `${item.assertionsPassed}/${item.assertionsTotal}` : '—';
    const schemaCell =
      item.schemaValid === undefined
        ? '—'
        : item.schemaValid
          ? 'Valid'
          : `Invalid (${item.schemaViolations?.length ?? 0})`;
    const resultCell = item.passed ? 'PASS' : 'FAIL';
    lines.push(
      `| ${item.index} | \`${item.method}\` | ${escapeMdCell(item.rowLabel ? `[${item.rowLabel}] ${item.endpointName}` : item.endpointName)} | ${statusCell} | ${item.durationMs} ms | ${assertCell} | ${schemaCell} | ${resultCell} |`,
    );
  }

  const failures = summary.items.filter((i) => !i.passed);
  if (failures.length > 0) {
    lines.push('', '## Failures', '');
    for (const item of failures) {
      lines.push(`### ${item.index}. \`${item.method}\` ${escapeMdCell(item.endpointName)}`);
      lines.push(`- **URL**: \`${redactUrl(item.url)}\``);
      lines.push(`- **Status**: ${item.status !== null ? `HTTP ${item.status}` : 'Network/Error'}`);
      if (item.error) {
        lines.push(`- **Error**: ${sanitizeRunError(item.error)}`);
      }
      if (item.failedAssertions.length > 0) {
        lines.push('- **Failed Assertions**:');
        for (const fa of item.failedAssertions) {
          lines.push(`  - ${sanitizeRunError(fa.message) ?? fa.message}`);
        }
      }
      if (item.schemaViolations && item.schemaViolations.length > 0) {
        lines.push('- **Schema Violations**:');
        for (const v of item.schemaViolations) {
          lines.push(`  - \`${v.path}\`: ${sanitizeRunError(v.message) ?? v.message}`);
        }
      }
      lines.push('');
    }
  }

  return `${lines.join('\n').trimEnd()}\n`;
}

export function exportCollectionRunAsJson(summary: CollectionRunSummary): string {
  const safeSummary: CollectionRunSummary = {
    ...summary,
    items: summary.items.map((item) => ({
      ...item,
      url: redactUrl(item.url),
      ...(item.error ? { error: sanitizeRunError(item.error) } : {}),
      failedAssertions: item.failedAssertions.map((fa) => ({
        ...fa,
        message: sanitizeRunError(fa.message) ?? fa.message,
      })),
      ...(item.schemaViolations
        ? {
            schemaViolations: item.schemaViolations.map((v) => ({
              ...v,
              message: sanitizeRunError(v.message) ?? v.message,
            })),
          }
        : {}),
    })),
  };
  return `${safeJsonStringify(safeSummary)}\n`;
}

export function buildRunReportDownloadFilename(
  collectionName: string,
  format: 'markdown' | 'json',
): string {
  const slug = slugifyDownloadName(collectionName, 'collection-run');
  return format === 'markdown' ? `${slug}-run-report.md` : `${slug}-run-report.json`;
}

/* ── WebSocket Session Sanitization & Transcript Export (Markdown & JSON) ── */

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/gu, '&amp;')
    .replace(/</gu, '&lt;')
    .replace(/>/gu, '&gt;')
    .replace(/"/gu, '&quot;')
    .replace(/'/gu, '&#39;');
}

/**
 * Generates a self-contained, offline single-file HTML5 API documentation page for a collection.
 * All user-authored text is strictly HTML-escaped (XSS-safe) and all secrets are scrubbed.
 */
export function exportCollectionAsHtmlDoc(
  collection: ApiCollection,
  extraSecretValues: readonly string[] = [],
): string {
  const safeTitle = escapeHtml(
    redactSecretsInString(collection.name || 'API Documentation', extraSecretValues),
  );
  const safeDesc = collection.description
    ? escapeHtml(redactSecretsInString(collection.description, extraSecretValues))
    : '';
  const generatedAt = new Date().toISOString();

  const methodColors: Record<string, string> = {
    GET: '#10b981',
    POST: '#3b82f6',
    PUT: '#f59e0b',
    PATCH: '#8b5cf6',
    DELETE: '#ef4444',
    HEAD: '#64748b',
    OPTIONS: '#06b6d4',
  };

  const folderNameById = new Map<string, string>();
  for (const f of collection.folders ?? []) {
    folderNameById.set(f.id, f.name);
  }

  const navItems: string[] = [];
  const sections: string[] = [];

  collection.endpoints.forEach((ep, idx) => {
    const anchor = `ep-${idx + 1}`;
    const color = Object.prototype.hasOwnProperty.call(methodColors, ep.method)
      ? (methodColors[ep.method] ?? '#64748b')
      : '#64748b';
    const epSecrets = [...collectEndpointSecrets(ep), ...extraSecretValues];
    const safeUrl = redactSecretsInString(redactEndpointUrl(ep), epSecrets);
    const safeEpName = redactSecretsInString(ep.name || safeUrl, epSecrets);
    const safeEpDesc = ep.description ? redactSecretsInString(ep.description, epSecrets) : '';
    const curl = redactSecretsInString(buildRedactedCurl(ep, safeUrl, epSecrets), epSecrets);
    const rawFolderLabel = ep.folderId ? folderNameById.get(ep.folderId) : undefined;
    const folderLabel = rawFolderLabel
      ? redactSecretsInString(rawFolderLabel, epSecrets)
      : undefined;
    const params = getEffectiveParams(ep);

    navItems.push(
      `<li><a href="#${anchor}"><span class="m" style="background:${color}">${escapeHtml(ep.method)}</span><span class="t">${escapeHtml(safeEpName)}</span></a></li>`,
    );

    const paramRows = params
      .map(
        (p) =>
          `<tr><td><code>${escapeHtml(p.name)}</code></td><td>${escapeHtml(p.in)}</td><td>${escapeHtml(p.type || 'string')}</td><td>${p.required ? 'Yes' : 'No'}</td><td>${escapeHtml(redactSecretsInString(p.description || '', epSecrets))}</td></tr>`,
      )
      .join('');

    const paramsHtml =
      params.length > 0
        ? `<h3>Parameters</h3><table><thead><tr><th>Name</th><th>In</th><th>Type</th><th>Required</th><th>Description</th></tr></thead><tbody>${paramRows}</tbody></table>`
        : '';

    const reqSchemaHtml = ep.requestSchema
      ? `<h3>Request Schema</h3><pre><code>${escapeHtml(redactSecretsInString(JSON.stringify(ep.requestSchema, null, 2), epSecrets))}</code></pre>`
      : '';

    const respSchemaHtml = ep.responseSchema
      ? `<h3>Response Schema</h3><pre><code>${escapeHtml(redactSecretsInString(JSON.stringify(ep.responseSchema, null, 2), epSecrets))}</code></pre>`
      : '';

    sections.push(`<section id="${anchor}" class="ep-card">
  <div class="ep-head">
    <span class="m-lg" style="background:${color}">${escapeHtml(ep.method)}</span>
    <h2>${escapeHtml(safeEpName)}</h2>
    ${folderLabel ? `<span class="tag">${escapeHtml(folderLabel)}</span>` : ''}
    ${ep.docMeta?.deprecated ? '<span class="tag dep">Deprecated</span>' : ''}
  </div>
  <div class="ep-url"><code>${escapeHtml(safeUrl)}</code></div>
  ${safeEpDesc ? `<p class="ep-desc">${escapeHtml(safeEpDesc)}</p>` : ''}
  ${paramsHtml}
  ${reqSchemaHtml}
  ${respSchemaHtml}
  <h3>cURL Example</h3>
  <pre><code>${escapeHtml(curl)}</code></pre>
</section>`);
  });

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${safeTitle} — API Documentation</title>
<style>
  :root { --bg:#ffffff; --fg:#0f172a; --muted:#64748b; --card:#f8fafc; --border:#e2e8f0; --code:#0f172a; --code-bg:#f1f5f9; }
  @media (prefers-color-scheme: dark) {
    :root { --bg:#0b1120; --fg:#f1f5f9; --muted:#94a3b8; --card:#111827; --border:#1e293b; --code:#e2e8f0; --code-bg:#0f172a; }
  }
  * { box-sizing: border-box; }
  body { margin:0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background:var(--bg); color:var(--fg); display:flex; min-height:100vh; }
  aside { width:280px; flex-shrink:0; border-right:1px solid var(--border); padding:20px 14px; position:sticky; top:0; height:100vh; overflow-y:auto; background:var(--card); }
  aside h1 { font-size:16px; margin:0 0 6px; }
  aside .meta { font-size:12px; color:var(--muted); margin-bottom:14px; }
  aside ul { list-style:none; padding:0; margin:0; display:flex; flex-direction:column; gap:4px; }
  aside li a { display:flex; align-items:center; gap:8px; padding:6px 8px; border-radius:6px; text-decoration:none; color:var(--fg); font-size:13px; }
  aside li a:hover { background:var(--border); }
  .m { font-size:10px; font-weight:700; color:#fff; padding:2px 6px; border-radius:4px; min-width:44px; text-align:center; }
  .m-lg { font-size:12px; font-weight:700; color:#fff; padding:4px 8px; border-radius:5px; }
  .t { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  main { flex:1; max-width:920px; padding:28px 36px; }
  .ep-card { border:1px solid var(--border); border-radius:10px; padding:20px; margin-bottom:24px; background:var(--card); }
  .ep-head { display:flex; align-items:center; gap:10px; flex-wrap:wrap; margin-bottom:10px; }
  .ep-head h2 { margin:0; font-size:18px; }
  .tag { font-size:11px; padding:2px 8px; border-radius:999px; border:1px solid var(--border); color:var(--muted); }
  .tag.dep { color:#ef4444; border-color:#ef4444; }
  .ep-url { font-size:13px; background:var(--code-bg); padding:8px 12px; border-radius:6px; overflow-x:auto; margin-bottom:12px; }
  .ep-desc { color:var(--muted); font-size:14px; line-height:1.5; }
  h3 { font-size:13px; text-transform:uppercase; letter-spacing:0.04em; color:var(--muted); margin:16px 0 8px; }
  table { width:100%; border-collapse:collapse; font-size:13px; }
  th, td { text-align:left; padding:7px 10px; border-bottom:1px solid var(--border); }
  pre { background:var(--code-bg); color:var(--code); padding:12px; border-radius:6px; overflow-x:auto; font-size:12px; line-height:1.5; }
  code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
  @media (max-width: 780px) { body { flex-direction:column; } aside { width:100%; height:auto; position:static; border-right:none; border-bottom:1px solid var(--border); } main { padding:18px; } }
</style>
</head>
<body>
  <aside>
    <h1>${safeTitle}</h1>
    <div class="meta">${collection.endpoints.length} endpoints · Generated ${escapeHtml(generatedAt)}</div>
    <ul>${navItems.join('')}</ul>
  </aside>
  <main>
    <header style="margin-bottom:24px;">
      <h1 style="margin:0 0 8px;">${safeTitle}</h1>
      ${safeDesc ? `<p class="ep-desc">${safeDesc}</p>` : ''}
    </header>
    ${sections.join('\n')}
  </main>
</body>
</html>
`;
}

export function exportCollectionAsTsSdk(
  collection: ApiCollection,
  extraSecretValues: readonly string[] = [],
): string {
  const clientPascal = toPascalIdentifier(collection.name || 'Api', 'Api');
  const lines: string[] = [
    `/* Auto-generated TypeScript Fetch SDK for ${redactSecretsInString(collection.name || 'API Collection', extraSecretValues).replace(/\*\//gu, '* /')} */`,
    '/* Zero dependencies — works in Node 18+, Deno, Bun, and modern browsers. */',
    '',
    'export interface ApiClientConfig {',
    '  baseUrl: string;',
    '  headers?: Record<string, string>;',
    '  fetchImpl?: typeof fetch;',
    '}',
    '',
    'export interface ApiCallOptions {',
    '  pathParams?: Record<string, string | number>;',
    '  query?: Record<string, string | number | boolean | undefined>;',
    '  headers?: Record<string, string>;',
    '  body?: unknown;',
    '  signal?: AbortSignal;',
    '}',
    '',
  ];

  // Emit reusable Data Models if present (ApiDataModel[] array; fallback for legacy record shapes)
  const usedTypes = new Set<string>(['ApiClientConfig', 'ApiCallOptions']);
  if (Array.isArray(collection.schemas)) {
    for (const model of collection.schemas) {
      if (!model || typeof model.name !== 'string' || !model.name.trim()) continue;
      let typeName = toPascalIdentifier(model.name, 'Model');
      let suffix = 2;
      while (usedTypes.has(typeName)) {
        typeName = `${toPascalIdentifier(model.name, 'Model')}${suffix}`;
        suffix += 1;
      }
      usedTypes.add(typeName);
      lines.push(`export type ${typeName} = ${schemaToTsType(model.schema)};`, '');
    }
  } else if (collection.schemas && typeof collection.schemas === 'object') {
    for (const [schemaName, schemaObj] of Object.entries(
      collection.schemas as Record<string, unknown>,
    )) {
      let typeName = toPascalIdentifier(schemaName, 'Model');
      let suffix = 2;
      while (usedTypes.has(typeName)) {
        typeName = `${toPascalIdentifier(schemaName, 'Model')}${suffix}`;
        suffix += 1;
      }
      usedTypes.add(typeName);
      lines.push(`export type ${typeName} = ${schemaToTsType(schemaObj)};`, '');
    }
  }

  const usedMethods = new Set<string>();
  const methodBlocks: string[] = [];

  for (const ep of collection.endpoints) {
    const epSecrets = [...collectEndpointSecrets(ep), ...extraSecretValues];
    const safeUrl = redactSecretsInString(redactEndpointUrl(ep), epSecrets);
    let pathTemplate = safeUrl;
    try {
      if (/^https?:\/\//iu.test(safeUrl)) {
        pathTemplate = (new URL(safeUrl).pathname || '/')
          .replace(/%7B/giu, '{')
          .replace(/%7D/giu, '}');
      }
    } catch {
      pathTemplate =
        safeUrl.replace(/^\{\{\s*[a-zA-Z0-9_$.-]+\s*\}\}/u, '').split(/[?#]/u)[0] || '/';
    }
    if (!pathTemplate.startsWith('/')) pathTemplate = `/${pathTemplate}`;

    const baseFnName = toCamelIdentifier(
      `${ep.method.toLowerCase()} ${ep.name || pathTemplate}`,
      'request',
    );
    let fnName = baseFnName;
    let idx = 2;
    while (usedMethods.has(fnName)) {
      fnName = `${baseFnName}${idx}`;
      idx += 1;
    }
    usedMethods.add(fnName);

    const respType = ep.responseSchema ? schemaToTsType(ep.responseSchema) : 'unknown';
    const safeDocName = redactSecretsInString(ep.name || pathTemplate, epSecrets).replace(
      /\*\//gu,
      '* /',
    );

    methodBlocks.push(
      `    /** ${ep.method} ${safeDocName} */`,
      `    async ${fnName}(options: ApiCallOptions = {}): Promise<${respType}> {`,
      `      return request<${respType}>(${JSON.stringify(ep.method)}, ${JSON.stringify(pathTemplate)}, options);`,
      '    },',
    );
  }

  lines.push(
    `export function create${clientPascal}Client(config: ApiClientConfig) {`,
    '  const fetchFn = config.fetchImpl ?? fetch;',
    '  const base = config.baseUrl.replace(/\/+$/u, "");',
    '',
    '  async function request<T>(method: string, pathTpl: string, options: ApiCallOptions = {}): Promise<T> {',
    '    let resolvedPath = pathTpl;',
    '    if (options.pathParams) {',
    '      for (const [k, v] of Object.entries(options.pathParams)) {',
    '        const encoded = encodeURIComponent(String(v));',
    '        const escapedKey = k.replace(/[.*+?^${}()|[\\]\\\\]/gu, "\\\\$&");',
    '        resolvedPath = resolvedPath.replaceAll(`{${k}}`, encoded).replace(new RegExp(`:${escapedKey}(?=/|$)`, "gu"), encoded);',
    '      }',
    '    }',
    '    const url = new URL(`${base}${resolvedPath}`);',
    '    if (options.query) {',
    '      for (const [k, v] of Object.entries(options.query)) {',
    '        if (v !== undefined) url.searchParams.set(k, String(v));',
    '      }',
    '    }',
    '    const headers: Record<string, string> = { ...(config.headers ?? {}), ...(options.headers ?? {}) };',
    '    let body: string | undefined;',
    '    if (options.body !== undefined && method !== "GET" && method !== "HEAD") {',
    '      if (!Object.keys(headers).some((k) => k.toLowerCase() === "content-type")) {',
    '        headers["Content-Type"] = "application/json";',
    '      }',
    '      body = typeof options.body === "string" ? options.body : JSON.stringify(options.body);',
    '    }',
    '    const res = await fetchFn(url.toString(), { method, headers, body, signal: options.signal });',
    '    if (!res.ok) {',
    '      throw new Error(`HTTP ${res.status} ${res.statusText}`);',
    '    }',
    '    const ct = res.headers.get("content-type") ?? "";',
    '    return (ct.includes("application/json") ? await res.json() : await res.text()) as T;',
    '  }',
    '',
    '  return {',
    ...methodBlocks,
    '  };',
    '}',
    '',
  );

  return lines.join('\n');
}
