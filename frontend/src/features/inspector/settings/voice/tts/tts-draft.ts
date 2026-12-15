/**
 * @file 提供语音播报（TTS）设置草稿的纯状态转换、校验、签名与脏项统计。
 * @implementation 集中处理默认值、引擎切换、表单到 VoiceTtsConfig 的校验序列化，以及用于测试结果过期判断的稳定签名，供组件与单测复用。
 * @updated 2026-12-16T12:00:00+08:00
 */
import {
  defaultVoiceTtsConfig,
  VOICE_TTS_DEFAULT_AUTO_PLAY_MAX_CHARS,
  voiceTtsConfigSchema,
  type VoiceTtsCodeBlockMode,
  type VoiceTtsConfig,
  type VoiceTtsEngine,
  type VoiceTtsGatewayMode,
} from '@shared/types';
import type { VoiceTtsProviderEntry } from '@/api/types';
import {
  CUSTOM_TTS_PROVIDER_VALUE,
  defaultModelForTtsEngine,
  defaultVoiceForTtsEngine,
  filterVoiceTtsProviders,
  isPresetVoice,
} from '@features/inspector/settings/voice-tts-options';

export interface VoiceTtsDraft {
  engine: VoiceTtsEngine;
  gatewayMode: VoiceTtsGatewayMode;
  providerId: string;
  baseUrl: string;
  apiKey: string;
  clearSecret: boolean;
  model: string;
  voice: string;
  customVoiceMode: boolean;
  speed: number;
  stylePrompt: string;
  language: string;
  autoPlay: boolean;
  autoPlayMaxChars: string;
  codeBlockMode: VoiceTtsCodeBlockMode;
  stripLinks: boolean;
}

export type VoiceTtsDraftField =
  | 'engine'
  | 'gatewayMode'
  | 'providerId'
  | 'baseUrl'
  | 'apiKey'
  | 'model'
  | 'voice'
  | 'voiceCustom'
  | 'speed'
  | 'stylePrompt'
  | 'language'
  | 'autoPlay'
  | 'autoPlayMaxChars'
  | 'codeBlockMode'
  | 'stripLinks';

export type VoiceTtsValidationField =
  | 'baseUrl'
  | 'model'
  | 'voice'
  | 'voiceCustom'
  | 'language'
  | 'stylePrompt'
  | 'autoPlayMaxChars'
  | 'speed'
  | 'general';

export type VoiceTtsValidationMessageKey =
  | 'settings.voiceTtsInvalidBaseUrl'
  | 'settings.voiceTtsInvalidModel'
  | 'settings.voiceTtsInvalidVoice'
  | 'settings.voiceTtsInvalidLanguage'
  | 'settings.voiceTtsInvalidStylePrompt'
  | 'settings.voiceTtsInvalidMaxChars'
  | 'settings.voiceTtsInvalidSpeed'
  | 'settings.voiceTtsInvalidConfig';

export interface VoiceTtsValidationIssue {
  field: VoiceTtsValidationField;
  messageKey: VoiceTtsValidationMessageKey;
}

export type VoiceTtsPayloadResult =
  | { ok: true; voiceTts: VoiceTtsConfig; voiceTtsSecret?: string | null }
  | { ok: false; error: VoiceTtsValidationIssue };

export function normalizeVoiceTtsConfig(config?: VoiceTtsConfig): VoiceTtsConfig {
  return { ...defaultVoiceTtsConfig(), ...(config ?? {}) };
}

export function createVoiceTtsDraft(config?: VoiceTtsConfig): VoiceTtsDraft {
  const merged = normalizeVoiceTtsConfig(config);
  const voice = merged.voice ?? defaultVoiceForTtsEngine(merged.engine);
  return {
    engine: merged.engine,
    gatewayMode: merged.gatewayMode ?? 'plan',
    providerId: merged.providerId ?? CUSTOM_TTS_PROVIDER_VALUE,
    baseUrl: merged.baseUrl ?? '',
    apiKey: '',
    clearSecret: false,
    model: merged.model ?? defaultModelForTtsEngine(merged.engine),
    voice,
    customVoiceMode: !isPresetVoice(merged.engine, voice),
    speed: merged.speed ?? 1.0,
    stylePrompt: merged.stylePrompt ?? '',
    language: merged.language ?? '',
    autoPlay: merged.autoPlay ?? false,
    autoPlayMaxChars: String(merged.autoPlayMaxChars ?? VOICE_TTS_DEFAULT_AUTO_PLAY_MAX_CHARS),
    codeBlockMode: merged.codeBlockMode ?? 'skip',
    stripLinks: merged.stripLinks !== false,
  };
}

