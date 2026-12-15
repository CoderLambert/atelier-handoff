/**
 * @file 覆盖语音播报（TTS）设置页提供商过滤、失效检测与预设助手函数单元测试。
 * @implementation 验证按引擎过滤关联提供商、失效绑定判断以及 Gemini 与火山方舟 2.0 音色预设查询逻辑。
 * @updated 2026-12-15T12:45:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  GEMINI_TTS_DEFAULT_MODEL,
  GEMINI_TTS_DEFAULT_VOICE,
  VOLCENGINE_TTS_DEFAULT_VOICE,
  VOLCENGINE_TTS_RESOURCE_ID,
} from '@shared/types';
import type { VoiceTtsProviderEntry } from '@/api/types';
import {
  CUSTOM_TTS_PROVIDER_VALUE,
  defaultModelForTtsEngine,
  defaultVoiceForTtsEngine,
  filterVoiceTtsProviders,
  isPresetVoice,
  isStaleVoiceTtsProvider,
} from './voice-tts-options';

const SAMPLE_PROVIDERS: VoiceTtsProviderEntry[] = [
  { id: 'google', name: 'Google', protocol: 'gemini', engine: 'google-gemini' },
  {
    id: 'ark-plan',
    name: 'Volcengine Ark Plan',
    protocol: 'anthropic',
    engine: 'volcengine-agent-plan',
  },
];

test('filterVoiceTtsProviders filters providers by selected TTS engine', () => {
  assert.deepEqual(
    filterVoiceTtsProviders(SAMPLE_PROVIDERS, 'google-gemini').map((p) => p.id),
    ['google'],
  );
  assert.deepEqual(
    filterVoiceTtsProviders(SAMPLE_PROVIDERS, 'volcengine-agent-plan').map((p) => p.id),
    ['ark-plan'],
  );
});

test('isStaleVoiceTtsProvider detects missing or mismatched engine providers', () => {
  assert.equal(isStaleVoiceTtsProvider(undefined, SAMPLE_PROVIDERS, 'google-gemini'), false);
  assert.equal(
    isStaleVoiceTtsProvider(CUSTOM_TTS_PROVIDER_VALUE, SAMPLE_PROVIDERS, 'google-gemini'),
    false,
  );
  assert.equal(isStaleVoiceTtsProvider('google', SAMPLE_PROVIDERS, 'google-gemini'), false);
  assert.equal(isStaleVoiceTtsProvider('ark-plan', SAMPLE_PROVIDERS, 'google-gemini'), true);
  assert.equal(isStaleVoiceTtsProvider('deleted-id', SAMPLE_PROVIDERS, 'google-gemini'), true);
});

test('defaultModelForTtsEngine and defaultVoiceForTtsEngine match engine protocols', () => {
  assert.equal(defaultModelForTtsEngine('google-gemini'), GEMINI_TTS_DEFAULT_MODEL);
  assert.equal(defaultModelForTtsEngine('volcengine-agent-plan'), VOLCENGINE_TTS_RESOURCE_ID);
  assert.equal(defaultVoiceForTtsEngine('google-gemini'), GEMINI_TTS_DEFAULT_VOICE);
  assert.equal(defaultVoiceForTtsEngine('volcengine-agent-plan'), VOLCENGINE_TTS_DEFAULT_VOICE);
});

test('isPresetVoice distinguishes built-in presets from custom voice IDs', () => {
  assert.equal(isPresetVoice('google-gemini', 'Kore'), true);
  assert.equal(isPresetVoice('google-gemini', 'custom-voice-xyz'), false);
  assert.equal(isPresetVoice('volcengine-agent-plan', VOLCENGINE_TTS_DEFAULT_VOICE), true);
  assert.equal(isPresetVoice('volcengine-agent-plan', 'zh_female_1_0_legacy'), false);
});
