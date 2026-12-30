/**
 * @file 验证托管搜索提供商下拉选项的构建规则。
 * @implementation 覆盖「自动」首项、服务端条目透传与空列表降级，确保显式选择与自动路由在 UI 层可区分。
 * @updated 2026-12-03T23:10:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { ProviderEndpoint } from '@shared/types';
import {
  AUTO_HOSTED_MODEL_VALUE,
  AUTO_HOSTED_PROVIDER_VALUE,
  buildHostedSearchModelOptions,
  buildHostedSearchOptions,
} from '../hosted-search-options';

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

test('buildHostedSearchModelOptions merges catalog and static models and excludes ineligible providers', () => {
  const eligible = [
    { id: 'agent-plan', name: 'Ark', protocol: 'anthropic-messages' },
    { id: 'google-gemini', name: 'Gemini', protocol: 'google-gemini' },
  ];
  const catalogModels = [
    { id: 'doubao-seed-2.1-lite', displayName: 'Doubao Lite', providerId: 'agent-plan' },
    { id: 'ark-code-latest', providerId: 'agent-plan' },
    { id: 'gemini-2.5-flash', providerId: 'google-gemini' },
    { id: 'deepseek-v4-pro', providerId: 'deepseek' },
  ];
  const providerConfigs: ProviderEndpoint[] = [
    {
      id: 'agent-plan',
      name: 'Ark',
      enabled: true,
      protocol: 'anthropic-messages',
      baseUrl: 'https://ark.example/api/plan',
      authScheme: 'bearer',
      discovery: 'static',
      models: ['ark-code-latest', 'glm-5.4'],
    },
    {
      id: 'deepseek',
      name: 'DeepSeek',
      enabled: true,
      protocol: 'deepseek',
      baseUrl: 'https://api.deepseek.com',
      authScheme: 'bearer',
      discovery: 'static',
      models: ['deepseek-v4-pro'],
    },
  ];

  const options = buildHostedSearchModelOptions(catalogModels, eligible, providerConfigs);
  assert.deepEqual(options, [
    {
      value: 'doubao-seed-2.1-lite',
      label: 'Doubao Lite',
      providerId: 'agent-plan',
      providerName: 'Ark',
    },
    {
      value: 'ark-code-latest',
      label: 'ark-code-latest',
      providerId: 'agent-plan',
      providerName: 'Ark',
    },
    {
      value: 'gemini-2.5-flash',
      label: 'gemini-2.5-flash',
      providerId: 'google-gemini',
      providerName: 'Gemini',
    },
    { value: 'glm-5.4', label: 'glm-5.4', providerId: 'agent-plan', providerName: 'Ark' },
  ]);
  assert.equal(AUTO_HOSTED_MODEL_VALUE, '__auto_model__');
  assert.ok(!options.some((option) => option.providerId === 'deepseek'));
});
