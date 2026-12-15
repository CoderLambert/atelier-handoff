/**
 * @file 提供语音播报（TTS）设置页的兼容提供商过滤、失效绑定检测与三引擎默认预设辅助函数。
 * @implementation 复用服务端下发的 voiceTtsProviders 单源清单，按当前所选引擎过滤并判断历史 providerId 是否已失效，同时支持动态发现音色合并。
 * @updated 2026-12-15T23:25:00+08:00
 */
import {
  GEMINI_TTS_DEFAULT_MODEL,
  GEMINI_TTS_DEFAULT_VOICE,
  GEMINI_TTS_MODEL_PRESETS,
  GEMINI_TTS_VOICE_PRESETS,
  OPENAI_COMPATIBLE_TTS_DEFAULT_MODEL,
  OPENAI_COMPATIBLE_TTS_DEFAULT_VOICE,
  OPENAI_COMPATIBLE_TTS_MODEL_PRESETS,
  OPENAI_COMPATIBLE_TTS_VOICE_PRESETS,
  VOLCENGINE_TTS_DEFAULT_VOICE,
  VOLCENGINE_TTS_MODEL_PRESETS,
  VOLCENGINE_TTS_RESOURCE_ID,
  VOLCENGINE_TTS_VOICE_PRESETS,
  type VoiceTtsDiscoveryVoice,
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
  if (engine === 'volcengine-agent-plan') return VOLCENGINE_TTS_RESOURCE_ID;
  if (engine === 'openai-compatible') return OPENAI_COMPATIBLE_TTS_DEFAULT_MODEL;
  return GEMINI_TTS_DEFAULT_MODEL;
}

export function defaultVoiceForTtsEngine(engine: VoiceTtsEngine): string {
  if (engine === 'volcengine-agent-plan') return VOLCENGINE_TTS_DEFAULT_VOICE;
  if (engine === 'openai-compatible') return OPENAI_COMPATIBLE_TTS_DEFAULT_VOICE;
  return GEMINI_TTS_DEFAULT_VOICE;
}

export function modelPresetsForTtsEngine(engine: VoiceTtsEngine): readonly string[] {
  if (engine === 'volcengine-agent-plan') return VOLCENGINE_TTS_MODEL_PRESETS;
  if (engine === 'openai-compatible') return OPENAI_COMPATIBLE_TTS_MODEL_PRESETS;
  return GEMINI_TTS_MODEL_PRESETS;
}

export function voicePresetsForTtsEngine(engine: VoiceTtsEngine): readonly VoiceTtsVoicePreset[] {
  if (engine === 'volcengine-agent-plan') return VOLCENGINE_TTS_VOICE_PRESETS;
  if (engine === 'openai-compatible') return OPENAI_COMPATIBLE_TTS_VOICE_PRESETS;
  return GEMINI_TTS_VOICE_PRESETS;
}

export function mergeDiscoveredVoicePresets(
  engine: VoiceTtsEngine,
  discovered: readonly VoiceTtsDiscoveryVoice[],
): VoiceTtsVoicePreset[] {
  const base = voicePresetsForTtsEngine(engine);
  if (engine !== 'openai-compatible' || discovered.length === 0) {
    return [...base];
  }
  const seen = new Set<string>();
  const out: VoiceTtsVoicePreset[] = [];
  for (const item of discovered) {
    const id = item.id.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      label: item.name && item.name !== id ? `${item.name}` : id,
      ...(item.language ? { language: item.language } : {}),
    });
  }
  for (const preset of base) {
    if (seen.has(preset.id)) continue;
    seen.add(preset.id);
    out.push(preset);
  }
  return out;
}

export function isPresetVoice(
  engine: VoiceTtsEngine,
  voiceId: string,
  extraPresets: readonly VoiceTtsVoicePreset[] = [],
): boolean {
  return (
    voicePresetsForTtsEngine(engine).some((preset) => preset.id === voiceId) ||
    extraPresets.some((preset) => preset.id === voiceId)
  );
}
