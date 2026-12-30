/**
 * @file 验证设置页模型提供方预设草稿与共享提供商目录（火山方舟标准版/Agent Plan、阿里云百炼、Ollama、智谱、DeepSeek）。
 * @implementation 断言各主流提供商预设的协议、端点地址、鉴权、发现模式及 Schema 合法性，防止订阅端点与标准按量端点混淆，并校验 Agent Plan 静态兜底清单保持最小集合。
 * @updated 2026-12-25T15:05:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { providerEndpointSchema } from '@shared/types';
import {
  ARK_PLAN_BASE_URL,
  DASHSCOPE_BASE_URL,
  draftFromPreset,
  OLLAMA_BASE_URL,
  PROVIDER_CATALOG,
  VOLCENGINE_BASE_URL,
} from '../provider-presets';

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
  assert.ok(models.includes('minimax-m4'));
  // Static fallback only carries models.dev-uncovered entries; the rest come from the live directory.
  assert.ok(!models.includes('deepseek-v4.1-flash'));
  assert.ok(models.length <= 10);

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

test('Volcengine Standard, DashScope, Ollama, Zhipu, and DeepSeek presets produce valid endpoints', () => {
  const volcengine = draftFromPreset('volcengine');
  assert.equal(volcengine.id, 'volcengine');
  assert.equal(volcengine.protocol, 'openai-chat');
  assert.equal(volcengine.baseUrl, VOLCENGINE_BASE_URL);
  assert.equal(volcengine.discovery, 'openai-models');

  const dashscope = draftFromPreset('dashscope');
  assert.equal(dashscope.id, 'dashscope');
  assert.equal(dashscope.protocol, 'openai-chat');
  assert.equal(dashscope.baseUrl, DASHSCOPE_BASE_URL);
  assert.equal(dashscope.apiKeyEnv, 'DASHSCOPE_API_KEY');
  assert.equal(dashscope.discovery, 'openai-models');

  const ollama = draftFromPreset('ollama');
  assert.equal(ollama.id, 'ollama');
  assert.equal(ollama.protocol, 'openai-chat');
  assert.equal(ollama.baseUrl, OLLAMA_BASE_URL);
  assert.equal(ollama.authScheme, 'none');
  assert.equal(ollama.apiKeyEnv, '');
  assert.equal(ollama.discovery, 'openai-models');

  const zhipu = draftFromPreset('zhipu');
  assert.equal(zhipu.protocol, 'anthropic-messages');
  assert.equal(zhipu.baseUrl, 'https://open.bigmodel.cn/api/anthropic');

  const deepseek = draftFromPreset('deepseek');
  assert.equal(deepseek.protocol, 'deepseek');
  assert.equal(deepseek.baseUrl, 'https://api.deepseek.com');

  const openai = draftFromPreset('openai');
  assert.equal(openai.protocol, 'openai-responses');
  assert.equal(openai.baseUrl, 'https://api.openai.com/v1');

  for (const entry of PROVIDER_CATALOG) {
    const draft = draftFromPreset(entry.presetKey);
    const parsed = providerEndpointSchema.safeParse({
      id: draft.id,
      name: draft.name,
      enabled: draft.enabled,
      protocol: draft.protocol,
      baseUrl: draft.baseUrl,
      authScheme: draft.authScheme,
      ...(draft.apiKeyEnv ? { apiKeyEnv: draft.apiKeyEnv } : {}),
      discovery: draft.discovery,
      ...(draft.modelsText ? { models: draft.modelsText.split(/[\s,]+/u).filter(Boolean) } : {}),
    });
    assert.equal(
      parsed.success,
      true,
      `preset ${entry.presetKey} must satisfy providerEndpointSchema`,
    );
  }
});
