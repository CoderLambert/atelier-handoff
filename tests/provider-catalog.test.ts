/**
 * @file 验证共享声明式提供商目录、版本化 OpenAI 路径解析、Ollama /api/show 上下文发现与 models.dev 目录联动。
 * @implementation 覆盖火山方舟标准版 /api/v3、阿里云百炼 /compatible-mode/v1、智谱 /api/paas/v4、Ollama /api/show（含 num_ctx 与 404 短路）及目录级联解析。
 * @updated 2026-12-05T01:34:00+08:00
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test from 'node:test';
import {
  ARK_PLAN_BASE_URL,
  DASHSCOPE_BASE_URL,
  findProviderCatalogEntryById,
  OLLAMA_BASE_URL,
  PROVIDER_CATALOG,
  resolveCatalogModelsDevIds,
  VOLCENGINE_BASE_URL,
  type ProviderEndpoint,
} from '#shared/types.js';
import {
  discoverSingleProvider,
  parseOllamaShowContextWindow,
  resolveChatCompletionsEndpoint,
  resolveDiscoveryEndpoint,
} from '#server/modules/providers/index.js';

test('shared provider catalog maps Volcengine (Plan & Standard), DashScope, Zhipu, DeepSeek, and Ollama', () => {
  assert.equal(findProviderCatalogEntryById('agent-plan')?.presetKey, 'ark-plan');
  assert.equal(findProviderCatalogEntryById('ark-plan')?.baseUrl, ARK_PLAN_BASE_URL);
  assert.equal(findProviderCatalogEntryById('volcengine')?.baseUrl, VOLCENGINE_BASE_URL);
  assert.equal(findProviderCatalogEntryById('dashscope')?.baseUrl, DASHSCOPE_BASE_URL);
  assert.equal(findProviderCatalogEntryById('alibaba-cn')?.presetKey, 'dashscope');
  assert.equal(findProviderCatalogEntryById('ollama')?.baseUrl, OLLAMA_BASE_URL);
  assert.equal(findProviderCatalogEntryById('zhipu')?.presetKey, 'zhipu');
  assert.equal(findProviderCatalogEntryById('deepseek')?.presetKey, 'deepseek');

  assert.deepEqual(
    resolveCatalogModelsDevIds({
      providerId: 'agent-plan',
      host: 'ark.cn-beijing.volces.com',
      pathname: '/api/plan',
    }),
    ['volcengine-coding-plan', 'volcengine'],
  );
  assert.deepEqual(
    resolveCatalogModelsDevIds({
      providerId: 'volcengine',
      host: 'ark.cn-beijing.volces.com',
      pathname: '/api/v3',
    }),
    ['volcengine', 'volcengine-coding-plan'],
  );
  assert.deepEqual(
    resolveCatalogModelsDevIds({
      providerId: 'dashscope',
      host: 'dashscope.aliyuncs.com',
      pathname: '/compatible-mode/v1',
    }),
    ['alibaba-cn', 'alibaba', 'alibaba-coding-plan-cn'],
  );
  assert.ok(PROVIDER_CATALOG.length >= 11);
});

test('resolveChatCompletionsEndpoint and resolveDiscoveryEndpoint preserve /v3, /v4, and /compatible-mode/v1 paths', () => {
  assert.equal(
    resolveChatCompletionsEndpoint('https://ark.cn-beijing.volces.com/api/v3')?.href,
    'https://ark.cn-beijing.volces.com/api/v3/chat/completions',
  );
  assert.equal(
    resolveDiscoveryEndpoint('https://ark.cn-beijing.volces.com/api/v3', 'openai-models')?.href,
    'https://ark.cn-beijing.volces.com/api/v3/models',
  );
  assert.equal(
    resolveChatCompletionsEndpoint('https://open.bigmodel.cn/api/paas/v4')?.href,
    'https://open.bigmodel.cn/api/paas/v4/chat/completions',
  );
  assert.equal(
    resolveDiscoveryEndpoint('https://open.bigmodel.cn/api/paas/v4', 'openai-models')?.href,
    'https://open.bigmodel.cn/api/paas/v4/models',
  );
  assert.equal(
    resolveChatCompletionsEndpoint(DASHSCOPE_BASE_URL)?.href,
    'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions',
  );
  assert.equal(
    resolveDiscoveryEndpoint(DASHSCOPE_BASE_URL, 'openai-models')?.href,
    'https://dashscope.aliyuncs.com/compatible-mode/v1/models',
  );
  assert.equal(
    resolveDiscoveryEndpoint(OLLAMA_BASE_URL, 'openai-models')?.href,
    'http://127.0.0.1:11434/v1/models',
  );
  assert.equal(
    resolveDiscoveryEndpoint('https://openrouter.ai/api', 'openai-models')?.href,
    'https://openrouter.ai/api/v1/models',
  );
});

test('Ollama /api/show discovery extracts real model_info context_length and num_ctx overrides', async () => {
  assert.equal(
    parseOllamaShowContextWindow({ model_info: { 'qwen3.context_length': 40_960 } }),
    40_960,
  );
  assert.equal(
    parseOllamaShowContextWindow({
      parameters: 'temperature 0.6\nnum_ctx 65536\n',
      model_info: { 'qwen3.context_length': 131_072 },
    }),
    65_536,
  );

  let showCalls = 0;
  const server = createServer((req, res) => {
    if (req.url === '/v1/models') {
      res.setHeader('content-type', 'application/json');
      res.end(
        JSON.stringify({
          data: [
            { id: 'qwen3:32b', object: 'model', owned_by: 'library' },
            { id: 'llama3.3:70b', object: 'model', owned_by: 'library' },
          ],
        }),
      );
      return;
    }
    if (req.url === '/api/show' && req.method === 'POST') {
      showCalls += 1;
      const chunks: Buffer[] = [];
      req.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
      req.on('end', () => {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as { name?: string };
        res.setHeader('content-type', 'application/json');
        if (body.name === 'qwen3:32b') {
          res.end(JSON.stringify({ model_info: { 'qwen3.context_length': 40_960 } }));
        } else {
          res.end(
            JSON.stringify({
              parameters: 'num_ctx 32768',
              model_info: { 'llama.context_length': 131_072 },
            }),
          );
        }
      });
      return;
    }
    res.statusCode = 404;
    res.end();
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  assert.ok(addr && typeof addr !== 'string');
  try {
    const endpoint: ProviderEndpoint = {
      id: 'ollama',
      name: 'Ollama',
      enabled: true,
      protocol: 'openai-chat',
      baseUrl: `http://127.0.0.1:${addr.port}/v1`,
      authScheme: 'none',
      discovery: 'openai-models',
    };
    const result = await discoverSingleProvider(endpoint);
    assert.equal(result.discovery.status, 'ready');
    assert.equal(showCalls, 2);
    const qwen = result.models.find((m) => m.id === 'ollama:qwen3:32b');
    const llama = result.models.find((m) => m.id === 'ollama:llama3.3:70b');
    assert.equal(qwen?.capabilities?.contextWindow, 40_960);
    assert.equal(qwen?.capabilities?.contextWindowSource, 'provider');
    assert.equal(llama?.capabilities?.contextWindow, 32_768);
    assert.equal(llama?.capabilities?.contextWindowSource, 'provider');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
