/**
 * @file 验证语音识别提供商下拉的协议收窄与失效绑定识别。
 * @implementation 覆盖 Gemini/OpenAI Whisper 协议映射、自动模式全量返回，以及历史绑定指向不兼容或已停用提供商时的陈旧判定。
 * @updated 2026-12-03T23:50:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CUSTOM_STT_PROVIDER_VALUE,
  filterVoiceSttProviders,
  isStaleVoiceSttProvider,
  sttWireProtocolFor,
} from '../voice-stt-options';
import type { VoiceSttProviderEntry } from '@/api/types';

const entries: VoiceSttProviderEntry[] = [
  { id: 'google-gemini', name: 'Google Gemini', protocol: 'google-gemini' },
  { id: 'groq', name: 'Groq', protocol: 'openai-chat' },
  { id: 'openai', name: 'OpenAI', protocol: 'openai-responses' },
];

test('sttWireProtocolFor maps only transcription-capable provider protocols', () => {
  assert.equal(sttWireProtocolFor(entries[0]!), 'google-gemini');
  assert.equal(sttWireProtocolFor(entries[1]!), 'openai-whisper');
  assert.equal(sttWireProtocolFor(entries[2]!), 'openai-whisper');
  assert.equal(
    sttWireProtocolFor({ id: 'agent-plan', name: 'Ark', protocol: 'anthropic-messages' }),
    undefined,
  );
  assert.equal(CUSTOM_STT_PROVIDER_VALUE, '__custom__');
});

test('filterVoiceSttProviders keeps all entries in auto mode and narrows by explicit protocol', () => {
  assert.deepEqual(
    filterVoiceSttProviders(entries, 'auto').map((entry) => entry.id),
    ['google-gemini', 'groq', 'openai'],
  );
  assert.deepEqual(
    filterVoiceSttProviders(entries, 'google-gemini').map((entry) => entry.id),
    ['google-gemini'],
  );
  assert.deepEqual(
    filterVoiceSttProviders(entries, 'openai-whisper').map((entry) => entry.id),
    ['groq', 'openai'],
  );
});

test('isStaleVoiceSttProvider flags only saved bindings absent from the eligible list', () => {
  assert.equal(isStaleVoiceSttProvider(undefined, entries), false);
  assert.equal(isStaleVoiceSttProvider('groq', entries), false);
  assert.equal(isStaleVoiceSttProvider('agent-plan', entries), true);
  assert.equal(isStaleVoiceSttProvider('deepseek', entries), true);
});
