/**
 * @file 验证语音播报（TTS）设置草稿的校验、签名、脏项统计与引擎切换纯逻辑。
 * @implementation 覆盖字段级校验错误映射、密钥更新序列化、结果签名随草稿变化过期以及引擎默认值重置。
 * @updated 2026-12-16T12:00:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { defaultVoiceTtsConfig } from '@shared/types';
import type { VoiceTtsProviderEntry } from '@/api/types';
import {
  buildVoiceTtsPayload,
  changeVoiceTtsEngine,
  countVoiceTtsDraftChanges,
  createVoiceTtsDraft,
  normalizeVoiceTtsConfig,
  voiceTtsConfigSignature,
  voiceTtsDraftSignature,
} from '../voice/tts/tts-draft';
import { CUSTOM_TTS_PROVIDER_VALUE } from '../voice-tts-options';

const PROVIDERS: VoiceTtsProviderEntry[] = [
  { id: 'google', name: 'Google', protocol: 'gemini', engine: 'google-gemini' },
  { id: 'ark', name: 'Ark', protocol: 'anthropic', engine: 'volcengine-agent-plan' },
];

test('buildVoiceTtsPayload serializes a clean draft and secret updates', () => {
  const draft = createVoiceTtsDraft(defaultVoiceTtsConfig());
  const clean = buildVoiceTtsPayload(draft, PROVIDERS);
  assert.equal(clean.ok, true);
  if (!clean.ok) return;
  assert.equal(clean.voiceTts.engine, 'google-gemini');
  assert.equal(clean.voiceTtsSecret, undefined);

  const withSecret = buildVoiceTtsPayload({ ...draft, apiKey: ' sk-new ' }, PROVIDERS);
  assert.equal(withSecret.ok && withSecret.voiceTtsSecret, 'sk-new');

  const cleared = buildVoiceTtsPayload({ ...draft, clearSecret: true }, PROVIDERS);
  assert.equal(cleared.ok && cleared.voiceTtsSecret, null);
});

test('buildVoiceTtsPayload reports field-specific validation errors', () => {
  const base = createVoiceTtsDraft(defaultVoiceTtsConfig());
  const badUrl = buildVoiceTtsPayload(
    { ...base, baseUrl: 'http://remote.example.com/v1?x=1' },
    PROVIDERS,
  );
  assert.deepEqual(badUrl.ok ? null : badUrl.error, {
    field: 'baseUrl',
    messageKey: 'settings.voiceTtsInvalidBaseUrl',
  });

  const badChars = buildVoiceTtsPayload({ ...base, autoPlayMaxChars: '12.5' }, PROVIDERS);
  assert.deepEqual(badChars.ok ? null : badChars.error, {
    field: 'autoPlayMaxChars',
    messageKey: 'settings.voiceTtsInvalidMaxChars',
  });

  const badModel = buildVoiceTtsPayload({ ...base, model: 'bad model' }, PROVIDERS);
  assert.equal(badModel.ok ? null : badModel.error.field, 'model');

  const badCustomVoice = buildVoiceTtsPayload(
    { ...base, customVoiceMode: true, voice: 'bad voice' },
    PROVIDERS,
  );
  assert.equal(badCustomVoice.ok ? null : badCustomVoice.error.field, 'voiceCustom');

  const badLanguage = buildVoiceTtsPayload({ ...base, language: 'zh CN' }, PROVIDERS);
  assert.equal(badLanguage.ok ? null : badLanguage.error.field, 'language');
});

test('voiceTtsDraftSignature changes when test-relevant fields or secret change', () => {
  const draft = createVoiceTtsDraft(defaultVoiceTtsConfig());
  const initial = voiceTtsDraftSignature(draft);
  assert.equal(initial, voiceTtsConfigSignature(normalizeVoiceTtsConfig(defaultVoiceTtsConfig())));
  assert.notEqual(initial, voiceTtsDraftSignature({ ...draft, voice: 'Puck' }));
  assert.notEqual(
    initial,
    voiceTtsDraftSignature({ ...draft, baseUrl: 'http://127.0.0.1:7862/v1' }),
  );
  assert.notEqual(initial, voiceTtsDraftSignature({ ...draft, apiKey: 'sk-test' }));
  assert.notEqual(initial, voiceTtsDraftSignature({ ...draft, clearSecret: true }));
  assert.equal(voiceTtsDraftSignature({ ...draft, apiKey: '  ' }), initial);
});

test('countVoiceTtsDraftChanges counts persisted field and credential changes', () => {
  const baseline = normalizeVoiceTtsConfig(defaultVoiceTtsConfig());
  const draft = createVoiceTtsDraft(baseline);
  assert.equal(countVoiceTtsDraftChanges(draft, baseline), 0);
  assert.equal(countVoiceTtsDraftChanges({ ...draft, autoPlay: true }, baseline), 1);
  assert.equal(
    countVoiceTtsDraftChanges({ ...draft, autoPlay: true, speed: 1.25, apiKey: 'sk' }, baseline),
    3,
  );
  assert.equal(countVoiceTtsDraftChanges({ ...draft, clearSecret: true }, baseline), 1);
});

test('changeVoiceTtsEngine resets engine defaults and provider compatibility', () => {
  const draft = createVoiceTtsDraft({
    ...defaultVoiceTtsConfig(),
    engine: 'google-gemini',
    providerId: 'google',
  });
  const next = changeVoiceTtsEngine(draft, 'openai-compatible', PROVIDERS);
  assert.equal(next.engine, 'openai-compatible');
  assert.equal(next.providerId, CUSTOM_TTS_PROVIDER_VALUE);
  assert.equal(next.model, 'auto');
  assert.equal(next.voice, 'alloy');
  assert.equal(next.customVoiceMode, false);

  const back = changeVoiceTtsEngine(
    { ...next, providerId: CUSTOM_TTS_PROVIDER_VALUE },
    'volcengine-agent-plan',
    PROVIDERS,
  );
  assert.equal(back.providerId, CUSTOM_TTS_PROVIDER_VALUE);
  assert.equal(back.voice, 'zh_female_vv_uranus_bigtts');

  const swapped = changeVoiceTtsEngine(draft, 'volcengine-agent-plan', PROVIDERS);
  assert.equal(swapped.providerId, 'ark');
  assert.equal(swapped.model, 'seed-tts-2.0');
});
