/**
 * @file 提供 HTTP 请求体构建与上传体积上限校验逻辑。
 * @implementation 支持 JSON、GraphQL、text/raw、x-www-form-urlencoded、multipart/form-data 与二进制请求体构造，并生成脱敏摘要用于实际请求追踪。
 * @updated 2026-12-27T05:25:00-06:00
 */
import { buildGraphqlRequestPayload } from '../../shared/graphql.js';
import {
  REDACTED_VALUE,
  isSensitiveBodyKey,
  redactSecretsInString,
} from '../../shared/redaction.js';
import { MAX_UPLOAD_FILE_BYTES, type ApiEndpoint } from '../../shared/types.js';

export interface BuildHttpRequestBodyParams {
  endpoint: ApiEndpoint;
  headers: Record<string, string>;
  secretValues: string[];
  resolveStr: (input: string) => string;
}

export type BuildHttpRequestBodyResult =
  | {
      ok: true;
      bodyPayload: BodyInit | undefined;
      outboundBodySummary: string | undefined;
    }
  | {
      ok: false;
      error: string;
    };

export function buildHttpRequestBody(
  params: BuildHttpRequestBodyParams,
): BuildHttpRequestBodyResult {
  const { endpoint, headers, secretValues, resolveStr } = params;
  let bodyPayload: BodyInit | undefined;
  let outboundBodySummary: string | undefined;

  if (endpoint.method === 'GET' || endpoint.method === 'HEAD') {
    return { ok: true, bodyPayload, outboundBodySummary };
  }

  const hasContentType = Object.keys(headers).some((k) => k.toLowerCase() === 'content-type');

  if (endpoint.body.mode === 'graphql') {
    if (!hasContentType) headers['Content-Type'] = 'application/json';
    const built = buildGraphqlRequestPayload(
      endpoint.body.graphql,
      endpoint.body.content,
      resolveStr,
    );
    if (!built.ok) {
      return { ok: false, error: built.error };
    }
    bodyPayload = built.json;
    outboundBodySummary = built.json;
  } else if (endpoint.body.mode === 'json') {
    if (!hasContentType) headers['Content-Type'] = 'application/json';
    bodyPayload = resolveStr(endpoint.body.content);
    outboundBodySummary = bodyPayload;
  } else if (endpoint.body.mode === 'text' || endpoint.body.mode === 'raw') {
    if (!hasContentType && endpoint.body.contentType) {
      headers['Content-Type'] = endpoint.body.contentType;
    }
    bodyPayload = resolveStr(endpoint.body.content);
    outboundBodySummary = bodyPayload;
  } else if (endpoint.body.mode === 'form-urlencoded') {
    if (!hasContentType) headers['Content-Type'] = 'application/x-www-form-urlencoded';
    const usp = new URLSearchParams();
    for (const row of endpoint.body.formRows ?? []) {
      if (!row.enabled || !row.key.trim()) continue;
      usp.append(resolveStr(row.key.trim()), resolveStr(row.value));
    }
    bodyPayload = usp.toString();
    outboundBodySummary = bodyPayload;
  } else if (endpoint.body.mode === 'form-data') {
    // Let fetch auto-generate the multipart boundary header
    for (const k of Object.keys(headers)) {
      if (k.toLowerCase() === 'content-type') delete headers[k];
    }
    const fd = new FormData();
    const summaryLines: string[] = [];
    let totalUploadBytes = 0;
    for (const row of endpoint.body.formDataRows ?? []) {
      if (!row.enabled || !row.key.trim()) continue;
      const fieldKey = resolveStr(row.key.trim());
      if (row.fieldType === 'file') {
        if (!row.base64Data) continue;
        const bytes = Buffer.from(row.base64Data, 'base64');
        totalUploadBytes += bytes.byteLength;
        if (totalUploadBytes > MAX_UPLOAD_FILE_BYTES) {
          return {
            ok: false,
            error: `Multipart upload exceeded the ${Math.round(MAX_UPLOAD_FILE_BYTES / (1024 * 1024))} MB limit.`,
          };
        }
        const mime = row.mimeType || 'application/octet-stream';
        const fname = row.fileName || 'file.bin';
        fd.append(fieldKey, new Blob([bytes], { type: mime }), fname);
        summaryLines.push(`${fieldKey}: @${fname} (${mime}, ${bytes.byteLength} B)`);
      } else {
        const val = resolveStr(row.value);
        fd.append(fieldKey, val);
        const safeVal = isSensitiveBodyKey(fieldKey)
          ? REDACTED_VALUE
          : redactSecretsInString(val, secretValues);
        summaryLines.push(`${fieldKey}: ${safeVal}`);
      }
    }
    bodyPayload = fd;
    outboundBodySummary =
      summaryLines.length > 0
        ? `[multipart/form-data]\n${summaryLines.join('\n')}`
        : '[multipart/form-data (empty)]';
  } else if (endpoint.body.mode === 'binary' && endpoint.body.binary?.base64Data) {
    const bytes = Buffer.from(endpoint.body.binary.base64Data, 'base64');
    if (bytes.byteLength > MAX_UPLOAD_FILE_BYTES) {
      return {
        ok: false,
        error: `Binary upload exceeded the ${Math.round(MAX_UPLOAD_FILE_BYTES / (1024 * 1024))} MB limit.`,
      };
    }
    const mime = endpoint.body.binary.mimeType || 'application/octet-stream';
    if (!hasContentType) headers['Content-Type'] = mime;
    bodyPayload = new Uint8Array(bytes);
    outboundBodySummary = `[binary: ${endpoint.body.binary.fileName || 'file.bin'}, ${mime}, ${bytes.byteLength} B]`;
  }

  return { ok: true, bodyPayload, outboundBodySummary };
}
