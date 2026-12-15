/**
 * @file 提供语音识别（STT）设置草稿的纯状态转换、校验序列化、签名与脏项统计。
 * @implementation 集中处理默认值、显式保存载荷构建与测试结果过期签名，供语音识别面板与单测复用。
 * @updated 2026-12-16T12:00:00+08:00
 */
import { voiceSttConfigSchema, type VoiceSttConfig, type VoiceSttProtocol } from '@shared/types';
import { CUSTOM_STT_PROVIDER_VALUE } from '@features/inspector/voice-stt-options';

export interface VoiceSttDraft {
  protocol: VoiceSttProtocol;
  providerId: string;
  baseUrl: string;
  model: string;
  language: string;
  apiKey: string;
  clearSecret: boolean;
}

export type VoiceSttPayloadResult =
  { ok: true; voiceStt: VoiceSttConfig; voiceSttSecret?: string | null } | { ok: false };

export function normalizeVoiceSttConfig(config?: VoiceSttConfig): VoiceSttConfig {
  return {
    protocol: config?.protocol ?? 'auto',
    ...(config?.providerId ? { providerId: config.providerId } : {}),
    ...(config?.baseUrl ? { baseUrl: config.baseUrl } : {}),
    ...(config?.model ? { model: config.model } : {}),
    ...(config?.language ? { language: config.language } : {}),
  };
}

export function createVoiceSttDraft(config?: VoiceSttConfig): VoiceSttDraft {
  const merged = normalizeVoiceSttConfig(config);
  return {
    protocol: merged.protocol,
    providerId: merged.providerId ?? CUSTOM_STT_PROVIDER_VALUE,
    baseUrl: merged.baseUrl ?? '',
    model: merged.model ?? '',
    language: merged.language ?? '',
    apiKey: '',
    clearSecret: false,
  };
}

export function buildVoiceSttPayload(draft: VoiceSttDraft): VoiceSttPayloadResult {
  const linkedProvider =
    draft.providerId !== CUSTOM_STT_PROVIDER_VALUE ? draft.providerId : undefined;
  const candidate = {
    protocol: draft.protocol,
    ...(linkedProvider ? { providerId: linkedProvider } : {}),
    ...(draft.baseUrl.trim() ? { baseUrl: draft.baseUrl.trim() } : {}),
    ...(draft.model.trim() ? { model: draft.model.trim() } : {}),
    ...(draft.language.trim() ? { language: draft.language.trim() } : {}),
  };
  const parsed = voiceSttConfigSchema.safeParse(candidate);
  if (!parsed.success) return { ok: false };

  let secretUpdate: string | null | undefined;
  if (draft.clearSecret) secretUpdate = null;
  else if (draft.apiKey.trim()) secretUpdate = draft.apiKey.trim();

  return {
    ok: true,
    voiceStt: parsed.data,
    ...(secretUpdate !== undefined ? { voiceSttSecret: secretUpdate } : {}),
  };
}

function signaturePayload(draft: VoiceSttDraft): string {
  return JSON.stringify({
    protocol: draft.protocol,
    providerId: draft.providerId,
    baseUrl: draft.baseUrl.trim(),
    model: draft.model.trim(),
    language: draft.language.trim(),
    secret: draft.clearSecret ? '<clear>' : draft.apiKey.trim() ? `new:${draft.apiKey.trim()}` : '',
  });
}

export function voiceSttDraftSignature(draft: VoiceSttDraft): string {
  return signaturePayload(draft);
}

export function voiceSttConfigSignature(config?: VoiceSttConfig): string {
  return signaturePayload(createVoiceSttDraft(config));
}

export function countVoiceSttDraftChanges(draft: VoiceSttDraft, baseline: VoiceSttConfig): number {
  const base = createVoiceSttDraft(baseline);
  let count = 0;
  const compare = (changed: boolean) => {
    if (changed) count += 1;
  };
  compare(draft.protocol !== base.protocol);
  compare(draft.providerId !== base.providerId);
  compare(draft.baseUrl.trim() !== base.baseUrl.trim());
  compare(draft.model.trim() !== base.model.trim());
  compare(draft.language.trim() !== base.language.trim());
  compare(draft.apiKey.trim() !== '' || draft.clearSecret);
  return count;
}
