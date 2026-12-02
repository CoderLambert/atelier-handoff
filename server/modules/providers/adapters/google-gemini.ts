/**
 * @file 提供 Google Gemini 协议的独立 AI SDK 适配器。
 * @implementation 封装 @ai-sdk/google 实例化、v1beta 地址归一化、Gemini JSON Schema 清洗、thinkingConfig 参数映射及 thoughtSignature 缓存与冷恢复兜底，与其他厂商完全解耦。
 * @updated 2026-12-01T19:20:00-08:00
 */
import { createGoogleGenerativeAI, type GoogleGenerativeAIProvider } from '@ai-sdk/google';
import type { JSONSchema7, LanguageModel, ProviderMetadata } from 'ai';
import type { ResolvedModelTarget } from '../resolver.js';
import { LlmError } from '../transport-types.js';
import type {
  BridgeAdapterRequestContext,
  BridgeAdapterSessionState,
  BridgeRequestOverrides,
  ProviderAdapter,
} from './types.js';

export const SKIP_THOUGHT_SIGNATURE_VALIDATOR = 'skip_thought_signature_validator';

const GEMINI_UNSUPPORTED_SCHEMA_KEYS = new Set([
  '$schema',
  '$id',
  '$defs',
  '$ref',
  '$comment',
  'definitions',
  'additionalProperties',
  'patternProperties',
  'propertyNames',
  'default',
  'examples',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'minProperties',
  'maxProperties',
  'uniqueItems',
  'contentEncoding',
  'contentMediaType',
  'readOnly',
  'writeOnly',
  'deprecated',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function normalizeBaseUrl(rawUrl: string): string | undefined {
  try {
    const parsed = new URL(rawUrl);
    if (
      !['http:', 'https:'].includes(parsed.protocol) ||
      parsed.username ||
      parsed.password ||
      parsed.search ||
      parsed.hash
    ) {
      return undefined;
    }
    return parsed.href.replace(/\/+$/u, '');
  } catch {
    return undefined;
  }
}

export function normalizeGoogleBaseUrl(rawUrl: string): string | undefined {
  const normalized = normalizeBaseUrl(rawUrl);
  if (!normalized) return undefined;
  const parsed = new URL(normalized);
  const trimmedPath = parsed.pathname.replace(/\/+$/u, '');
  if (!trimmedPath || trimmedPath === '/') {
    parsed.pathname = '/v1beta';
  } else if (!/\/v1(?:beta|alpha)?$/u.test(trimmedPath)) {
    parsed.pathname = `${trimmedPath}/v1beta`;
  }
  return parsed.href.replace(/\/+$/u, '');
}

export function createGoogleProvider(target: ResolvedModelTarget): GoogleGenerativeAIProvider {
  const baseURL = normalizeGoogleBaseUrl(target.baseUrl);
  if (!baseURL) {
    throw new LlmError('invalid-endpoint', 'Google Gemini 网关地址无效。');
  }
  return createGoogleGenerativeAI({
    baseURL,
    apiKey: target.authScheme === 'none' ? '' : target.token || 'unused',
  });
}

function sanitizeSchemaNodeForGemini(node: unknown): unknown {
  if (Array.isArray(node)) {
    return node.map((item) => sanitizeSchemaNodeForGemini(item));
  }
  if (!node || typeof node !== 'object') {
    return node;
  }
  const record = node as Record<string, unknown>;
  const cleaned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    if (GEMINI_UNSUPPORTED_SCHEMA_KEYS.has(key)) continue;
    if (key === 'const') {
      cleaned.enum = [value];
      continue;
    }
    if (key === 'type' && Array.isArray(value)) {
      const nonNull = value.filter(
        (item): item is string => typeof item === 'string' && item !== 'null',
      );
      cleaned.type = nonNull[0] ?? 'string';
      if (value.includes('null')) cleaned.nullable = true;
      continue;
    }
    if (key === 'properties' && value && typeof value === 'object' && !Array.isArray(value)) {
      const props: Record<string, unknown> = {};
      for (const [propName, propSchema] of Object.entries(value as Record<string, unknown>)) {
        props[propName] = sanitizeSchemaNodeForGemini(propSchema);
      }
      cleaned.properties = props;
      continue;
    }
    cleaned[key] = sanitizeSchemaNodeForGemini(value);
  }
  if (cleaned.type === 'object' && cleaned.properties === undefined) {
    cleaned.properties = {};
  }
  return cleaned;
}

export function sanitizeJsonSchemaForGemini(schema: unknown): JSONSchema7 {
  const base =
    schema && typeof schema === 'object' && !Array.isArray(schema)
      ? (sanitizeSchemaNodeForGemini(schema) as Record<string, unknown>)
      : {};
  if (base.type === undefined) {
    base.type = 'object';
  }
  if (base.type === 'object' && base.properties === undefined) {
    base.properties = {};
  }
  return base as JSONSchema7;
}

function extractThoughtSignature(metadata: ProviderMetadata | undefined): string | undefined {
  const googleMeta = metadata?.google;
  if (
    isRecord(googleMeta) &&
    typeof googleMeta.thoughtSignature === 'string' &&
    googleMeta.thoughtSignature
  ) {
    return googleMeta.thoughtSignature;
  }
  return undefined;
}

export const googleGeminiAdapter: ProviderAdapter = {
  protocol: 'google-gemini',

  createModel(target: ResolvedModelTarget, overrideModelId?: string): LanguageModel {
    const modelId = overrideModelId || target.upstreamModelId;
    return createGoogleProvider(target)(modelId);
  },

  normalizeToolSchema(schema: unknown): JSONSchema7 {
    return sanitizeJsonSchemaForGemini(schema);
  },

  buildBridgeRequestOverrides({ rawBody }: BridgeAdapterRequestContext): BridgeRequestOverrides {
    const thinking = isRecord(rawBody.thinking) ? rawBody.thinking : undefined;
    if (thinking?.type !== 'enabled') {
      return {};
    }
    const budget =
      typeof thinking.budget_tokens === 'number' && Number.isFinite(thinking.budget_tokens)
        ? Math.max(0, Math.floor(thinking.budget_tokens))
        : undefined;
    return {
      providerOptions: {
        google: {
          thinkingConfig: {
            includeThoughts: true,
            ...(budget !== undefined ? { thinkingBudget: budget } : {}),
          },
        },
      },
    };
  },

  createBridgeSessionState(legacyCache?: ReadonlyMap<string, string>): BridgeAdapterSessionState {
    const cache = new Map<string, string>(legacyCache ?? []);
    return {
      decorateAssistantReasoningPart(block: Record<string, unknown>) {
        const sig =
          typeof block.signature === 'string' && block.signature ? block.signature : undefined;
        return sig ? { google: { thoughtSignature: sig } } : undefined;
      },
      decorateAssistantToolCallPart(toolCallId: string) {
        const thoughtSignature = cache.get(toolCallId) ?? SKIP_THOUGHT_SIGNATURE_VALIDATOR;
        return { google: { thoughtSignature } };
      },
      extractReasoningSignature(metadata: ProviderMetadata | undefined) {
        return extractThoughtSignature(metadata);
      },
      observeToolMetadata(toolCallId: string, metadata: ProviderMetadata | undefined) {
        const sig = extractThoughtSignature(metadata);
        if (sig) cache.set(toolCallId, sig);
      },
    };
  },
};
