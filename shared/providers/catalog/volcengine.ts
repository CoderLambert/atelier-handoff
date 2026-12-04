/**
 * @file 声明火山方舟（Volcengine Ark）提供商接入配置（Agent Plan 订阅版与标准 API）。
 * @implementation 将火山方舟的订阅端点与按量标准端点拆分为独立接入面，保留 ark-plan / agent-plan 兼容别名并绑定 models.dev 真实目录 ID。
 * @updated 2026-12-05T01:28:00+08:00
 */
import type { ProviderCatalogEntry } from './types.js';

export const ARK_PLAN_BASE_URL = 'https://ark.cn-beijing.volces.com/api/plan';
export const VOLCENGINE_BASE_URL = 'https://ark.cn-beijing.volces.com/api/v3';

// Agent Plan Small/Medium 可用文本模型，顺序以套餐概览页为准；上下文窗口由 models.dev 动态水合。
export const ARK_PLAN_MODELS = [
  'ark-code-latest',
  'doubao-seed-2.1-pro',
  'doubao-seed-2.1-lite',
  'doubao-seed-2.0-mini',
  'doubao-seed-evolving',
  'glm-5.4',
  'glm-5.3',
  'glm-5.3-flash',
  'deepseek-v4-pro',
  'deepseek-v4-flash',
  'deepseek-v4.1-flash',
  'deepseek-v4.1-flash-economy',
  'kimi-k3.1-pro',
  'kimi-k3',
  'kimi-k2.8-preview',
] as const;

export const VOLCENGINE_CATALOG_ENTRIES = [
  {
    presetKey: 'ark-plan',
    defaultId: 'ark-plan',
    aliases: ['agent-plan', 'volcengine-plan', 'volcengine-coding-plan'],
    category: 'china',
    defaultName: '火山方舟 Agent Plan',
    protocol: 'anthropic-messages',
    baseUrl: ARK_PLAN_BASE_URL,
    authScheme: 'bearer',
    apiKeyEnv: 'ARK_API_KEY',
    discovery: 'static',
    fallbackModels: ARK_PLAN_MODELS,
    modelsDevIds: ['volcengine-coding-plan', 'volcengine'],
    hostRules: [
      {
        hostPattern: /(?:^|\.)volces\.com$/iu,
        planPathPattern: /\/(?:plan|coding)(?:\/|$)/iu,
        planModelsDevIds: ['volcengine-coding-plan', 'volcengine'],
        modelsDevIds: ['volcengine', 'volcengine-coding-plan'],
      },
    ],
  },
  {
    presetKey: 'volcengine',
    defaultId: 'volcengine',
    aliases: ['ark', 'doubao'],
    category: 'china',
    defaultName: '火山方舟',
    protocol: 'openai-chat',
    baseUrl: VOLCENGINE_BASE_URL,
    authScheme: 'bearer',
    apiKeyEnv: 'ARK_API_KEY',
    discovery: 'openai-models',
    modelsDevIds: ['volcengine', 'volcengine-coding-plan'],
  },
] as const satisfies readonly ProviderCatalogEntry[];
