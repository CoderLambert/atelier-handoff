/**
 * @file 验证 Provider 表单草稿的 fastModel/subagentModel 校验、空值清理与候选模型归集逻辑。
 * @implementation 覆盖草稿回填、合法档位持久化、留空清除不发送空串、含空格非法 ID 拦截及已发现/静态模型合并去重。
 * @updated 2026-12-14T15:10:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { ProviderEndpoint } from '@shared/types';
import { draftFromPreset, draftFromProvider } from '../../provider-presets';
import { collectProviderModelSuggestions, validateProviderDraft } from '../provider-draft-helpers';

const BASE_PROVIDER: ProviderEndpoint = {
  id: 'deepseek',
  name: 'DeepSeek',
  enabled: true,
  protocol: 'deepseek',
  baseUrl: 'https://api.deepseek.com',
  authScheme: 'bearer',
  apiKeyEnv: 'DEEPSEEK_API_KEY',
  discovery: 'openai-models',
  fastModel: 'deepseek-chat',
  subagentModel: 'deepseek-reasoner',
};

test('draftFromProvider hydrates fastModel and subagentModel and defaults missing fields to empty strings', () => {
  const withTiers = draftFromProvider(BASE_PROVIDER);
  assert.equal(withTiers.fastModel, 'deepseek-chat');
  assert.equal(withTiers.subagentModel, 'deepseek-reasoner');

  const withoutTiers = draftFromProvider({
    ...BASE_PROVIDER,
    fastModel: undefined,
    subagentModel: undefined,
  });
  assert.equal(withoutTiers.fastModel, '');
  assert.equal(withoutTiers.subagentModel, '');
});

test('validateProviderDraft persists trimmed fastModel and subagentModel and omits them when cleared', () => {
  const baseDraft = draftFromPreset('deepseek');
  const saved = validateProviderDraft(
    {
      ...baseDraft,
      fastModel: '  deepseek-chat  ',
      subagentModel: ' deepseek-reasoner ',
    },
    [],
    '__new__',
  );
  assert.equal(saved.ok, true);
  if (!saved.ok) return;
  assert.equal(saved.endpoint.fastModel, 'deepseek-chat');
  assert.equal(saved.endpoint.subagentModel, 'deepseek-reasoner');

  const cleared = validateProviderDraft(
    {
      ...draftFromProvider(BASE_PROVIDER),
      fastModel: '   ',
      subagentModel: '',
    },
    [BASE_PROVIDER],
    BASE_PROVIDER.id,
  );
  assert.equal(cleared.ok, true);
  if (!cleared.ok) return;
  assert.equal('fastModel' in cleared.endpoint, false);
  assert.equal('subagentModel' in cleared.endpoint, false);
});

test('validateProviderDraft rejects fastModel or subagentModel containing whitespace', () => {
  const baseDraft = draftFromPreset('deepseek');
  const invalidFast = validateProviderDraft(
    { ...baseDraft, fastModel: 'deepseek chat' },
    [],
    '__new__',
  );
  assert.deepEqual(invalidFast, { ok: false, errorKey: 'settings.providerInvalid' });

  const invalidSubagent = validateProviderDraft(
    { ...baseDraft, subagentModel: 'deepseek\treasoner' },
    [],
    '__new__',
  );
  assert.deepEqual(invalidSubagent, { ok: false, errorKey: 'settings.providerInvalid' });
});

test('collectProviderModelSuggestions merges discovered provider models and static models without duplicates', () => {
  const suggestions = collectProviderModelSuggestions(
    'deepseek',
    'deepseek-chat, deepseek-v4-mini',
    [
      { id: 'deepseek:deepseek-chat' },
      { id: 'deepseek:deepseek-reasoner' },
      { id: 'openai:gpt-4o-mini' },
    ],
  );
  assert.deepEqual(suggestions, ['deepseek-chat', 'deepseek-reasoner', 'deepseek-v4-mini']);
});

test('validateProviderDraft preserves existing modelContextWindows when editing a provider', () => {
  const withWindows: ProviderEndpoint = {
    ...BASE_PROVIDER,
    modelContextWindows: { 'deepseek-chat': 131_072 },
  };
  const updated = validateProviderDraft(
    { ...draftFromProvider(withWindows), fastModel: 'deepseek-v4-flash' },
    [withWindows],
    withWindows.id,
  );
  assert.equal(updated.ok, true);
  if (!updated.ok) return;
  assert.deepEqual(updated.endpoint.modelContextWindows, { 'deepseek-chat': 131_072 });
  assert.equal(updated.endpoint.fastModel, 'deepseek-v4-flash');
});
