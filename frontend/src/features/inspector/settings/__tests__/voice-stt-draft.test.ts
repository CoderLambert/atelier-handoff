/**
 * @file 验证语音识别（STT）设置草稿的显式保存载荷、签名与脏项统计。
 * @implementation 覆盖空字段省略、密钥更新、无效地址拒绝以及草稿变化导致测试签名过期。
 * @updated 2026-12-16T12:00:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildVoiceSttPayload,
  countVoiceSttDraftChanges,
  createVoiceSttDraft,
  normalizeVoiceSttConfig,
  voiceSttConfigSignature,
  voiceSttDraftSignature,
} from '../voice/stt/stt-draft';

test('buildVoiceSttPayload omits blank fields and serializes secrets', () => {
  const draft = createVoiceSttDraft();
  const empty = buildVoiceSttPayload(draft);
  assert.equal(empty.ok, true);
  if (!empty.ok) return;
  assert.deepEqual(empty.voiceStt, { protocol: 'auto' });
  assert.equal(empty.voiceSttSecret, undefined);

  const configuredDraft = {
    ...draft,
    protocol: 'openai-whisper' as const,
    baseUrl: 'http://127.0.0.1:8000/v1',
    model: 'whisper-large-v3-turbo',
    language: 'zh',
    apiKey: ' sk-stt ',
  };
  const configured = buildVoiceSttPayload(configuredDraft);
  assert.equal(configured.ok, true);
  if (!configured.ok) return;
  assert.equal(configured.voiceStt.baseUrl, 'http://127.0.0.1:8000/v1');
  assert.equal(configured.voiceStt.model, 'whisper-large-v3-turbo');
  assert.equal(configured.voiceStt.language, 'zh');
  assert.equal(configured.voiceSttSecret, 'sk-stt');

  const cleared = buildVoiceSttPayload({ ...configuredDraft, clearSecret: true });
  assert.equal(cleared.ok && cleared.voiceSttSecret, null);
});

test('buildVoiceSttPayload rejects invalid remote URL and spaced language', () => {
  const draft = createVoiceSttDraft();
  assert.equal(
    buildVoiceSttPayload({ ...draft, baseUrl: 'http://remote.example.com/v1' }).ok,
    false,
  );
  assert.equal(buildVoiceSttPayload({ ...draft, language: 'zh CN' }).ok, false);
});

test('voiceSttDraftSignature and change count track persisted fields', () => {
  const baseline = normalizeVoiceSttConfig();
  const draft = createVoiceSttDraft(baseline);
  assert.equal(voiceSttDraftSignature(draft), voiceSttConfigSignature(baseline));
  assert.equal(countVoiceSttDraftChanges(draft, baseline), 0);
  assert.notEqual(
    voiceSttDraftSignature({ ...draft, protocol: 'google-gemini' }),
    voiceSttDraftSignature(draft),
  );
  assert.equal(
    countVoiceSttDraftChanges({ ...draft, protocol: 'openai-whisper', apiKey: 'sk' }, baseline),
    2,
  );
});
