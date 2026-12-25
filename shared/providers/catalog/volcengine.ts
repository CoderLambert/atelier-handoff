/**
 * @file 声明火山方舟（Volcengine Ark）提供商接入配置（Agent Plan 订阅版与标准 API）。
 * @implementation 将火山方舟的订阅端点与按量标准端点拆分为独立接入面，保留 ark-plan / agent-plan 兼容别名并绑定 models.dev 真实目录 ID；静态清单只保留 models.dev 未收录的兜底项，其余模型由 models.dev 目录在发现时自动合并。
 * @updated 2026-12-25T15:05:00+08:00
 */
import type { ProviderCatalogEntry } from './types.js';

export const ARK_PLAN_BASE_URL = 'https://ark.cn-beijing.volces.com/api/plan';
export const VOLCENGINE_BASE_URL = 'https://ark.cn-beijing.volces.com/api/v3';

// Agent Plan 静态兜底清单：只保留 models.dev 目录未收录的条目（动态路由别名 + 目录缺失的模型），
// 其余可直接调用的模型由 discovery 在运行时合并 models.dev 的 volcengine-coding-plan 目录。
// `*-latest` 别名与 `ark-code-latest` 来自 arkcli plans model-list 官方直接模型清单（2026-12-25 核对）。
export const ARK_PLAN_MODELS = [
  'ark-code-latest',
  'glm-latest',
  'deepseek-latest',
  'kimi-latest',
  'minimax-m4',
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
