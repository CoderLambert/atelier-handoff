/**
 * @file 验证设置页模型提供方预设草稿，重点覆盖火山方舟 Agent Plan 订阅接入。
 * @implementation 断言预设的协议、订阅专属 Base URL、鉴权与静态模型清单，防止误用按量计费的 /api/v3。
 * @updated 2026-12-03T22:15:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { providerEndpointSchema } from '@shared/types';
import { ARK_PLAN_BASE_URL, draftFromPreset } from './provider-presets';

test('Agent Plan preset binds the subscription Anthropic endpoint and static models', () => {
  const draft = draftFromPreset('ark-plan');
  assert.equal(draft.id, 'ark-plan');
  assert.equal(draft.protocol, 'anthropic-messages');
  assert.equal(draft.baseUrl, ARK_PLAN_BASE_URL);
  assert.equal(draft.baseUrl, 'https://ark.cn-beijing.volces.com/api/plan');
  assert.equal(draft.authScheme, 'bearer');
  assert.equal(draft.apiKeyEnv, 'ARK_API_KEY');
  assert.equal(draft.discovery, 'static');
  assert.equal(draft.preset, 'ark-plan');
  assert.ok(!draft.baseUrl.includes('/api/v3'));

  const models = draft.modelsText.split(/[\s,]+/u).filter(Boolean);
  assert.ok(models.includes('ark-code-latest'));
  assert.ok(models.includes('deepseek-v4.1-flash'));
  assert.ok(models.includes('kimi-k3.1-pro'));
  assert.ok(models.length <= 200);

  const parsed = providerEndpointSchema.safeParse({
    id: draft.id,
    name: draft.name,
    enabled: draft.enabled,
    protocol: draft.protocol,
    baseUrl: draft.baseUrl,
    authScheme: draft.authScheme,
    apiKeyEnv: draft.apiKeyEnv,
    discovery: draft.discovery,
    models,
  });
  assert.equal(parsed.success, true);
});

test('existing presets keep their own protocol and base URL', () => {
  const zhipu = draftFromPreset('zhipu');
  assert.equal(zhipu.protocol, 'anthropic-messages');
  assert.equal(zhipu.baseUrl, 'https://open.bigmodel.cn/api/anthropic');

  const openai = draftFromPreset('openai');
  assert.equal(openai.protocol, 'openai-responses');
  assert.equal(openai.baseUrl, 'https://api.openai.com/v1');
});
