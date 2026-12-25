/**
 * @file 验证零硬编码上下文窗口解析、全协议窗口字段提取与 models.dev 目录缓存水合。
 * @implementation 覆盖 readLiveContextWindow、ETag 304 与离线磁盘缓存、方舟/智谱/代理路由匹配、静态发现合并 catalog 兜底与 models.dev 目录并标注来源、优先级覆写链（suffix > config > provider > models-dev > default）及 RunEnvironment 下发。
 * @updated 2026-12-25T15:05:00+08:00
 */
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  autoCompactWindowForProfile,
  resolveEffectiveContextWindow,
  type AppConfig,
  type ProviderEndpoint,
} from '#shared/types.js';
import { createGatewayService } from '#server/modules/gateway/service.js';
import {
  createModelsDevCatalog,
  discoverSingleProvider,
  readLiveContextWindow,
  readLiveMaxOutputTokens,
} from '#server/modules/providers/index.js';
import { RunEnvironment } from '#server/modules/runs/run-environment.js';

function startJsonServer(
  handler: (req: { url: string; headers: Record<string, string | string[] | undefined> }) => {
    status?: number;
    headers?: Record<string, string>;
    body?: unknown;
  },
) {
  return new Promise<{ url: string; close: () => Promise<void> }>((resolve, reject) => {
    const server = createServer((req, res) => {
      const reply = handler({ url: req.url ?? '/', headers: req.headers });
      res.statusCode = reply.status ?? 200;
      if (reply.headers) {
        for (const [k, v] of Object.entries(reply.headers)) res.setHeader(k, v);
      }
      if (reply.status === 304 || reply.body === undefined) {
        res.end();
        return;
      }
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(reply.body));
    });
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') {
        reject(new Error('unexpected server address'));
        return;
      }
      resolve({
        url: `http://127.0.0.1:${addr.port}`,
        close: () => new Promise<void>((done) => server.close(() => done())),
      });
    });
  });
}

test('readLiveContextWindow extracts top-level, nested, and limit fields without guessing', () => {
  assert.equal(readLiveContextWindow({ id: 'a', context_window: 262_144 }), 262_144);
  assert.equal(readLiveContextWindow({ id: 'b', max_input_tokens: 200_000 }), 200_000);
  assert.equal(readLiveContextWindow({ id: 'c', max_model_len: 131_072 }), 131_072);
  assert.equal(
    readLiveContextWindow({ id: 'd', top_provider: { context_length: 1_048_576 } }),
    1_048_576,
  );
  assert.equal(
    readLiveContextWindow({ id: 'e', capabilities: { contextWindow: 512_000 } }),
    512_000,
  );
  assert.equal(
    readLiveContextWindow({
      id: 'f',
      limit: { context: 256_000, input: 224_000, output: 131_072 },
    }),
    224_000,
  );
  assert.equal(
    readLiveMaxOutputTokens({
      id: 'f',
      limit: { context: 256_000, input: 224_000, output: 131_072 },
    }),
    131_072,
  );
  assert.equal(readLiveContextWindow({ id: 'plain-openai-row', owned_by: 'openai' }), undefined);
});

test('autoCompactWindowForProfile is monotonically non-decreasing across all context tiers', () => {
  assert.equal(autoCompactWindowForProfile({ contextWindow: undefined }), 200_000);
  assert.equal(autoCompactWindowForProfile({ contextWindow: 128_000 }), 128_000);
  assert.equal(autoCompactWindowForProfile({ contextWindow: 200_000 }), 200_000);
  assert.equal(autoCompactWindowForProfile({ contextWindow: 224_000 }), 200_000);
  assert.equal(autoCompactWindowForProfile({ contextWindow: 256_000 }), 200_000);
  assert.equal(autoCompactWindowForProfile({ contextWindow: 400_000 }), 300_000);
  assert.equal(autoCompactWindowForProfile({ contextWindow: 1_000_000 }), 786_432);
  assert.equal(autoCompactWindowForProfile({ contextWindow: 1_048_576 }), 786_432);
});

