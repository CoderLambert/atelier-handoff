/**
 * @file 声明国际主流模型提供商与聚合网关接入配置（Google Gemini、OpenAI、OpenRouter、Anthropic）。
 * @implementation 保留既有默认标识、协议与发现方式，并与 models.dev 主机规则统一收口。
 * @updated 2026-12-05T01:28:00+08:00
 */
import type { ProviderCatalogEntry } from './types.js';

export const GLOBAL_CATALOG_ENTRIES = [
  {
    presetKey: 'gemini',
    defaultId: 'gemini',
    aliases: ['google', 'google-gemini'],
    category: 'global',
    defaultName: 'Google Gemini',
    protocol: 'google-gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    authScheme: 'x-api-key',
    apiKeyEnv: 'GEMINI_API_KEY',
    discovery: 'google-models',
    modelsDevIds: ['google'],
    hostRules: [
      {
        hostPattern: /(?:^|\.)googleapis\.com$/iu,
        modelsDevIds: ['google'],
      },
    ],
  },
  {
    presetKey: 'openai',
    defaultId: 'openai',
    category: 'global',
    defaultName: 'OpenAI',
    protocol: 'openai-responses',
    baseUrl: 'https://api.openai.com/v1',
    authScheme: 'bearer',
    apiKeyEnv: 'OPENAI_API_KEY',
    discovery: 'openai-models',
    modelsDevIds: ['openai'],
    hostRules: [
      {
        hostPattern: /(?:^|\.)openai\.com$/iu,
        modelsDevIds: ['openai'],
      },
    ],
  },
  {
    presetKey: 'openrouter',
    defaultId: 'openrouter',
    category: 'global',
    defaultName: 'OpenRouter',
    protocol: 'anthropic-messages',
    baseUrl: 'https://openrouter.ai/api',
    authScheme: 'bearer',
    apiKeyEnv: 'OPENROUTER_API_KEY',
    discovery: 'openai-models',
    modelsDevIds: ['openrouter'],
    hostRules: [
      {
        hostPattern: /(?:^|\.)openrouter\.ai$/iu,
        modelsDevIds: ['openrouter'],
      },
    ],
  },
  {
    presetKey: 'anthropic',
    defaultId: 'anthropic-custom',
    aliases: ['anthropic-custom'],
    category: 'global',
    defaultName: 'Anthropic',
    protocol: 'anthropic-messages',
    baseUrl: 'https://api.anthropic.com',
    authScheme: 'x-api-key',
    apiKeyEnv: 'ANTHROPIC_API_KEY',
    discovery: 'openai-models',
    modelsDevIds: ['anthropic'],
    hostRules: [
      {
        hostPattern: /(?:^|\.)anthropic\.com$/iu,
        modelsDevIds: ['anthropic'],
      },
    ],
  },
] as const satisfies readonly ProviderCatalogEntry[];
