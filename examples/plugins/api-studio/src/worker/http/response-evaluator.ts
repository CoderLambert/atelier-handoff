/**
 * @file 提供 HTTP 响应体解析、环境变量后置提取、断言评估与 OpenAPI 契约校验。
 * @implementation 按二进制/文本上限读取响应体，执行 JSONPath 提取（区分 Secret 与普通变量）、断言以及 Schema 校验并构造 HttpResponseRecord。
 * @updated 2026-12-27T05:25:00-06:00
 */
import { runAssertions, runExtractions } from '../../shared/jsonpath.js';
import { buildRedactedActualRequest } from '../../shared/redaction.js';
import { validateResponseAgainstSchema } from '../../shared/schema-engine.js';
import {
  MAX_BINARY_RESPONSE_BYTES,
  MAX_RESPONSE_BYTES,
  type ApiEndpoint,
  type ApiEnvironment,
  type HttpMethod,
  type HttpResponseRecord,
  type PreProcessorResult,
} from '../../shared/types.js';
import {
  isBinaryContentType,
  parseContentDispositionFileName,
  readBodyCapped,
  resolveTargetResponseSchema,
  type SecretResolver,
} from './response-codec.js';

export interface EvaluateHttpResponseParams {
  res: Response;
  endpoint: ApiEndpoint;
  environment: ApiEnvironment | null;
  secrets: SecretResolver;
  schemaRootDoc?: Record<string, unknown>;
  durationMs: number;
  timestamp: string;
  safeResolvedUrl: string;
  redactedCurl: string;
  lastOutboundMethod: HttpMethod;
  lastOutboundUrl: string;
  lastOutboundHeaders: Record<string, string>;
  lastOutboundBody: string | undefined;
  secretValues: string[];
  preProcessorResults: PreProcessorResult[];
  onNonSecretExtracted?: (envId: string, key: string, value: string) => void;
}

export interface EvaluateHttpResponseResult {
  responseRecord: HttpResponseRecord;
  extractedNonSecrets: Array<{ key: string; value: string }>;
  extractedSecrets: string[];
}

export async function evaluateHttpResponse(
  params: EvaluateHttpResponseParams,
): Promise<EvaluateHttpResponseResult> {
  const {
    res,
    endpoint,
    environment,
    secrets,
    schemaRootDoc,
    durationMs,
    timestamp,
    safeResolvedUrl,
    redactedCurl,
    lastOutboundMethod,
    lastOutboundUrl,
    lastOutboundHeaders,
    lastOutboundBody,
    secretValues,
    preProcessorResults,
    onNonSecretExtracted,
  } = params;

  const responseHeaders: Record<string, string> = {};
  res.headers.forEach((value, key) => {
    responseHeaders[key] = value;
  });
  const contentType = responseHeaders['content-type'] ?? '';
  const contentDisposition = responseHeaders['content-disposition'] ?? '';
  const isBinary = isBinaryContentType(contentType, contentDisposition);
  const fileName = parseContentDispositionFileName(contentDisposition);
  const bodyCap = isBinary ? MAX_BINARY_RESPONSE_BYTES : MAX_RESPONSE_BYTES;
  const {
    text: rawText,
    bytes: rawBytes,
    sizeBytes,
    truncated,
  } = await readBodyCapped(res, bodyCap, isBinary);
  const rawBody = isBinary
    ? `[Binary response: ${contentType || 'application/octet-stream'}, ${sizeBytes} B${truncated ? ', truncated' : ''}]`
    : rawText;
  const bodyBase64 = isBinary ? rawBytes.toString('base64') : undefined;

  let parsedJson: unknown = undefined;
  let hasJson = false;
  if (
    rawBody.trim().startsWith('{') ||
    rawBody.trim().startsWith('[') ||
    contentType.includes('json')
  ) {
    try {
      parsedJson = JSON.parse(rawBody);
      hasJson = true;
    } catch {
      hasJson = false;
    }
  }

  // Post-response extractions (auto-write to active environment / credentials)
  const evaluatedExtractions = runExtractions(endpoint.extractions, {
    status: res.status,
    headers: responseHeaders,
    parsedJson,
    hasJson,
  });

  const extractedNonSecrets: Array<{ key: string; value: string }> = [];
  const extractedSecrets: string[] = [];

  if (environment) {
    for (const item of evaluatedExtractions) {
      if (!item.result.ok || item.rawValue === undefined) continue;
      if (item.result.secret) {
        await secrets.setEnvSecret(environment.id, item.result.targetVar, item.rawValue);
        extractedSecrets.push(item.result.targetVar);
        secretValues.push(item.rawValue);
      } else {
        onNonSecretExtracted?.(environment.id, item.result.targetVar, item.rawValue);
        extractedNonSecrets.push({ key: item.result.targetVar, value: item.rawValue });
      }
    }
  }

  // Assertions & OpenAPI response contract validation
  const assertions = runAssertions(endpoint.assertions, {
    status: res.status,
    durationMs,
    parsedJson,
    hasJson,
  });

  const validationTarget =
    endpoint.validationEnabled === false ? null : resolveTargetResponseSchema(endpoint, res.status);
  const schemaValidation = validationTarget
    ? hasJson
      ? {
          ...validateResponseAgainstSchema(parsedJson, validationTarget.schema, schemaRootDoc, {
            strictAdditionalProperties: Boolean(endpoint.settings?.strictAdditionalProperties),
          }),
          ...(validationTarget.statusCode ? { statusCode: validationTarget.statusCode } : {}),
        }
      : {
          checked: true,
          valid: false,
          ...(validationTarget.statusCode ? { statusCode: validationTarget.statusCode } : {}),
          violations: [
            {
              path: '$',
              kind: 'type-mismatch' as const,
              expected: 'JSON',
              actual: contentType || 'text',
              message: 'Response body is not valid JSON matching the OpenAPI response schema.',
            },
          ],
          checkedAt: new Date().toISOString(),
        }
    : undefined;

  const actualRequest = buildRedactedActualRequest({
    method: lastOutboundMethod,
    url: lastOutboundUrl,
    headers: lastOutboundHeaders,
    body: lastOutboundBody,
    secretValues,
  });

  const responseRecord: HttpResponseRecord = {
    status: res.status,
    statusText: res.statusText || '',
    ok: res.ok,
    durationMs,
    sizeBytes,
    truncated,
    headers: responseHeaders,
    body: rawBody,
    contentType,
    ...(isBinary ? { isBinary: true, bodyBase64 } : {}),
    ...(fileName ? { fileName } : {}),
    assertions,
    extractions: evaluatedExtractions.map((e) => e.result),
    schemaValidation,
    resolvedUrl: safeResolvedUrl,
    redactedCurl,
    actualRequest,
    ...(preProcessorResults.length > 0 ? { preProcessorResults } : {}),
    timestamp,
  };

  return { responseRecord, extractedNonSecrets, extractedSecrets };
}
