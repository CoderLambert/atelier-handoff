/**
 * @file 定义模型目录发现与全局网关配置契约。
 * @implementation 共享推理强度、网关模型目录 Zod 校验架构、能力画像委托、多 ProviderEndpoint、上下文窗口溯源、模型发现来源标注、独立联网搜索配置及应用运行配置类型。
 * @updated 2026-12-29T00:40:00-08:00
 */
import { z } from 'zod';
import {
  contextWindowSources,
  reasoningEfforts,
  resolveModelProfile,
  type ReasoningEffort,
} from './model-profiles.js';
import {
  providerEndpointWireSchema,
  voiceSttConfigWireSchema,
  webSearchConfigWireSchema,
  type ProviderEndpoint,
  type VoiceSttConfig,
  type WebSearchConfig,
} from './providers.js';
import { voiceTtsConfigWireSchema, type VoiceTtsConfig } from './voice-tts.js';

export {
  autoCompactWindowForProfile,
  contextWindowSources,
  DEFAULT_AUTO_COMPACT_WINDOW,
  magpieModelPrefix,
  parseContextWindowSuffix,
  reasoningEfforts,
  resolvedContextWindowSchema,
  resolveEffectiveContextWindow,
  resolveModelProfile,
  stripModelRoutingPrefix,
  type ContextWindowSource,
  type InputModalities,
  type ModelProfile,
  type ModelVendor,
  type ReasoningEffort,
  type ResolvedContextWindow,
  type ThinkingControl,
  type ThinkingDefault,
  type ToolChoiceInThinking,
  type WebSearchProtocol,
} from './model-profiles.js';

export {
  ARK_PLAN_BASE_URL,
  ARK_PLAN_MODELS,
  DASHSCOPE_BASE_URL,
  findProviderCatalogEntryById,
  getProviderCatalogEntry,
  OLLAMA_BASE_URL,
  PROVIDER_CATALOG,
  resolveCatalogFallbackModels,
  resolveCatalogModelsDevIds,
  VOLCENGINE_BASE_URL,
  type ProviderCatalogCategory,
  type ProviderCatalogEntry,
  type ProviderHostRule,
  type ProviderPresetKey,
} from './catalog/index.js';

export {
  isLoopbackHostname,
  isSafeProviderEndpointUrl,
  parseProviderModelRef,
  providerAuthSchemes,
  providerDiscoveryModes,
  providerEndpointIdSchema,
  providerEndpointSchema,
  providerEndpointWireSchema,
  providerProtocols,
  webSearchConfigSchema,
  webSearchConfigWireSchema,
  webSearchProviders,
  webSearchTestResultSchema,
  voiceSttConfigSchema,
  voiceSttConfigWireSchema,
  voiceSttProtocols,
  voiceSttTestResultSchema,
  webSearchSecretProviders,
  type ProviderAuthScheme,
  type ProviderDiscoveryMode,
  type ProviderEndpoint,
  type ProviderProtocol,
  type WebSearchConfig,
  type WebSearchProvider,
  type VoiceSttConfig,
  type VoiceSttProtocol,
  type VoiceSttTestResult,
  type WebSearchSecretProvider,
} from './providers.js';

