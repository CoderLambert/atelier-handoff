/**
 * @file 提供 API Studio Ask AI 单接口故障诊断与集合批量失败排查提示词构造器。
 * @implementation 输出前经脱敏响应与请求体截断处理，支持中英文双语模板。
 * @updated 2026-12-29T23:25:00-08:00
 */
import {
  REDACTED_VALUE,
  type ApiEndpoint,
  type CollectionRunSummary,
  type HttpResponseRecord,
} from '../types.js';
import { buildRedactedGraphqlPayload } from '../graphql.js';
import { redactBodyContent, redactExecutionResponse } from './actual-request.js';
import { isSensitiveBodyKey, redactSecretsInString, redactUrl } from './core.js';

export function buildAskAiDiagnosticPrompt(input: {
  endpoint: ApiEndpoint;
  response: HttpResponseRecord;
  secretValues?: readonly string[];
  locale?: 'zh' | 'en';
}): string {
  const isEn = input.locale === 'en';
  const secrets = input.secretValues ?? [];
  const safeResp = redactExecutionResponse(input.response, secrets);
  const safeUrl = redactUrl(safeResp.resolvedUrl || input.endpoint.url, secrets);
  const safeHeaders = safeResp.headers;
  const safeBody = safeResp.body.slice(0, 4000);
  const safeReqBody = (
    input.endpoint.body.mode === 'graphql'
      ? buildRedactedGraphqlPayload(
          input.endpoint.body.graphql,
          input.endpoint.body.content,
          secrets,
        )
      : input.endpoint.body.mode === 'form-data'
        ? (input.endpoint.body.formDataRows ?? [])
            .filter((r) => r.enabled && r.key.trim())
            .map((r) =>
              r.fieldType === 'file'
                ? `${r.key}=@${r.fileName || 'file.bin'} (${r.mimeType || 'application/octet-stream'}, ${r.sizeBytes ?? 0}B)`
                : `${r.key}=${isSensitiveBodyKey(r.key) ? REDACTED_VALUE : redactSecretsInString(r.value, secrets)}`,
            )
            .join('\n')
        : input.endpoint.body.mode === 'binary'
          ? `[binary: ${input.endpoint.body.binary?.fileName || 'file.bin'}, ${input.endpoint.body.binary?.mimeType || 'application/octet-stream'}, ${input.endpoint.body.binary?.sizeBytes ?? 0}B]`
          : redactBodyContent(
              input.endpoint.body.content || '',
              input.endpoint.body.mode === 'form-urlencoded'
                ? 'application/x-www-form-urlencoded'
                : input.endpoint.body.contentType,
              secrets,
            )
  ).slice(0, 2000);

  const lines: string[] = [
    isEn
      ? `Please help diagnose the following API request issue (sensitive credentials redacted as ${REDACTED_VALUE}):`
      : `请帮我排查以下 API 请求异常（敏感凭据已自动脱敏为 ${REDACTED_VALUE}）：`,
    '',
    `- **${isEn ? 'Endpoint' : '接口'}**: \`${input.endpoint.method} ${safeUrl}\`${input.endpoint.name ? ` (${input.endpoint.name})` : ''}`,
    `- **${isEn ? 'Status' : '状态'}**: ${safeResp.status !== null ? `HTTP ${safeResp.status} ${safeResp.statusText}` : 'Network / Execution Error'} · ${safeResp.durationMs}ms`,
  ];

  if (safeResp.error) {
    lines.push(`- **${isEn ? 'Error' : '错误'}**: ${safeResp.error}`);
  }

  const failedAssertions = safeResp.assertions.filter((a) => !a.passed);
  if (failedAssertions.length > 0) {
    lines.push('', isEn ? '### Failed Assertions' : '### 失败断言');
    for (const a of failedAssertions) {
      lines.push(
        `- [${a.type}] ${a.message} (expected: \`${a.expected}\`, actual: \`${a.actual}\`)`,
      );
    }
  }

  if (safeResp.schemaValidation && !safeResp.schemaValidation.valid) {
    lines.push('', isEn ? '### OpenAPI Schema Violations' : '### OpenAPI 响应契约不符');
    for (const v of safeResp.schemaValidation.violations.slice(0, 20)) {
      lines.push(`- \`${v.path}\` (${v.kind}): ${v.message}`);
    }
  }

  if (safeReqBody) {
    lines.push(
      '',
      isEn ? '### Request Body (Redacted)' : '### 请求体（脱敏）',
      '```json',
      safeReqBody,
      '```',
    );
  }

  const headerLines = Object.entries(safeHeaders)
    .slice(0, 15)
    .map(([k, v]) => `${k}: ${v}`);
  if (headerLines.length > 0) {
    lines.push(
      '',
      isEn ? '### Response Headers (Redacted)' : '### 响应头（脱敏）',
      '```',
      headerLines.join('\n'),
      '```',
    );
  }

  if (safeBody) {
    lines.push(
      '',
      isEn ? '### Response Body (Redacted Excerpt)' : '### 响应体（脱敏截取）',
      '```',
      safeBody,
      '```',
    );
  }

  lines.push(
    '',
    isEn
      ? 'Please locate the root cause in this project codebase and suggest a fix.'
      : '请结合当前项目代码定位根因并给出修复建议。',
  );
  return lines.join('\n');
}

export function buildCollectionFailurePrompt(
  summary: CollectionRunSummary,
  locale: 'zh' | 'en' = 'zh',
): string {
  const isEn = locale === 'en';
  const failedItems = summary.items.filter((i) => !i.passed);
  const lines: string[] = [
    isEn
      ? `Please help diagnose the failed API Studio collection run (Collection: ${summary.collectionName}${summary.folderName ? ` / ${summary.folderName}` : ''}, ${summary.passed}/${summary.total} passed):`
      : `请帮我排查 API Studio 批量运行失败的接口（集合：${summary.collectionName}${summary.folderName ? ` / ${summary.folderName}` : ''}，共 ${summary.passed}/${summary.total} 通过）：`,
    '',
  ];
  for (const item of failedItems.slice(0, 20)) {
    lines.push(
      `- **${item.method} ${item.url}** (${item.endpointName}) → ${item.status !== null ? `HTTP ${item.status}` : 'Error'} · ${item.durationMs}ms${item.error ? ` · ${item.error}` : ''}`,
    );
    for (const a of item.failedAssertions.slice(0, 5)) {
      lines.push(`  - ${isEn ? 'Assertion failed' : '断言失败'}: ${a.message}`);
    }
    if (item.schemaViolations?.length) {
      for (const v of item.schemaViolations.slice(0, 5)) {
        lines.push(`  - ${isEn ? 'Schema mismatch' : '契约不符'}: \`${v.path}\` ${v.message}`);
      }
    }
  }
  lines.push(
    '',
    isEn
      ? 'Please analyze the likely root causes in the backend routes or schemas.'
      : '请分析可能原因并定位到项目后端路由或数据模型代码。',
  );
  return lines.join('\n');
}
