/**
 * @file 提供模型提供方草稿解析、校验、模型候选项归集与协议文案键映射纯函数。
 * @implementation 剥离 ProviderEndpoint 表单构造（含可选 fastModel 与 subagentModel 空值清理）、静态模型解析、候选模型建议收集、重复 ID 校验与密钥变更计算，保持卡片组件聚焦交互编排。
 * @updated 2026-12-14T15:10:00+08:00
 */
import {
  providerEndpointSchema,
  type ProviderEndpoint,
  type ProviderProtocol,
} from '@shared/types';
import { slugifyProviderId, type ProviderDraft } from '../provider-presets';

export function parseStaticModels(text: string): string[] | undefined {
  const items = text
    .split(/[\s,]+/u)
    .map((item) => item.trim())
    .filter(Boolean);
  return items.length ? [...new Set(items)] : undefined;
}

export function collectProviderModelSuggestions(
  providerId: string,
  modelsText: string,
  catalogModels?: readonly { id: string }[],
): string[] {
  const suggestions = new Set<string>();
  const prefix = providerId.trim() ? `${providerId.trim()}:` : '';
  if (prefix && catalogModels?.length) {
    for (const model of catalogModels) {
      if (model.id.startsWith(prefix)) {
        const upstream = model.id.slice(prefix.length).trim();
        if (upstream) suggestions.add(upstream);
      }
    }
  }
  for (const model of parseStaticModels(modelsText) ?? []) {
    suggestions.add(model);
  }
  return [...suggestions];
}

export function providerProtocolLabelKey(protocol: ProviderProtocol) {
  switch (protocol) {
    case 'deepseek':
      return 'settings.providerProtocolDeepSeek' as const;
    case 'google-gemini':
      return 'settings.providerProtocolGoogleGemini' as const;
    case 'openai-responses':
      return 'settings.providerProtocolOpenAIResponses' as const;
    case 'openai-chat':
      return 'settings.providerProtocolOpenAI' as const;
    default:
      return 'settings.providerProtocolAnthropic' as const;
  }
}

export type ProviderDraftValidationResult =
  | {
      ok: true;
      endpoint: ProviderEndpoint;
      secretUpdates: Record<string, string | null>;
    }
  | {
      ok: false;
      errorKey: 'settings.providerInvalid';
    }
  | {
      ok: false;
      errorKey: 'settings.providerDuplicateId';
      duplicateId: string;
    };

export function validateProviderDraft(
  draft: ProviderDraft,
  providers: readonly ProviderEndpoint[],
  editingId: string | '__new__' | null,
): ProviderDraftValidationResult {
  const resolvedId = (
    draft.idTouched ? draft.id : slugifyProviderId(draft.name) || draft.id
  ).trim();
  const existing =
    editingId && editingId !== '__new__'
      ? providers.find((entry) => entry.id === editingId)
      : undefined;
  const fastModel = draft.fastModel.trim();
  const subagentModel = draft.subagentModel.trim();
  const candidate = {
    id: resolvedId,
    name: draft.name.trim(),
    enabled: draft.enabled,
    protocol: draft.protocol,
    baseUrl: draft.baseUrl.trim(),
    authScheme: draft.authScheme,
    ...(draft.authScheme !== 'none' && draft.apiKeyEnv.trim()
      ? { apiKeyEnv: draft.apiKeyEnv.trim() }
      : {}),
    discovery: draft.discovery,
    ...(draft.discovery === 'static' ? { models: parseStaticModels(draft.modelsText) } : {}),
    ...(existing?.modelContextWindows ? { modelContextWindows: existing.modelContextWindows } : {}),
    ...(fastModel ? { fastModel } : {}),
    ...(subagentModel ? { subagentModel } : {}),
  };
  const parsed = providerEndpointSchema.safeParse(candidate);
  if (!parsed.success) {
    return { ok: false, errorKey: 'settings.providerInvalid' };
  }
  const isDuplicate = providers.some(
    (entry) => entry.id === parsed.data.id && entry.id !== editingId,
  );
  if (isDuplicate) {
    return { ok: false, errorKey: 'settings.providerDuplicateId', duplicateId: parsed.data.id };
  }
  const trimmedKey = draft.apiKey.trim();
  const secretUpdates: Record<string, string | null> = {};
  if (parsed.data.authScheme === 'none' || draft.clearApiKey) {
    secretUpdates[parsed.data.id] = null;
  } else if (trimmedKey) {
    secretUpdates[parsed.data.id] = trimmedKey;
  }
  return { ok: true, endpoint: parsed.data, secretUpdates };
}
