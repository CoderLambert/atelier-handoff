/**
 * @file 覆盖语音播报（TTS）设置页提供商过滤、失效检测与预设助手函数单元测试。
 * @implementation 验证按引擎过滤关联提供商、失效绑定判断以及 Gemini 与火山方舟 2.0 音色预设查询逻辑。
 * @updated 2026-12-15T23:25:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  GEMINI_TTS_DEFAULT_MODEL,
  GEMINI_TTS_DEFAULT_VOICE,
  OPENAI_COMPATIBLE_TTS_DEFAULT_MODEL,
  OPENAI_COMPATIBLE_TTS_DEFAULT_VOICE,
  VOLCENGINE_TTS_DEFAULT_VOICE,
  VOLCENGINE_TTS_RESOURCE_ID,
} from '@shared/types';
import { configInfoSchema, type VoiceTtsProviderEntry } from '@/api/types';
import {
  CUSTOM_TTS_PROVIDER_VALUE,
  defaultModelForTtsEngine,
  defaultVoiceForTtsEngine,
  filterVoiceTtsProviders,
  isPresetVoice,
  isStaleVoiceTtsProvider,
  mergeDiscoveredVoicePresets,
} from '../voice-tts-options';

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
  assert.equal(defaultModelForTtsEngine('openai-compatible'), OPENAI_COMPATIBLE_TTS_DEFAULT_MODEL);
  assert.equal(defaultVoiceForTtsEngine('google-gemini'), GEMINI_TTS_DEFAULT_VOICE);
  assert.equal(defaultVoiceForTtsEngine('volcengine-agent-plan'), VOLCENGINE_TTS_DEFAULT_VOICE);
  assert.equal(defaultVoiceForTtsEngine('openai-compatible'), OPENAI_COMPATIBLE_TTS_DEFAULT_VOICE);
});

test('isPresetVoice distinguishes built-in presets from custom voice IDs', () => {
  assert.equal(isPresetVoice('google-gemini', 'Kore'), true);
  assert.equal(isPresetVoice('google-gemini', 'custom-voice-xyz'), false);
  assert.equal(isPresetVoice('volcengine-agent-plan', VOLCENGINE_TTS_DEFAULT_VOICE), true);
  assert.equal(isPresetVoice('volcengine-agent-plan', 'zh_female_1_0_legacy'), false);
  assert.equal(isPresetVoice('openai-compatible', 'alloy'), true);
  assert.equal(
    isPresetVoice('openai-compatible', '剑来_02_陈平安_问剑', [
      { id: '剑来_02_陈平安_问剑', label: '剑来_02_陈平安_问剑' },
    ]),
    true,
  );
});

test('mergeDiscoveredVoicePresets merges dynamic openai-compatible voices ahead of static fallbacks', () => {
  const merged = mergeDiscoveredVoicePresets('openai-compatible', [
    { id: '剑来_02_陈平安_问剑', name: '剑来_02_陈平安_问剑', engine: 'indextts-2.5' },
    { id: 'alloy', name: 'CosyVoice · alloy' },
  ]);
  assert.equal(merged[0]?.id, '剑来_02_陈平安_问剑');
  assert.equal(merged.filter((v) => v.id === 'alloy').length, 1);
  assert.ok(merged.some((v) => v.id === 'nova'));
});

test('configInfoSchema accepts openai-compatible entries in voiceTtsProviders', () => {
  const parsed = configInfoSchema.parse({
    config: { gateway: 'http://127.0.0.1:4000', model: 'gpt-5', maxTurns: 25, timeoutMs: 600_000 },
    capabilities: { commands: true },
    connection: { available: true, message: 'ok' },
    voiceTtsProviders: [
      { id: 'google', name: 'Google', protocol: 'google-gemini', engine: 'google-gemini' },
      {
        id: 'ark-plan',
        name: 'Ark',
        protocol: 'anthropic-messages',
        engine: 'volcengine-agent-plan',
      },
      { id: 'local-openai', name: 'Local', protocol: 'openai-chat', engine: 'openai-compatible' },
    ],
  });
  assert.equal(parsed.voiceTtsProviders?.length, 3);
  assert.equal(parsed.voiceTtsProviders?.[2]?.engine, 'openai-compatible');
});
