/**
 * @file 定义设置页模型提供方快捷预设与表单草稿映射。
 * @implementation 集中维护各厂商预设的协议、地址、鉴权与静态模型清单，并区分预设草稿与已有 Provider 的编辑草稿，供设置卡片与单测复用。
 * @updated 2026-12-03T22:15:00+08:00
 */
import type {
  ProviderAuthScheme,
  ProviderDiscoveryMode,
  ProviderEndpoint,
  ProviderProtocol,
} from '@shared/types';

export interface ProviderDraft {
  id: string;
  idTouched: boolean;
  name: string;
  enabled: boolean;
  protocol: ProviderProtocol;
  baseUrl: string;
  authScheme: ProviderAuthScheme;
  apiKey: string;
  clearApiKey: boolean;
  apiKeyEnv: string;
  discovery: ProviderDiscoveryMode;
  modelsText: string;
  preset: PresetKey | null;
}

export type PresetKey =
  'gemini' | 'openai' | 'deepseek' | 'zhipu' | 'openrouter' | 'litellm' | 'anthropic' | 'ark-plan';

export const ARK_PLAN_BASE_URL = 'https://ark.cn-beijing.volces.com/api/plan';

// Agent Plan Small/Medium 可用文本模型，顺序以套餐概览页为准。
const ARK_PLAN_MODELS = [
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

export function slugifyProviderId(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/gu, '-')
    .replace(/^-+|-+$/gu, '')
    .slice(0, 48);
  return slug === 'magpie' ? 'magpie-custom' : slug;
}

export function draftFromPreset(preset: PresetKey): ProviderDraft {
  if (preset === 'gemini') {
    return {
      id: 'gemini',
      idTouched: false,
      name: 'Google Gemini',
      enabled: true,
      protocol: 'google-gemini',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
      authScheme: 'x-api-key',
      apiKey: '',
      clearApiKey: false,
      apiKeyEnv: 'GEMINI_API_KEY',
      discovery: 'google-models',
      modelsText: '',
      preset,
    };
  }
  if (preset === 'deepseek') {
    return {
      id: 'deepseek',
      idTouched: false,
      name: 'DeepSeek',
      enabled: true,
      protocol: 'deepseek',
      baseUrl: 'https://api.deepseek.com',
      authScheme: 'bearer',
      apiKey: '',
      clearApiKey: false,
      apiKeyEnv: 'DEEPSEEK_API_KEY',
      discovery: 'static',
      modelsText: 'deepseek-flash, deepseek-v4-pro',
      preset,
    };
  }
  if (preset === 'zhipu') {
    return {
      id: 'zhipu',
      idTouched: false,
      name: '智谱 GLM',
      enabled: true,
      protocol: 'anthropic-messages',
      baseUrl: 'https://open.bigmodel.cn/api/anthropic',
      authScheme: 'x-api-key',
      apiKey: '',
      clearApiKey: false,
      apiKeyEnv: 'ZHIPU_API_KEY',
      discovery: 'static',
      modelsText: 'glm-5.4, glm-5.3',
      preset,
    };
  }
  if (preset === 'openrouter') {
    return {
      id: 'openrouter',
      idTouched: false,
      name: 'OpenRouter',
      enabled: true,
      protocol: 'anthropic-messages',
      baseUrl: 'https://openrouter.ai/api',
      authScheme: 'bearer',
      apiKey: '',
      clearApiKey: false,
      apiKeyEnv: 'OPENROUTER_API_KEY',
      discovery: 'openai-models',
      modelsText: '',
      preset,
    };
  }
  if (preset === 'litellm') {
    return {
      id: 'litellm',
      idTouched: false,
      name: 'LiteLLM',
      enabled: true,
      protocol: 'anthropic-messages',
      baseUrl: 'http://127.0.0.1:4000',
      authScheme: 'bearer',
      apiKey: '',
      clearApiKey: false,
      apiKeyEnv: 'LITELLM_API_KEY',
      discovery: 'openai-models',
      modelsText: '',
      preset,
    };
  }
  if (preset === 'anthropic') {
    return {
      id: 'anthropic-custom',
      idTouched: false,
      name: 'Anthropic',
      enabled: true,
      protocol: 'anthropic-messages',
      baseUrl: 'https://api.anthropic.com',
      authScheme: 'x-api-key',
      apiKey: '',
      clearApiKey: false,
      apiKeyEnv: 'ANTHROPIC_API_KEY',
      discovery: 'openai-models',
      modelsText: '',
      preset,
    };
  }
  if (preset === 'ark-plan') {
    return {
      id: 'ark-plan',
      idTouched: false,
      name: '火山方舟 Agent Plan',
      enabled: true,
      protocol: 'anthropic-messages',
      baseUrl: ARK_PLAN_BASE_URL,
      authScheme: 'bearer',
      apiKey: '',
      clearApiKey: false,
      apiKeyEnv: 'ARK_API_KEY',
      discovery: 'static',
      modelsText: ARK_PLAN_MODELS.join(', '),
      preset,
    };
  }
  return {
    id: 'openai',
    idTouched: false,
    name: 'OpenAI',
    enabled: true,
    protocol: 'openai-responses',
    baseUrl: 'https://api.openai.com/v1',
    authScheme: 'bearer',
    apiKey: '',
    clearApiKey: false,
    apiKeyEnv: 'OPENAI_API_KEY',
    discovery: 'openai-models',
    modelsText: '',
    preset,
  };
}

export function draftFromProvider(provider: ProviderEndpoint): ProviderDraft {
  return {
    id: provider.id,
    idTouched: true,
    name: provider.name,
    enabled: provider.enabled,
    protocol: provider.protocol,
    baseUrl: provider.baseUrl,
    authScheme: provider.authScheme,
    apiKey: '',
    clearApiKey: false,
    apiKeyEnv: provider.apiKeyEnv ?? '',
    discovery: provider.discovery,
    modelsText: (provider.models ?? []).join(', '),
    preset: null,
  };
}