export {
  defaultVoiceTtsConfig,
  GEMINI_TTS_DEFAULT_BASE_URL,
  GEMINI_TTS_DEFAULT_MODEL,
  GEMINI_TTS_DEFAULT_VOICE,
  GEMINI_TTS_MODEL_PRESETS,
  GEMINI_TTS_VOICE_PRESETS,
  OPENAI_COMPATIBLE_TTS_DEFAULT_BASE_URL,
  OPENAI_COMPATIBLE_TTS_DEFAULT_MODEL,
  OPENAI_COMPATIBLE_TTS_DEFAULT_VOICE,
  OPENAI_COMPATIBLE_TTS_MODEL_PRESETS,
  OPENAI_COMPATIBLE_TTS_VOICE_PRESETS,
  VOICE_TTS_DEFAULT_AUTO_PLAY_MAX_CHARS,
  VOICE_TTS_MAX_SPEED,
  VOICE_TTS_MIN_SPEED,
  voiceTtsCodeBlockModes,
  voiceTtsConfigSchema,
  voiceTtsConfigWireSchema,
  voiceTtsDesignResultSchema,
  voiceTtsDiscoveryModelSchema,
  voiceTtsDiscoveryResultSchema,
  voiceTtsDiscoveryVoiceSchema,
  voiceTtsEngines,
  voiceTtsGatewayModes,
  voiceTtsPresetActionResultSchema,
  voiceTtsPresetAudioResultSchema,
  voiceTtsSynthesizeRequestSchema,
  voiceTtsTestResultSchema,
  VOLCENGINE_TTS_DEFAULT_VOICE,
  VOLCENGINE_TTS_MODEL_PRESETS,
  VOLCENGINE_TTS_PLAN_URL,
  VOLCENGINE_TTS_RESOURCE_ID,
  VOLCENGINE_TTS_STANDARD_URL,
  VOLCENGINE_TTS_VOICE_PRESETS,
  type VoiceTtsCodeBlockMode,
  type VoiceTtsConfig,
  type VoiceTtsDesignResult,
  type VoiceTtsDiscoveryModel,
  type VoiceTtsDiscoveryResult,
  type VoiceTtsDiscoveryVoice,
  type VoiceTtsEngine,
  type VoiceTtsGatewayMode,
  type VoiceTtsPresetActionResult,
  type VoiceTtsPresetAudioResult,
  type VoiceTtsSynthesizeRequest,
  type VoiceTtsTestResult,
  type VoiceTtsVoicePreset,
} from './voice-tts.js';

export const modelPricingTierSchema = z.object({
  inputPerMillionUsd: z.number().nonnegative(),
  outputPerMillionUsd: z.number().nonnegative(),
  cacheReadPerMillionUsd: z.number().nonnegative().optional(),
  cacheWritePerMillionUsd: z.number().nonnegative().optional(),
});

export const modelPricingSchema = modelPricingTierSchema.extend({
  contextOver200k: modelPricingTierSchema.optional(),
});

export type ModelPricingTier = z.infer<typeof modelPricingTierSchema>;
export type ModelPricing = z.infer<typeof modelPricingSchema>;

export const modelCapabilitiesSchema = z.object({
  imageInput: z.boolean().optional(),
  toolCalling: z.boolean().optional(),
  reasoning: z.boolean().optional(),
  streaming: z.boolean().optional(),
  contextWindow: z.number().int().positive().optional(),
  contextWindowSource: z.enum(contextWindowSources).optional(),
  maxOutputTokens: z.number().int().positive().optional(),
  thinkingDefault: z.enum(['enabled', 'disabled']).optional(),
  thinkingControl: z.enum(['toggleable', 'always-on', 'unsupported']).optional(),
  inputModalities: z
    .object({
      image: z.boolean().optional(),
      pdf: z.boolean().optional(),
      audio: z.boolean().optional(),
      video: z.boolean().optional(),
    })
    .optional(),
  toolChoiceInThinking: z.enum(['auto-only', 'full']).optional(),
  webSearch: z.enum(['anthropic', 'none']).optional(),
  pricing: modelPricingSchema.optional(),
});

export type ModelCapabilities = z.infer<typeof modelCapabilitiesSchema>;
export type ImageInputCapability = 'supported' | 'unsupported' | 'unknown';

export function defaultModelCapabilities(modelId: string): ModelCapabilities {
  const profile = resolveModelProfile(modelId);
  return {
    ...(profile.imageInput !== undefined ? { imageInput: profile.imageInput } : {}),
    ...(profile.toolCalling !== undefined ? { toolCalling: profile.toolCalling } : {}),
    ...(profile.reasoning !== undefined ? { reasoning: profile.reasoning } : {}),
    ...(profile.streaming !== undefined ? { streaming: profile.streaming } : {}),
    ...(profile.contextWindow !== undefined
      ? { contextWindow: profile.contextWindow, contextWindowSource: 'suffix' as const }
      : {}),
    ...(profile.maxOutputTokens !== undefined ? { maxOutputTokens: profile.maxOutputTokens } : {}),
    ...(profile.thinkingDefault !== undefined ? { thinkingDefault: profile.thinkingDefault } : {}),
    ...(profile.thinkingControl !== undefined ? { thinkingControl: profile.thinkingControl } : {}),
    ...(profile.inputModalities !== undefined ? { inputModalities: profile.inputModalities } : {}),
    ...(profile.toolChoiceInThinking !== undefined
      ? { toolChoiceInThinking: profile.toolChoiceInThinking }
      : {}),
    ...(profile.webSearch !== undefined ? { webSearch: profile.webSearch } : {}),
  };
}

