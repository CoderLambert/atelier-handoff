/**
 * @file 聚合重导出工作台核心业务类型与分域契约。
 * @implementation 保持纯薄显式命名 barrel 入口，仅导出跨端高频消费的顶层契约，低频符号保留在各自子域出口。
 * @updated 2026-12-29T00:50:00-08:00
 */
export {
  permissionTierSchema,
  approvalModeSchema,
  resolvePermissionTier,
  permissionTierToExecutionFields,
  isWriteExecutionMode,
} from './run/permission-tier.js';
export type { ApprovalMode } from './run/permission-tier.js';

export { AppError, isErrnoException, now } from './errors.js';

export {
  resolvedContextWindowSchema,
  modelPricingSchema,
  modelPricingTierSchema,
  pricingBases,
  defaultModelCapabilities,
  resolveImageInputCapability,
  modelSupportsImageInput,
  gatewayModelSchema,
  gatewayModelCatalogSchema,
  appConfigSchema,
  autoCompactWindowForProfile,
  magpieModelPrefix,
  parseContextWindowSuffix,
  reasoningEfforts,
  resolveEffectiveContextWindow,
  resolveModelProfile,
  stripModelRoutingPrefix,
  ARK_PLAN_BASE_URL,
  DASHSCOPE_BASE_URL,
  findProviderCatalogEntryById,
  getProviderCatalogEntry,
  OLLAMA_BASE_URL,
  PROVIDER_CATALOG,
  resolveCatalogFallbackModels,
  resolveCatalogModelsDevIds,
  VOLCENGINE_BASE_URL,
  isLoopbackHostname,
  isSafeProviderEndpointUrl,
  parseProviderModelRef,
  providerEndpointIdSchema,
  providerEndpointSchema,
  webSearchConfigSchema,
  voiceSttConfigSchema,
  voiceSttTestResultSchema,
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
  voiceTtsConfigSchema,
  voiceTtsDesignResultSchema,
  voiceTtsDiscoveryResultSchema,
  voiceTtsEngines,
  voiceTtsPresetActionResultSchema,
  voiceTtsPresetAudioResultSchema,
  voiceTtsTestResultSchema,
  VOLCENGINE_TTS_DEFAULT_VOICE,
  VOLCENGINE_TTS_MODEL_PRESETS,
  VOLCENGINE_TTS_RESOURCE_ID,
  VOLCENGINE_TTS_VOICE_PRESETS,
} from './providers/models.js';
export type {
  ModelCapabilities,
  ModelPricing,
  ModelPricingTier,
  PricingBasis,
  ResolvedModelPricing,
  GatewayModelCatalog,
  AppConfig,
  InputModalities,
  ModelProfile,
  ModelVendor,
  ReasoningEffort,
  ResolvedContextWindow,
  ProviderCatalogCategory,
  ProviderPresetKey,
  ProviderAuthScheme,
  ProviderDiscoveryMode,
  ProviderEndpoint,
  ProviderProtocol,
  WebSearchConfig,
  WebSearchProvider,
  VoiceSttConfig,
  VoiceSttProtocol,
  VoiceSttTestResult,
  WebSearchSecretProvider,
  VoiceTtsCodeBlockMode,
  VoiceTtsConfig,
  VoiceTtsDesignResult,
  VoiceTtsDiscoveryModel,
  VoiceTtsDiscoveryResult,
  VoiceTtsDiscoveryVoice,
  VoiceTtsEngine,
  VoiceTtsGatewayMode,
  VoiceTtsPresetActionResult,
  VoiceTtsPresetAudioResult,
  VoiceTtsSynthesizeRequest,
  VoiceTtsTestResult,
  VoiceTtsVoicePreset,
} from './providers/models.js';

export {
  retainedSkillSelections,
  extensionInputSchema,
  extensionItemResponseSchema,
  extensionSchema,
  extensionsResponseSchema,
  mcpTestResultSchema,
  publicImportExtensionResponseSchema,
} from './extensions/index.js';
export type {
  DiscoveredTool,
  Extension,
  ExtensionSelection,
  McpTransport,
  SkillPackage,
  SkillToolBinding,
  UsedExtension,
} from './extensions/index.js';

export { agentCapabilities, agentsResponseSchema, agentMutationResponseSchema } from './agents.js';
export type {
  Mode,
  AgentCapability,
  AgentConfig,
  AgentProfile,
  AgentRevision,
  AgentCard,
  AgentSessionInfo,
} from './agents.js';

export { scheduledTaskSchema, SCHEDULE_CONSECUTIVE_FAILURE_LIMIT } from './schedules.js';
export type {
  ScheduleExecutorKind,
  ScheduleCallbackCondition,
  ScheduleExecutionPreference,
  ScheduleTargetMode,
  ScheduleMisfirePolicy,
  ScheduleOverlapPolicy,
  ScheduleNotifyPolicy,
  ScheduleTiming,
  RunScheduleMeta,
  ScheduledTask,
  ScheduledTaskRun,
  CreateScheduledTaskInput,
  UpdateScheduledTaskInput,
  ScriptDraft,
} from './schedules.js';

export type { Project } from './workspace/projects.js';

export { maxImageAttachmentBytes, attachmentImageMime, emptyDraft } from './sessions/types.js';
export type {
  Draft,
  SessionForkOrigin,
  Session,
  QueuedSessionMessage,
  SessionMessageQueue,
  Message,
  InheritedMessage,
  Attachment,
} from './sessions/types.js';

export { runStatuses, activeStatuses, artifactSchema, runEventSchema } from './run/types.js';
export type {
  RunStatus,
  Step,
  Usage,
  Run,
  SendSessionMessageResult,
  ToolCall,
  Permission,
  Artifact,
  RunEvent,
} from './run/types.js';

export type { Tables, Table } from './workspace/tables.js';
