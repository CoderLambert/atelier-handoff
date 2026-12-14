/**
 * @file 定义设置页模型提供方快捷预设与表单草稿映射。
 * @implementation 直接消费 shared/providers/catalog 的单一真源声明生成预设草稿，并区分预设草稿与已有 Provider 的编辑草稿（含可选 fastModel 与 subagentModel），供设置卡片与单测复用。
 * @updated 2026-12-14T15:10:00+08:00
 */
import {
  ARK_PLAN_BASE_URL,
  DASHSCOPE_BASE_URL,
  getProviderCatalogEntry,
  OLLAMA_BASE_URL,
  PROVIDER_CATALOG,
  VOLCENGINE_BASE_URL,
  type ProviderAuthScheme,
  type ProviderCatalogCategory,
  type ProviderDiscoveryMode,
  type ProviderEndpoint,
  type ProviderPresetKey,
  type ProviderProtocol,
} from '@shared/types';

export {
  ARK_PLAN_BASE_URL,
  DASHSCOPE_BASE_URL,
  OLLAMA_BASE_URL,
  PROVIDER_CATALOG,
  VOLCENGINE_BASE_URL,
};

export type PresetKey = ProviderPresetKey;
export type PresetCategory = ProviderCatalogCategory;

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
  fastModel: string;
  subagentModel: string;
  preset: PresetKey | null;
}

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
  const entry = getProviderCatalogEntry(preset);
  return {
    id: entry.defaultId,
    idTouched: false,
    name: entry.defaultName,
    enabled: true,
    protocol: entry.protocol,
    baseUrl: entry.baseUrl,
    authScheme: entry.authScheme,
    apiKey: '',
    clearApiKey: false,
    apiKeyEnv: entry.apiKeyEnv,
    discovery: entry.discovery,
    modelsText: (entry.fallbackModels ?? []).join(', '),
    fastModel: '',
    subagentModel: '',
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
    fastModel: provider.fastModel ?? '',
    subagentModel: provider.subagentModel ?? '',
    preset: null,
  };
}