test('models.dev catalog caches compact index on disk, honors ETag 304, and survives offline restarts', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-models-dev-'));
  let requests = 0;
  let lastIfNoneMatch: string | undefined;
  let nowMs = 1_000_000;
  let serveOffline = false;

  const samplePayload = {
    'volcengine-coding-plan': {
      api: 'https://ark.cn-beijing.volces.com/api/coding/v3',
      models: {
        'doubao-seed-2.1-pro': {
          id: 'doubao-seed-2.1-pro',
          limit: { context: 1_024_000, output: 256_000 },
          reasoning: true,
          tool_call: true,
          modalities: { input: ['text', 'image', 'video'], output: ['text'] },
        },
        'doubao-seed-2.0-mini': {
          id: 'doubao-seed-2.0-mini',
          limit: { context: 256_000, input: 224_000, output: 131_072 },
          reasoning: true,
          tool_call: true,
        },
      },
    },
    anthropic: {
      models: {
        'claude-sonnet-5': {
          id: 'claude-sonnet-5',
          limit: { context: 1_000_000, output: 128_000 },
        },
      },
    },
  };

  const server = await startJsonServer(({ headers }) => {
    requests += 1;
    lastIfNoneMatch =
      typeof headers['if-none-match'] === 'string' ? headers['if-none-match'] : undefined;
    if (serveOffline) return { status: 503 };
    if (lastIfNoneMatch === 'W/"v1"') return { status: 304, headers: { etag: 'W/"v1"' } };
    return { status: 200, headers: { etag: 'W/"v1"' }, body: samplePayload };
  });

  try {
    const catalog = createModelsDevCatalog({
      cacheDir: dir,
      url: `${server.url}/api.json`,
      ttlMs: 10_000,
      fetchEnabled: true,
      now: () => nowMs,
    });

    const pro = await catalog.lookup({
      modelId: 'doubao-seed-2.1-pro',
      providerId: 'agent-plan',
      baseUrl: 'https://ark.cn-beijing.volces.com/api/plan',
      protocol: 'anthropic-messages',
    });
    assert.equal(pro?.contextWindow, 1_024_000);
    assert.equal(pro?.contextWindowSource, 'models-dev');
    assert.equal(pro?.imageInput, true);

    const mini = await catalog.lookup({
      modelId: 'doubao-seed-2.0-mini',
      providerId: 'agent-plan',
      baseUrl: 'https://ark.cn-beijing.volces.com/api/plan',
    });
    assert.equal(mini?.contextWindow, 224_000);

    // Unknown dynamic router alias must stay undefined (never guessed)
    const router = await catalog.lookup({
      modelId: 'ark-code-latest',
      providerId: 'agent-plan',
      baseUrl: 'https://ark.cn-beijing.volces.com/api/plan',
    });
    assert.equal(router, undefined);

    // Loopback proxy scans canonical first-party providers by exact ID
    const proxied = await catalog.lookup({
      modelId: 'claude-sonnet-5',
      baseUrl: 'http://127.0.0.1:3001',
    });
    assert.equal(proxied?.contextWindow, 1_000_000);
    assert.equal(requests, 1);

    // Persisted disk file exists
    const persisted = JSON.parse(await readFile(join(dir, 'models-dev-index.json'), 'utf8')) as {
      etag?: string;
    };
    assert.equal(persisted.etag, 'W/"v1"');

    // Expire TTL and warm -> sends If-None-Match and handles 304
    nowMs += 20_000;
    await catalog.warm();
    assert.equal(requests, 2);
    assert.equal(lastIfNoneMatch, 'W/"v1"');

    // Restart with offline upstream -> loads from disk cache cleanly
    serveOffline = true;
    const coldRestart = createModelsDevCatalog({
      cacheDir: dir,
      url: `${server.url}/api.json`,
      ttlMs: 10_000,
      fetchEnabled: true,
      now: () => nowMs + 5_000,
    });
    const cachedHit = await coldRestart.lookup({
      modelId: 'doubao-seed-2.1-pro',
      baseUrl: 'https://ark.cn-beijing.volces.com/api/plan',
    });
    assert.equal(cachedHit?.contextWindow, 1_024_000);
  } finally {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('gateway resolveContextWindow enforces suffix > config > provider > models-dev > default and feeds RunEnvironment', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-ctx-precedence-'));
  const liveProviderServer = await startJsonServer(() => ({
    body: {
      data: [
        { id: 'live-model', object: 'model', max_input_tokens: 131_072 },
        { id: 'no-window-model', object: 'model' },
      ],
    },
  }));
  const modelsDevServer = await startJsonServer(() => ({
    body: {
      'volcengine-coding-plan': {
        api: 'https://ark.cn-beijing.volces.com/api/coding/v3',
        models: {
          'doubao-seed-2.1-pro': {
            id: 'doubao-seed-2.1-pro',
            limit: { context: 1_024_000, output: 256_000 },
          },
          'no-window-model': {
            id: 'no-window-model',
            limit: { context: 512_000, output: 64_000 },
          },
        },
      },
      openai: {
        models: {
          'live-model': {
            id: 'live-model',
            limit: { context: 999_000, output: 64_000 },
          },
        },
      },
    },
  }));

  try {
    const modelsDev = createModelsDevCatalog({
      cacheDir: dir,
      url: `${modelsDevServer.url}/api.json`,
      fetchEnabled: true,
    });
    const liveProvider: ProviderEndpoint = {
      id: 'local-live',
      name: 'Local Live',
      enabled: true,
      protocol: 'anthropic-messages',
      baseUrl: liveProviderServer.url,
      authScheme: 'none',
      discovery: 'openai-models',
      modelContextWindows: { 'configured-model': 400_000 },
    };
    const arkPlan: ProviderEndpoint = {
      id: 'agent-plan',
      name: 'Ark Plan',
      enabled: true,
      protocol: 'anthropic-messages',
      baseUrl: 'https://ark.cn-beijing.volces.com/api/plan',
      authScheme: 'none',
      discovery: 'static',
      models: ['ark-code-latest', 'doubao-seed-2.1-pro'],
    };

    const discovered = await discoverSingleProvider(liveProvider, undefined, modelsDev);
    const liveEntry = discovered.models.find((m) => m.id === 'local-live:live-model');
    assert.equal(liveEntry?.capabilities?.contextWindow, 131_072);
    assert.equal(liveEntry?.capabilities?.contextWindowSource, 'provider');

    const config: AppConfig = {
      gateway: 'http://127.0.0.1:3001',
      model: 'agent-plan:ark-code-latest',
      providers: [liveProvider, arkPlan],
      limitExecution: false,
      maxTurns: 20,
      timeoutMs: 120_000,
    };
    const gateway = createGatewayService({
      settings: { config: () => config, setConfig: () => {} },
      nativeExecution: true,
      modelsDev,
    });

    // 1. Live provider API wins over models.dev
    const fromProvider = await gateway.resolveContextWindow('local-live:live-model', config);
    assert.deepEqual(fromProvider, {
      contextWindow: 131_072,
      autoCompactWindow: 131_072,
      source: 'provider',
    });

    // 2. Provider config override wins over discovery & models.dev
    const fromConfig = await gateway.resolveContextWindow('local-live:configured-model', config);
    assert.deepEqual(fromConfig, {
      contextWindow: 400_000,
      autoCompactWindow: 300_000,
      source: 'config',
    });

    // 3. Explicit suffix wins over everything
    const fromSuffix = await gateway.resolveContextWindow('local-live:live-model[1m]', config);
    assert.deepEqual(fromSuffix, {
      contextWindow: 1_000_000,
      autoCompactWindow: 786_432,
      source: 'suffix',
    });

    // 4. Static provider hydrated dynamically via models.dev
    const fromModelsDev = await gateway.resolveContextWindow(
      'agent-plan:doubao-seed-2.1-pro',
      config,
    );
    assert.deepEqual(fromModelsDev, {
      contextWindow: 1_024_000,
      autoCompactWindow: 786_432,
      source: 'models-dev',
    });

    // 5. Unknown dynamic router alias falls back to safe default
    const fromDefault = await gateway.resolveContextWindow('agent-plan:ark-code-latest', config);
    assert.deepEqual(fromDefault, {
      autoCompactWindow: 200_000,
      source: 'default',
    });

    // 6. RunEnvironment passes resolvedContext.autoCompactWindow to SDK env
    const sdkDir = join(dir, 'sdk');
    const envPrep = new RunEnvironment({
      native: false,
      sdkDirectory: sdkDir,
      event: () => {},
    });
    try {
      const { env } = await envPrep.prepare({
        config: { ...config, model: 'local-live:live-model' },
        modelId: 'live-model',
        resolvedContext: fromProvider,
        signal: new AbortController().signal,
        skills: [],
        automaticSkills: [],
      });
      assert.equal(env.CLAUDE_CODE_AUTO_COMPACT_WINDOW, '131072');
    } finally {
      await envPrep.dispose(async () => undefined);
    }

    // Sanity check direct helper precedence
    assert.deepEqual(
      resolveEffectiveContextWindow({
        modelId: 'any-model[200k]',
        configuredContextWindow: 400_000,
        discoveredContextWindow: 1_000_000,
        discoveredSource: 'provider',
      }),
      { contextWindow: 200_000, autoCompactWindow: 200_000, source: 'suffix' },
    );
  } finally {
    await liveProviderServer.close();
    await modelsDevServer.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('static discovery merges models.dev directory models, dedupes, and keeps static aliases', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-static-merge-'));
  const server = await startJsonServer(() => ({
    body: {
      'volcengine-coding-plan': {
        api: 'https://ark.cn-beijing.volces.com/api/plan',
        models: {
          'doubao-seed-2.1-pro': {
            limit: { context: 1_024_000, output: 256_000 },
            reasoning: true,
            tool_call: true,
          },
          'deepseek-v4.1-flash-1214': {
            limit: { context: 1_048_576, output: 393_216 },
            reasoning: true,
            tool_call: true,
          },
        },
      },
      volcengine: {
        models: {
          'deepseek-v4-1-flash-261214': { limit: { context: 1_048_576 } },
        },
      },
    },
  }));

  try {
    const modelsDev = createModelsDevCatalog({
      cacheDir: dir,
      url: `${server.url}/api.json`,
      fetchEnabled: true,
    });
    const endpoint: ProviderEndpoint = {
      id: 'agent-plan',
      name: 'Agent Plan',
      enabled: true,
      protocol: 'anthropic-messages',
      baseUrl: 'https://ark.cn-beijing.volces.com/api/plan',
      authScheme: 'bearer',
      discovery: 'static',
      models: ['ark-code-latest', 'doubao-seed-2.1-pro'],
    };

    const discovered = await discoverSingleProvider(endpoint, undefined, modelsDev);
    const ids = discovered.models.map((m) => m.id);
    assert.ok(ids.includes('agent-plan:ark-code-latest'));
    assert.ok(ids.includes('agent-plan:deepseek-v4.1-flash-1214'));
    // Saved config lacks minimax-m4, but the current catalog fallback list supplies it.
    assert.ok(ids.includes('agent-plan:minimax-m4'));
    assert.equal(ids.filter((id) => id === 'agent-plan:doubao-seed-2.1-pro').length, 1);
    // Fallback provider with a different naming scheme must not be mixed in.
    assert.ok(!ids.includes('agent-plan:deepseek-v4-1-flash-261214'));
    assert.equal(discovered.discovery.modelCount, 7);

    const hydrated = discovered.models.find((m) => m.id === 'agent-plan:deepseek-v4.1-flash-1214');
    assert.equal(hydrated?.capabilities?.contextWindow, 1_048_576);
    assert.equal(hydrated?.capabilities?.contextWindowSource, 'models-dev');
    assert.equal(hydrated?.discoveredFrom, 'models-dev');
    assert.equal(
      discovered.models.find((m) => m.id === 'agent-plan:ark-code-latest')?.discoveredFrom,
      'static',
    );
    assert.equal(
      discovered.models.find((m) => m.id === 'agent-plan:minimax-m4')?.discoveredFrom,
      'static',
    );
    assert.equal(
      discovered.models.find((m) => m.id === 'agent-plan:doubao-seed-2.1-pro')?.discoveredFrom,
      'models-dev',
    );

    // Without models.dev the static fallback list still works offline.
    const offline = await discoverSingleProvider(endpoint);
    const offlineIds = offline.models.map((m) => m.id);
    for (const id of [
      'agent-plan:ark-code-latest',
      'agent-plan:doubao-seed-2.1-pro',
      'agent-plan:glm-latest',
      'agent-plan:deepseek-latest',
      'agent-plan:kimi-latest',
      'agent-plan:minimax-m4',
    ]) {
      assert.ok(offlineIds.includes(id), `missing offline model ${id}`);
    }
  } finally {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
});
