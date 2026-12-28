/**
 * @file 提供 HTTP 请求执行前的声明式前置操作（Pre-processors）执行器。
 * @implementation 支持 setVar（含 Secret 自动提升与写入凭据库）、wait（受总时间预算约束）及 runEndpoint（最大递归深度 1、防自引用与 CookieJar/变量传递）。
 * @updated 2026-12-28T12:52:00-08:00
 */
import { isSensitiveEnvKey, redactSecretsInString } from '../../shared/redaction.js';
import type {
  ApiCollection,
  ApiEndpoint,
  ApiEnvironment,
  CookieJarEntry,
  PreProcessorResult,
} from '../../shared/types.js';
import type { DnsLookupFn } from '../safe-http.js';
import type {
  ExecuteHttpRequestOptions,
  ExecuteHttpRequestResult,
  SecretResolver,
} from './response-codec.js';

export interface RunPreProcessorsParams {
  endpoint: ApiEndpoint;
  collection: ApiCollection | null;
  environment: ApiEnvironment | null;
  secrets: SecretResolver;
  variables: Record<string, string>;
  secretKeys: Set<string>;
  secretValues: string[];
  workingJar: CookieJarEntry[];
  timeoutMs: number;
  allowLongTimeout: boolean;
  blockCloudMetadata: boolean;
  preProcessorDepth: number;
  fetchImpl: typeof fetch;
  dnsLookup?: DnsLookupFn;
  resolveStr: (input: string) => string;
  resolveEndpointById?: (endpointId: string) => ApiEndpoint | null;
  onNonSecretExtracted?: (envId: string, key: string, value: string) => void;
  executeSubRequest: (options: ExecuteHttpRequestOptions) => Promise<ExecuteHttpRequestResult>;
}

export interface RunPreProcessorsResult {
  preProcessorResults: PreProcessorResult[];
  preExtractedNonSecrets: Array<{ key: string; value: string }>;
  preExtractedSecrets: string[];
  workingJar: CookieJarEntry[];
}