export function parseVoiceTtsMaxChars(raw: string): number {
  const trimmed = raw.trim();
  if (trimmed === '') return VOICE_TTS_DEFAULT_AUTO_PLAY_MAX_CHARS;
  if (!/^\d+$/.test(trimmed)) return Number.NaN;
  return Number.parseInt(trimmed, 10);
}

function validationFieldForPath(path: string, draft: VoiceTtsDraft): VoiceTtsValidationField {
  switch (path) {
    case 'baseUrl':
      return 'baseUrl';
    case 'model':
      return 'model';
    case 'voice':
      return draft.customVoiceMode ? 'voiceCustom' : 'voice';
    case 'language':
      return 'language';
    case 'stylePrompt':
      return 'stylePrompt';
    case 'autoPlayMaxChars':
      return 'autoPlayMaxChars';
    case 'speed':
      return 'speed';
    default:
      return 'general';
  }
}

function messageKeyForField(field: VoiceTtsValidationField): VoiceTtsValidationMessageKey {
  switch (field) {
    case 'baseUrl':
      return 'settings.voiceTtsInvalidBaseUrl';
    case 'model':
      return 'settings.voiceTtsInvalidModel';
    case 'voice':
    case 'voiceCustom':
      return 'settings.voiceTtsInvalidVoice';
    case 'language':
      return 'settings.voiceTtsInvalidLanguage';
    case 'stylePrompt':
      return 'settings.voiceTtsInvalidStylePrompt';
    case 'autoPlayMaxChars':
      return 'settings.voiceTtsInvalidMaxChars';
    case 'speed':
      return 'settings.voiceTtsInvalidSpeed';
    default:
      return 'settings.voiceTtsInvalidConfig';
  }
}

export function linkedVoiceTtsProviderId(
  draft: VoiceTtsDraft,
  providers: readonly VoiceTtsProviderEntry[],
): string | undefined {
  if (draft.providerId === CUSTOM_TTS_PROVIDER_VALUE) return undefined;
  const visible = filterVoiceTtsProviders(providers, draft.engine);
  return visible.some((item) => item.id === draft.providerId) ? draft.providerId : undefined;
}

export function buildVoiceTtsPayload(
  draft: VoiceTtsDraft,
  providers: readonly VoiceTtsProviderEntry[],
): VoiceTtsPayloadResult {
  const maxChars = parseVoiceTtsMaxChars(draft.autoPlayMaxChars);
  if (Number.isNaN(maxChars)) {
    return {
      ok: false,
      error: {
        field: 'autoPlayMaxChars',
        messageKey: 'settings.voiceTtsInvalidMaxChars',
      },
    };
  }
  const linked = linkedVoiceTtsProviderId(draft, providers);
  const candidate = {
    engine: draft.engine,
    gatewayMode: draft.gatewayMode,
    ...(linked ? { providerId: linked } : {}),
    ...(draft.baseUrl.trim() ? { baseUrl: draft.baseUrl.trim() } : {}),
    ...(draft.model.trim() ? { model: draft.model.trim() } : {}),
    ...(draft.voice.trim() ? { voice: draft.voice.trim() } : {}),
    speed: draft.speed,
    ...(draft.stylePrompt.trim() ? { stylePrompt: draft.stylePrompt.trim() } : {}),
    ...(draft.language.trim() ? { language: draft.language.trim() } : {}),
    autoPlay: draft.autoPlay,
    autoPlayMaxChars: maxChars,
    codeBlockMode: draft.codeBlockMode,
    stripLinks: draft.stripLinks,
  };

  const parsed = voiceTtsConfigSchema.safeParse(candidate);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    const rawPath = firstIssue?.path[0];
    const field = validationFieldForPath(rawPath === undefined ? '' : String(rawPath), draft);
    return { ok: false, error: { field, messageKey: messageKeyForField(field) } };
  }

  let secretUpdate: string | null | undefined;
  if (draft.clearSecret) secretUpdate = null;
  else if (draft.apiKey.trim()) secretUpdate = draft.apiKey.trim();

  return {
    ok: true,
    voiceTts: parsed.data,
    ...(secretUpdate !== undefined ? { voiceTtsSecret: secretUpdate } : {}),
  };
}