export function resolveImageInputCapability(
  modelId: string,
  catalog?: Pick<GatewayModelCatalog, 'models'>,
): ImageInputCapability {
  const entry = catalog?.models.find((item) => item.id === modelId);
  const declared = entry?.capabilities?.imageInput;
  if (declared === true) return 'supported';
  if (declared === false) return 'unsupported';
  const inferred = defaultModelCapabilities(modelId).imageInput;
  if (inferred === true) return 'supported';
  if (inferred === false) return 'unsupported';
  return 'unknown';
}

export function modelSupportsImageInput(
  modelId: string,
  catalog?: Pick<GatewayModelCatalog, 'models'>,
): boolean {
  return resolveImageInputCapability(modelId, catalog) !== 'unsupported';
}

export const gatewayModelSchema = z.object({
  id: z.string().trim().max(200).regex(/^\S+$/u),
  displayName: z.string().min(1).max(200).optional(),
  supportedEfforts: z.array(z.enum(reasoningEfforts)).optional(),
  capabilities: modelCapabilitiesSchema.optional(),
  source: z.enum(['magpie', 'provider']).optional(),
  discoveredFrom: z.enum(['provider', 'static', 'models-dev']).optional(),
  providerId: z.string().max(64).optional(),
  provider: z.string().max(200).optional(),
  effort: z.string().max(40).optional(),
  serviceTier: z.string().max(40).optional(),
});

export const modelDiscoverySourceSchema = z.object({
  status: z.enum(['ready', 'partial', 'unavailable', 'stale', 'skipped']),
  reason: z
    .enum([
      'timeout',
      'process',
      'protocol',
      'http',
      'identity',
      'pagination-limit',
      'not-applicable',
    ])
    .optional(),
  modelCount: z.number().int().nonnegative(),
  rejectedCount: z.number().int().nonnegative().optional(),
});

export const gatewayModelCatalogSchema = z.object({
  defaultModel: gatewayModelSchema.shape.id,
  routesAvailable: z.boolean(),
  models: z.array(gatewayModelSchema),
  discovery: z.object({
    routes: modelDiscoverySourceSchema,
    codex: modelDiscoverySourceSchema,
    magpie: modelDiscoverySourceSchema.optional(),
    providers: z.record(z.string(), modelDiscoverySourceSchema).optional(),
  }),
});

export type GatewayModelCatalog = z.infer<typeof gatewayModelCatalogSchema>;

export interface AppConfig {
  gateway: string;
  managedGateway?: boolean;
  managedGatewayRouteId?: string;
  shuntEnabled?: boolean;
  magpieEnabled?: boolean;
  providers?: ProviderEndpoint[];
  webSearch?: WebSearchConfig;
  voiceStt?: VoiceSttConfig;
  voiceTts?: VoiceTtsConfig;
  model: string;
  effort?: ReasoningEffort;
  limitExecution?: boolean;
  maxTurns: number;
  timeoutMs: number;
}

export const appConfigSchema: z.ZodType<AppConfig> = z.looseObject({
  gateway: z.string(),
  managedGateway: z.boolean().optional(),
  managedGatewayRouteId: z.string().optional(),
  shuntEnabled: z.boolean().optional(),
  magpieEnabled: z.boolean().optional(),
  providers: z.array(providerEndpointWireSchema).optional(),
  webSearch: webSearchConfigWireSchema.optional(),
  voiceStt: voiceSttConfigWireSchema.optional(),
  voiceTts: voiceTtsConfigWireSchema.optional(),
  model: z.string(),
  effort: z.enum(reasoningEfforts).optional(),
  limitExecution: z.boolean().optional(),
  maxTurns: z.number(),
  timeoutMs: z.number(),
});
