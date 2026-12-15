/**
 * @file 提供播报设置摘要条与表单所需的派生展示选择器。
 * @implementation 汇总引擎模型/音色选项与凭据状态文案，避免控制器重复拼接条件分支。
 * @updated 2026-12-16T12:00:00+08:00
 */
import type {
  VoiceTtsDiscoveryModel,
  VoiceTtsDiscoveryVoice,
  VoiceTtsEngine,
  VoiceTtsVoicePreset,
} from '@shared/types';
import { translateDynamic } from '@/i18n';
import {
  mergeDiscoveredVoicePresets,
  modelPresetsForTtsEngine,
} from '@features/inspector/settings/voice-tts-options';

export function buildTtsPresetOptions(
  engine: VoiceTtsEngine,
  discoveredModels: readonly VoiceTtsDiscoveryModel[],
  discoveredVoices: readonly VoiceTtsDiscoveryVoice[],
  currentVoice: string,
): {
  modelPresets: readonly string[];
  voicePresets: VoiceTtsVoicePreset[];
  currentVoiceLabel: string;
} {
  const staticModelPresets = modelPresetsForTtsEngine(engine);
  const modelPresets =
    engine === 'openai-compatible' && discoveredModels.length > 0
      ? Array.from(new Set([...discoveredModels.map((item) => item.id), ...staticModelPresets]))
      : staticModelPresets;
  const voicePresets = mergeDiscoveredVoicePresets(
    engine,
    engine === 'openai-compatible' ? discoveredVoices : [],
  );
  const currentVoiceLabel =
    voicePresets.find((preset) => preset.id === currentVoice)?.label ?? currentVoice;
  return { modelPresets, voicePresets, currentVoiceLabel };
}

export interface TtsCredentialSummaryInput {
  clearSecret: boolean;
  apiKey: string;
  hasStoredSecret: boolean;
  linkedProviderName?: string;
}

export function resolveTtsCredentialSummary({
  clearSecret,
  apiKey,
  hasStoredSecret,
  linkedProviderName,
}: TtsCredentialSummaryInput): string {
  if (clearSecret) return translateDynamic('inspector', 'settings.voiceTtsSummaryKeyCleared');
  if (apiKey.trim()) return translateDynamic('inspector', 'settings.voiceTtsSummaryKeyNew');
  if (hasStoredSecret) return translateDynamic('inspector', 'settings.voiceTtsSummaryKeySaved');
  if (linkedProviderName) {
    return translateDynamic('inspector', 'settings.voiceTtsSummaryLinked', {
      provider: linkedProviderName,
    });
  }
  return translateDynamic('inspector', 'settings.voiceTtsSummaryKeyUnset');
}