function normalizedSignaturePayload(draft: VoiceTtsDraft): string {
  const maxChars = parseVoiceTtsMaxChars(draft.autoPlayMaxChars);
  return JSON.stringify({
    engine: draft.engine,
    gatewayMode: draft.gatewayMode,
    providerId: draft.providerId,
    baseUrl: draft.baseUrl.trim(),
    model: draft.model.trim(),
    voice: draft.voice.trim(),
    speed: draft.speed,
    stylePrompt: draft.stylePrompt.trim(),
    language: draft.language.trim(),
    autoPlay: draft.autoPlay,
    autoPlayMaxChars: Number.isNaN(maxChars) ? draft.autoPlayMaxChars : maxChars,
    codeBlockMode: draft.codeBlockMode,
    stripLinks: draft.stripLinks,
    secret: draft.clearSecret ? '<clear>' : draft.apiKey.trim() ? `new:${draft.apiKey.trim()}` : '',
  });
}

export function voiceTtsDraftSignature(draft: VoiceTtsDraft): string {
  return normalizedSignaturePayload(draft);
}

export function voiceTtsConfigSignature(config?: VoiceTtsConfig): string {
  return normalizedSignaturePayload(createVoiceTtsDraft(config));
}

export function countVoiceTtsDraftChanges(draft: VoiceTtsDraft, baseline: VoiceTtsConfig): number {
  const base = createVoiceTtsDraft(baseline);
  let count = 0;
  const compare = (changed: boolean) => {
    if (changed) count += 1;
  };
  compare(draft.engine !== base.engine);
  compare(draft.gatewayMode !== base.gatewayMode);
  compare(draft.providerId !== base.providerId);
  compare(draft.baseUrl.trim() !== base.baseUrl.trim());
  compare(draft.model.trim() !== base.model.trim());
  compare(draft.voice.trim() !== base.voice.trim());
  compare(draft.speed !== base.speed);
  compare(draft.stylePrompt.trim() !== base.stylePrompt.trim());
  compare(draft.language.trim() !== base.language.trim());
  compare(draft.autoPlay !== base.autoPlay);
  compare(
    parseVoiceTtsMaxChars(draft.autoPlayMaxChars) !== parseVoiceTtsMaxChars(base.autoPlayMaxChars),
  );
  compare(draft.codeBlockMode !== base.codeBlockMode);
  compare(draft.stripLinks !== base.stripLinks);
  compare(draft.apiKey.trim() !== '' || draft.clearSecret);
  return count;
}

export function changeVoiceTtsEngine(
  draft: VoiceTtsDraft,
  nextEngine: VoiceTtsEngine,
  providers: readonly VoiceTtsProviderEntry[],
): VoiceTtsDraft {
  const visible = filterVoiceTtsProviders(providers, nextEngine);
  let providerId = draft.providerId;
  if (nextEngine === 'openai-compatible') {
    providerId = CUSTOM_TTS_PROVIDER_VALUE;
  } else if (
    providerId !== CUSTOM_TTS_PROVIDER_VALUE &&
    !visible.some((item) => item.id === providerId)
  ) {
    providerId = visible[0]?.id ?? CUSTOM_TTS_PROVIDER_VALUE;
  }
  return {
    ...draft,
    engine: nextEngine,
    providerId,
    model: defaultModelForTtsEngine(nextEngine),
    voice: defaultVoiceForTtsEngine(nextEngine),
    customVoiceMode: false,
  };
}
