/**
 * @file 声明本地与自托管模型网关接入配置（Ollama、LiteLLM）。
 * @implementation 提供本机回环默认地址、免密钥或 Bearer 鉴权及实时模型发现配置，支持 Ollama /api/show 真实上下文读取。
 * @updated 2026-12-05T01:28:00+08:00
 */
import type { ProviderCatalogEntry } from './types.js';

export const OLLAMA_BASE_URL = 'http://127.0.0.1:11434/v1';

export const LOCAL_CATALOG_ENTRIES = [
  {
    presetKey: 'ollama',
    defaultId: 'ollama',
    aliases: ['ollama-local', 'ollama-cloud'],
    category: 'local',
    defaultName: 'Ollama',
    protocol: 'openai-chat',
    baseUrl: OLLAMA_BASE_URL,
    authScheme: 'none',
    apiKeyEnv: '',
    discovery: 'openai-models',
    modelsDevIds: ['ollama-cloud'],
    hostRules: [
      {
        hostPattern: /(?:^|\.)ollama\.com$/iu,
        modelsDevIds: ['ollama-cloud'],
      },
    ],
  },
  {
    presetKey: 'litellm',
    defaultId: 'litellm',
    category: 'local',
    defaultName: 'LiteLLM',
    protocol: 'anthropic-messages',
    baseUrl: 'http://127.0.0.1:4000',
    authScheme: 'bearer',
    apiKeyEnv: 'LITELLM_API_KEY',
    discovery: 'openai-models',
    modelsDevIds: [],
  },
] as const satisfies readonly ProviderCatalogEntry[];
