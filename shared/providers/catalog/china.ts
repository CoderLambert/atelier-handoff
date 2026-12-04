/**
 * @file 声明国内主流模型提供商接入配置（阿里云百炼、智谱 GLM、DeepSeek）。
 * @implementation 集中维护各厂商官方兼容端点、鉴权方案、发现模式与 models.dev 目录映射，避免前后端多处重复定义。
 * @updated 2026-12-05T01:28:00+08:00
 */
import type { ProviderCatalogEntry } from './types.js';

export const DASHSCOPE_BASE_URL = 'https://dashscope.aliyuncs.com/compatible-mode/v1';

export const CHINA_CATALOG_ENTRIES = [
  {
    presetKey: 'dashscope',
    defaultId: 'dashscope',
    aliases: ['alibaba', 'alibaba-cn', 'aliyun', 'qwen', 'bailian'],
    category: 'china',
    defaultName: '阿里云百炼',
    protocol: 'openai-chat',
    baseUrl: DASHSCOPE_BASE_URL,
    authScheme: 'bearer',
    apiKeyEnv: 'DASHSCOPE_API_KEY',
    discovery: 'openai-models',
    modelsDevIds: ['alibaba-cn', 'alibaba', 'alibaba-coding-plan-cn'],
    hostRules: [
      {
        hostPattern: /(?:^|\.)dashscope-intl\.aliyuncs\.com$/iu,
        planPathPattern: /\/coding(?:\/|$)/iu,
        planModelsDevIds: ['alibaba-coding-plan', 'alibaba'],
        modelsDevIds: ['alibaba', 'alibaba-cn'],
      },
      {
        hostPattern: /(?:^|\.)dashscope\.aliyuncs\.com$/iu,
        planPathPattern: /\/coding(?:\/|$)/iu,
        planModelsDevIds: ['alibaba-coding-plan-cn', 'alibaba-cn'],
        modelsDevIds: ['alibaba-cn', 'alibaba'],
      },
    ],
  },
  {
    presetKey: 'zhipu',
    defaultId: 'zhipu',
    aliases: ['zhipuai', 'zhipuai-coding-plan', 'bigmodel'],
    category: 'china',
    defaultName: '智谱 GLM',
    protocol: 'anthropic-messages',
    baseUrl: 'https://open.bigmodel.cn/api/anthropic',
    authScheme: 'x-api-key',
    apiKeyEnv: 'ZHIPU_API_KEY',
    discovery: 'static',
    fallbackModels: ['glm-5.4', 'glm-5.3'],
    modelsDevIds: ['zhipuai-coding-plan', 'zhipuai'],
    hostRules: [
      {
        hostPattern: /(?:^|\.)bigmodel\.cn$/iu,
        planPathPattern: /\/(?:coding|anthropic)(?:\/|$)/iu,
        planModelsDevIds: ['zhipuai-coding-plan', 'zhipuai'],
        modelsDevIds: ['zhipuai', 'zhipuai-coding-plan'],
      },
    ],
  },
  {
    presetKey: 'deepseek',
    defaultId: 'deepseek',
    category: 'china',
    defaultName: 'DeepSeek',
    protocol: 'deepseek',
    baseUrl: 'https://api.deepseek.com',
    authScheme: 'bearer',
    apiKeyEnv: 'DEEPSEEK_API_KEY',
    discovery: 'static',
    fallbackModels: ['deepseek-flash', 'deepseek-v4-pro'],
    modelsDevIds: ['deepseek'],
    hostRules: [
      {
        hostPattern: /(?:^|\.)deepseek\.com$/iu,
        modelsDevIds: ['deepseek'],
      },
    ],
  },
] as const satisfies readonly ProviderCatalogEntry[];
