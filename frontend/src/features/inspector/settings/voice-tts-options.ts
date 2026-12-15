/**
 * @file 提供语音播报（TTS）设置页的兼容提供商过滤、失效绑定检测与默认预设辅助函数。
 * @implementation 复用服务端下发的 voiceTtsProviders 单源清单，按当前所选引擎过滤并判断历史 providerId 是否已失效。
 * @updated 2026-12-15T12:30:00+08:00
 */
import {
  GEMINI_TTS_DEFAULT_MODEL,
  GEMINI_TTS_DEFAULT_VOICE,
  GEMINI_TTS_MODEL_PRESETS,
  GEMINI_TTS_VOICE_PRESETS,
  VOLCENGINE_TTS_DEFAULT_VOICE,
  VOLCENGINE_TTS_MODEL_PRESETS,
  VOLCENGINE_TTS_RESOURCE_ID,
  VOLCENGINE_TTS_VOICE_PRESETS,
  type VoiceTtsEngine,
  type VoiceTtsVoicePreset,
} from '@shared/types';
import type { VoiceTtsProviderEntry } from '@/api/types';

export const CUSTOM_TTS_PROVIDER_VALUE = '__custom__';
export const CUSTOM_TTS_VOICE_VALUE = '__custom_voice__';

export function filterVoiceTtsProviders(
  providers: readonly VoiceTtsProviderEntry[],
  engine: VoiceTtsEngine,
): VoiceTtsProviderEntry[] {
  return providers.filter((entry) => entry.engine === engine);
}

export function isStaleVoiceTtsProvider(
  providerId: string | undefined,
  providers: readonly VoiceTtsProviderEntry[],
  engine: VoiceTtsEngine,
): boolean {
  if (!providerId || providerId === CUSTOM_TTS_PROVIDER_VALUE) return false;
  return !providers.some((entry) => entry.id === providerId && entry.engine === engine);
}

export function defaultModelForTtsEngine(engine: VoiceTtsEngine): string {
  return engine === 'volcengine-agent-plan' ? VOLCENGINE_TTS_RESOURCE_ID : GEMINI_TTS_DEFAULT_MODEL;
}

export function defaultVoiceForTtsEngine(engine: VoiceTtsEngine): string {
  return engine === 'volcengine-agent-plan'
    ? VOLCENGINE_TTS_DEFAULT_VOICE
    : GEMINI_TTS_DEFAULT_VOICE;
}

export function modelPresetsForTtsEngine(engine: VoiceTtsEngine): readonly string[] {
  return engine === 'volcengine-agent-plan'
    ? VOLCENGINE_TTS_MODEL_PRESETS
    : GEMINI_TTS_MODEL_PRESETS;
}

export function voicePresetsForTtsEngine(engine: VoiceTtsEngine): readonly VoiceTtsVoicePreset[] {
  return engine === 'volcengine-agent-plan'
    ? VOLCENGINE_TTS_VOICE_PRESETS
    : GEMINI_TTS_VOICE_PRESETS;
}

export function isPresetVoice(engine: VoiceTtsEngine, voiceId: string): boolean {
  return voicePresetsForTtsEngine(engine).some((preset) => preset.id === voiceId);
}
