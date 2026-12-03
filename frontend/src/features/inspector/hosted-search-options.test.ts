/**
 * @file 验证托管搜索提供商下拉选项的构建规则。
 * @implementation 覆盖「自动」首项、服务端条目透传与空列表降级，确保显式选择与自动路由在 UI 层可区分。
 * @updated 2026-12-03T23:10:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { AUTO_HOSTED_PROVIDER_VALUE, buildHostedSearchOptions } from './hosted-search-options';

test('buildHostedSearchOptions prepends the automatic choice and keeps server entries ordered', () => {
  const options = buildHostedSearchOptions(
    [
      { id: 'agent-plan', name: '火山方舟 Agent Plan', protocol: 'anthropic-messages' },
      { id: 'google-gemini', name: 'Google Gemini', protocol: 'google-gemini' },
    ],
    '自动（跟随当前模型）',
  );

  assert.deepEqual(options, [
    { value: AUTO_HOSTED_PROVIDER_VALUE, label: '自动（跟随当前模型）' },
    { value: 'agent-plan', label: '火山方舟 Agent Plan (agent-plan)' },
    { value: 'google-gemini', label: 'Google Gemini (google-gemini)' },
  ]);
  assert.equal(AUTO_HOSTED_PROVIDER_VALUE, '__auto__');
});

test('buildHostedSearchOptions degrades to the automatic choice when no provider is eligible', () => {
  const options = buildHostedSearchOptions([], 'Auto');
  assert.deepEqual(options, [{ value: '__auto__', label: 'Auto' }]);
});
