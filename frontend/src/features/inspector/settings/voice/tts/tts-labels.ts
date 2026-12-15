/**
 * @file 提供语音播报引擎到双语词条键的映射辅助。
 * @implementation 保持模块级映射只保存词条键，由组件渲染时按当前界面语言翻译。
 * @updated 2026-12-16T12:00:00+08:00
 */
import type { VoiceTtsEngine } from '@shared/types';

export type TtsEngineLabelKey =
  | 'settings.voiceTtsEngineGemini'
  | 'settings.voiceTtsEngineVolcengine'
  | 'settings.voiceTtsEngineOpenAi';

export function ttsEngineLabelKey(engine: VoiceTtsEngine): TtsEngineLabelKey {
  if (engine === 'volcengine-agent-plan') return 'settings.voiceTtsEngineVolcengine';
  if (engine === 'openai-compatible') return 'settings.voiceTtsEngineOpenAi';
  return 'settings.voiceTtsEngineGemini';
}