export async function runPreProcessors(
  params: RunPreProcessorsParams,
): Promise<RunPreProcessorsResult> {
  const {
    endpoint,
    collection,
    environment,
    secrets,
    variables,
    secretKeys,
    secretValues,
    timeoutMs,
    allowLongTimeout,
    blockCloudMetadata,
    preProcessorDepth,
    fetchImpl,
    dnsLookup,
    resolveStr,
    resolveEndpointById,
    onNonSecretExtracted,
    executeSubRequest,
  } = params;

  let workingJar = params.workingJar;
  const preExtractedNonSecrets: Array<{ key: string; value: string }> = [];
  const preExtractedSecrets: string[] = [];
  const preProcessorResults: PreProcessorResult[] = [];

  if (!Array.isArray(endpoint.preProcessors) || endpoint.preProcessors.length === 0) {
    return { preProcessorResults, preExtractedNonSecrets, preExtractedSecrets, workingJar };
  }

  const preBudgetMs = Math.min(timeoutMs, 8_000);
  const preStart = Date.now();
  const templateRefRe = /\{\{\s*([^}\s]+)\s*\}\}/gu;
  const valueReferencesSecret = (rawTemplate: string, resolved: string): boolean => {
    for (const match of rawTemplate.matchAll(templateRefRe)) {
      const refKey = match[1]?.trim();
      if (refKey && secretKeys.has(refKey)) return true;
    }
    if (resolved) {
      for (const sv of secretValues) {
        const trimmed = sv.trim();
        if (trimmed.length >= 4 && resolved.includes(trimmed)) return true;
      }
    }
    return false;
  };

  for (const step of endpoint.preProcessors) {
    if (!step.enabled) continue;
    const stepStart = Date.now();
    const remainingBudgetMs = preBudgetMs - (stepStart - preStart);
    if (step.type === 'setVar') {
      const varName = step.targetVar.trim();
      if (!varName) {
        preProcessorResults.push({
          stepId: step.id,
          type: 'setVar',
          ok: false,
          durationMs: 0,
          summary: 'Skipped empty variable name',
          error: 'Target variable name is empty.',
        });
        continue;
      }
      const resolvedVal = resolveStr(step.value);
      variables[varName] = resolvedVal;
      const mustTreatAsSecret =
        Boolean(step.secret) ||
        secretKeys.has(varName) ||
        isSensitiveEnvKey(varName) ||
        valueReferencesSecret(step.value, resolvedVal);
      if (mustTreatAsSecret) {
        secretKeys.add(varName);
        if (resolvedVal && !secretValues.includes(resolvedVal)) {
          secretValues.push(resolvedVal);
        }
        if (environment) {
          await secrets.setEnvSecret(environment.id, varName, resolvedVal);
          preExtractedSecrets.push(varName);
        }
        preProcessorResults.push({
          stepId: step.id,
          type: 'setVar',
          ok: true,
          durationMs: Math.max(0, Date.now() - stepStart),
          summary: `Set secret {{${varName}}}`,
        });
      } else {
        if (environment) {
          onNonSecretExtracted?.(environment.id, varName, resolvedVal);
          preExtractedNonSecrets.push({ key: varName, value: resolvedVal });
        }
        const safePreview = redactSecretsInString(resolvedVal, secretValues);
        preProcessorResults.push({
          stepId: step.id,
          type: 'setVar',
          ok: true,
          durationMs: Math.max(0, Date.now() - stepStart),
          summary: `Set {{${varName}}} = ${safePreview.slice(0, 60)}`,
        });
      }
    } else if (step.type === 'wait') {
      if (remainingBudgetMs <= 0) {
        preProcessorResults.push({
          stepId: step.id,
          type: 'wait',
          ok: false,
          durationMs: 0,
          summary: 'Skipped wait (pre-request time budget exhausted)',
          error: `Pre-request aggregate time budget (${preBudgetMs}ms) exhausted.`,
        });
        continue;
      }
      const requestedMs = Math.max(0, Math.min(5_000, Math.trunc(Number(step.delayMs) || 0)));
      const clampedMs = Math.min(requestedMs, remainingBudgetMs);
      if (clampedMs > 0) {
        await new Promise<void>((resolve) => {
          setTimeout(resolve, clampedMs);
        });
      }
      preProcessorResults.push({
        stepId: step.id,
        type: 'wait',
        ok: true,
        durationMs: Math.max(0, Date.now() - stepStart),
        summary: `Waited ${clampedMs}ms`,
      });
    } else if (step.type === 'runEndpoint') {
      if (remainingBudgetMs <= 0) {
        preProcessorResults.push({
          stepId: step.id,
          type: 'runEndpoint',
          ok: false,
          durationMs: 0,
          summary: 'Skipped prerequisite endpoint (pre-request time budget exhausted)',
          error: `Pre-request aggregate time budget (${preBudgetMs}ms) exhausted.`,
        });
        continue;
      }
      if (preProcessorDepth >= 1) {
        preProcessorResults.push({
          stepId: step.id,
          type: 'runEndpoint',
          ok: false,
          durationMs: 0,
          summary: 'Blocked nested pre-request endpoint (max depth 1)',
          error: 'Pre-request runEndpoint max recursion depth (1) reached.',
        });
        continue;
      }
      if (!step.endpointId || step.endpointId === endpoint.id) {
        preProcessorResults.push({
          stepId: step.id,
          type: 'runEndpoint',
          ok: false,
          durationMs: 0,
          summary: 'Blocked self-referential pre-request endpoint',
          error: 'Cannot invoke the same endpoint as its own pre-processor.',
        });
        continue;
      }
      const prereqEp = resolveEndpointById?.(step.endpointId) ?? null;
      if (!prereqEp) {
        preProcessorResults.push({
          stepId: step.id,
          type: 'runEndpoint',
          ok: false,
          durationMs: 0,
          summary: `Endpoint not found (${step.endpointId})`,
          error: `Prerequisite endpoint "${step.endpointId}" could not be found.`,
        });
        continue;
      }
      const subResult = await executeSubRequest({
        endpoint: prereqEp,
        collection,
        environment,
        secrets,
        cookieJar: workingJar,
        resolveEndpointById,
        preProcessorDepth: preProcessorDepth + 1,
        timeoutMs: Math.max(500, Math.min(timeoutMs, remainingBudgetMs)),
        allowLongTimeout,
        blockCloudMetadata,
        fetchImpl,
        dnsLookup,
        onNonSecretExtracted,
      });
      for (const sv of subResult.secretValues) {
        if (sv && !secretValues.includes(sv)) secretValues.push(sv);
      }
      if (subResult.updatedCookieJar) {
        workingJar = subResult.updatedCookieJar;
      }
      for (const item of subResult.extractedNonSecrets) {
        variables[item.key] = item.value;
        preExtractedNonSecrets.push(item);
      }
      for (const key of subResult.extractedSecrets) {
        secretKeys.add(key);
        preExtractedSecrets.push(key);
        if (environment) {
          const val = await secrets.getEnvSecret(environment.id, key);
          if (typeof val === 'string' && val.length > 0) {
            variables[key] = val;
            if (!secretValues.includes(val)) secretValues.push(val);
          }
        }
      }
      const subOk = subResult.response.ok;
      preProcessorResults.push({
        stepId: step.id,
        type: 'runEndpoint',
        ok: subOk,
        durationMs: Math.max(0, Date.now() - stepStart),
        summary: redactSecretsInString(
          `${prereqEp.method} ${prereqEp.name} → ${subResult.response.status ?? subResult.response.statusText}`,
          secretValues,
        ),
        ...(subResult.response.error
          ? { error: redactSecretsInString(subResult.response.error, secretValues) }
          : {}),
      });
    }
  }

  return { preProcessorResults, preExtractedNonSecrets, preExtractedSecrets, workingJar };
}
