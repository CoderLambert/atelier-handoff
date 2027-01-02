/**
 * @file 验证统一模型路由解析、运行环境构建、侧聊路由键与主任务协议守卫。
 * @implementation 在未绑定外部引擎的会话中验证供应商启停、网关协议、路由隔离、凭据环境与存储。
 * @updated 2027-01-02T11:25:00+08:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chmod, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  AppError,
  type AppConfig,
  type ProviderEndpoint,
  type Run,
  type Session,
} from '../../shared/types.js';
import { createGatewayService } from '../../server/modules/gateway/service.js';
import {
  resolveEffectiveModelRoute,
  resolveProviderToken,
} from '../../server/modules/providers/resolver.js';
import { ProviderSecretStore } from '../../server/modules/providers/secret-store.js';
import { redactSecrets } from '../../server/infra/tools/secret-redaction.js';
import { createRunStarter } from '../../server/modules/runs/create-run.js';
import { RunEnvironment } from '../../server/modules/runs/run-environment.js';
import { sideChatRouteKey } from '../../server/modules/providers/side-chat-route.js';

function baseConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    gateway: 'http://127.0.0.1:8787',
    managedGateway: true,
    managedGatewayRouteId: 'route-managed-1',
    magpieEnabled: false,
    model: 'claude-sonnet-4-5',
    maxTurns: 25,
    timeoutMs: 60_000,
    providers: [],
    ...overrides,
  };
}

test('resolveEffectiveModelRoute handles custom providers, disabled state, Magpie, and primary gateway', () => {
  const deepseekProvider: ProviderEndpoint = {
    id: 'deepseek',
    name: 'DeepSeek Direct',
    enabled: true,
    protocol: 'anthropic-messages',
    baseUrl: 'https://api.deepseek.com/anthropic',
    authScheme: 'x-api-key',
    apiKeyEnv: 'TEST_UNIFIED_DEEPSEEK_KEY',
    discovery: 'static',
    models: ['deepseek-flash'],
  };
  const disabledLiteLlm: ProviderEndpoint = {
    id: 'litellm',
    name: 'Local LiteLLM',
    enabled: false,
    protocol: 'openai-chat',
    baseUrl: 'http://127.0.0.1:4000',
    authScheme: 'bearer',
    discovery: 'openai-models',
    models: [],
  };
  const defaults = baseConfig({ providers: [deepseekProvider, disabledLiteLlm] });

  const enabledRoute = resolveEffectiveModelRoute(defaults, {
    model: 'deepseek:deepseek-flash',
    effort: 'high',
  });
  assert.equal(enabledRoute.ok, true);
  assert.equal(enabledRoute.config.gateway, 'https://api.deepseek.com/anthropic');
  assert.equal(enabledRoute.config.managedGateway, false);
  assert.equal(enabledRoute.config.effort, 'high');
  assert.equal(enabledRoute.target.providerKind, 'provider');
  assert.equal(enabledRoute.target.providerId, 'deepseek');
  assert.equal(enabledRoute.target.upstreamModelId, 'deepseek-flash');
  assert.equal(enabledRoute.target.protocol, 'anthropic-messages');
  assert.equal(enabledRoute.target.profile.contextWindow, undefined);

  const disabledRoute = resolveEffectiveModelRoute(defaults, { model: 'litellm:gpt-4.1' });
  assert.equal(disabledRoute.ok, false);
  assert.equal(disabledRoute.code, 'PROVIDER_DISABLED');
  assert.equal(disabledRoute.status, 409);

  const invalidProviderModel = resolveEffectiveModelRoute(defaults, {
    model: 'deepseek:bad model id with spaces',
  });
  assert.equal(invalidProviderModel.ok, false);
  assert.equal(invalidProviderModel.code, 'PROVIDER_UNAVAILABLE');
  assert.equal(invalidProviderModel.status, 400);

  const magpieDisabled = resolveEffectiveModelRoute(defaults, {
    model: 'magpie:claude-sonnet-4-5',
    magpieOrigin: 'http://127.0.0.1:9001',
  });
  assert.equal(magpieDisabled.ok, false);
  assert.equal(magpieDisabled.code, 'MAGPIE_DISABLED');
  assert.equal(magpieDisabled.status, 409);

  const magpieEnabled = resolveEffectiveModelRoute(baseConfig({ magpieEnabled: true }), {
    model: 'magpie:claude-sonnet-4-5',
    magpieOrigin: 'http://127.0.0.1:9001',
  });
  assert.equal(magpieEnabled.ok, true);
  assert.equal(magpieEnabled.config.gateway, 'http://127.0.0.1:9001');
  assert.equal(magpieEnabled.config.managedGateway, false);
  assert.equal(magpieEnabled.target.providerKind, 'magpie');
  assert.equal(magpieEnabled.target.upstreamModelId, 'claude-sonnet-4-5');

  const magpieMissingOrigin = resolveEffectiveModelRoute(baseConfig({ magpieEnabled: true }), {
    model: 'magpie:claude-sonnet-4-5',
  });
  assert.equal(magpieMissingOrigin.ok, false);
  assert.equal(magpieMissingOrigin.code, 'MAGPIE_UNAVAILABLE');
  assert.equal(magpieMissingOrigin.status, 400);

  const primaryRoute = resolveEffectiveModelRoute(defaults, { model: 'claude-sonnet-4-5' });
  assert.equal(primaryRoute.ok, true);
  assert.equal(primaryRoute.config.gateway, 'http://127.0.0.1:8787');
  assert.equal(primaryRoute.config.managedGateway, true);
  assert.equal(primaryRoute.target.providerKind, 'shunt');
});

test('RunEnvironment.prepare maps custom provider authScheme and auto-compact window', async () => {
  const tempRoot = await mkdtemp(join(tmpdir(), 'atelier-run-env-'));
  const prevXKey = process.env.TEST_ENV_DEEPSEEK_KEY;
  const prevBearer = process.env.TEST_ENV_LITELLM_KEY;
  process.env.TEST_ENV_DEEPSEEK_KEY = 'sk-deepseek-secret';
  process.env.TEST_ENV_LITELLM_KEY = 'sk-litellm-bearer';

  try {
    const deepseekProvider: ProviderEndpoint = {
      id: 'deepseek',
      name: 'DeepSeek Direct',
      enabled: true,
      protocol: 'anthropic-messages',
      baseUrl: 'https://api.deepseek.com/anthropic',
      authScheme: 'x-api-key',
      apiKeyEnv: 'TEST_ENV_DEEPSEEK_KEY',
      discovery: 'static',
      models: ['deepseek-flash'],
    };
    const bearerProvider: ProviderEndpoint = {
      id: 'litellm',
      name: 'LiteLLM',
      enabled: true,
      protocol: 'anthropic-messages',
      baseUrl: 'http://127.0.0.1:4000',
      authScheme: 'bearer',
      apiKeyEnv: 'TEST_ENV_LITELLM_KEY',
      discovery: 'openai-models',
      models: [],
    };

    const envXKey = new RunEnvironment({
      native: false,
      sdkDirectory: join(tempRoot, 'sdk-xkey'),
      event: () => {},
    });
    const preparedXKey = await envXKey.prepare({
      config: baseConfig({
        gateway: deepseekProvider.baseUrl,
        managedGateway: false,
        model: 'deepseek:deepseek-flash',
        providers: [deepseekProvider],
      }),
      modelId: 'deepseek-flash',
      resolvedContext: {
        contextWindow: 1_048_576,
        autoCompactWindow: 786_432,
        source: 'models-dev',
      },
      signal: new AbortController().signal,
      skills: [],
      automaticSkills: [],
    });
    assert.equal(preparedXKey.env.ANTHROPIC_BASE_URL, 'https://api.deepseek.com/anthropic');
    assert.equal(preparedXKey.env.ANTHROPIC_API_KEY, 'sk-deepseek-secret');
    assert.equal(preparedXKey.env.ANTHROPIC_AUTH_TOKEN, '');
    assert.equal(preparedXKey.env.ANTHROPIC_MODEL, 'deepseek-flash');
    assert.equal(preparedXKey.env.CLAUDE_CODE_AUTO_COMPACT_WINDOW, '786432');
    await envXKey.dispose(async () => undefined);

    const envBearer = new RunEnvironment({
      native: false,
      sdkDirectory: join(tempRoot, 'sdk-bearer'),
      event: () => {},
    });
    const preparedBearer = await envBearer.prepare({
      config: baseConfig({
        gateway: bearerProvider.baseUrl,
        managedGateway: false,
        model: 'litellm:claude-sonnet-4-5',
        providers: [bearerProvider],
      }),
      modelId: 'claude-sonnet-4-5',
      signal: new AbortController().signal,
      skills: [],
      automaticSkills: [],
    });
    assert.equal(preparedBearer.env.ANTHROPIC_BASE_URL, 'http://127.0.0.1:4000');
    assert.equal(preparedBearer.env.ANTHROPIC_AUTH_TOKEN, 'sk-litellm-bearer');
    assert.equal(preparedBearer.env.ANTHROPIC_API_KEY, '');
    await envBearer.dispose(async () => undefined);
  } finally {
    if (prevXKey === undefined) delete process.env.TEST_ENV_DEEPSEEK_KEY;
    else process.env.TEST_ENV_DEEPSEEK_KEY = prevXKey;
    if (prevBearer === undefined) delete process.env.TEST_ENV_LITELLM_KEY;
    else process.env.TEST_ENV_LITELLM_KEY = prevBearer;
    await rm(tempRoot, { recursive: true, force: true });
  }
});

test('sideChatRouteKey isolates custom providers, allows remote HTTPS providers, and rejects unsafe HTTP', () => {
  const remoteHttpsProvider: ProviderEndpoint = {
    id: 'deepseek',
    name: 'DeepSeek',
    enabled: true,
    protocol: 'anthropic-messages',
    baseUrl: 'https://api.deepseek.com/anthropic',
    authScheme: 'x-api-key',
    discovery: 'static',
    models: ['deepseek-flash'],
  };
  const unsafeHttpProvider: ProviderEndpoint = {
    id: 'unsafe',
    name: 'Unsafe Remote',
    enabled: true,
    protocol: 'anthropic-messages',
    baseUrl: 'http://api.example.com',
    authScheme: 'bearer',
    discovery: 'static',
    models: ['m1'],
  };

  const providerKey = sideChatRouteKey({
    gateway: 'https://api.deepseek.com/anthropic',
    managedGateway: false,
    model: 'deepseek:deepseek-flash',
    providers: [remoteHttpsProvider],
  });
  const managedKey = sideChatRouteKey({
    gateway: 'http://127.0.0.1:8787',
    managedGateway: true,
    managedGatewayRouteId: 'route-1',
    model: 'claude-sonnet-4-5',
    providers: [remoteHttpsProvider],
  });
  const magpieKey = sideChatRouteKey({
    gateway: 'http://127.0.0.1:9001',
    managedGateway: false,
    model: 'magpie:claude-sonnet-4-5',
    providers: [remoteHttpsProvider],
  });
  const externalKey = sideChatRouteKey({
    gateway: 'http://127.0.0.1:9001',
    managedGateway: false,
    model: 'claude-sonnet-4-5',
    providers: [remoteHttpsProvider],
  });
  const unsafeKey = sideChatRouteKey({
    gateway: 'http://api.example.com',
    managedGateway: false,
    model: 'unsafe:m1',
    providers: [unsafeHttpProvider],
  });

  assert.ok(providerKey);
  assert.ok(managedKey);
  assert.ok(magpieKey);
  assert.ok(externalKey);
  assert.notEqual(providerKey, managedKey);
  assert.notEqual(providerKey, magpieKey);
  assert.notEqual(magpieKey, externalKey);
  assert.equal(unsafeKey, null);
});

test('createRunStarter enforces unified provider enabled and protocol guards and skips Shunt probe for custom providers', async () => {
  const session: Session = {
    id: 'sess-1',
    projectId: null,
    sdkSessionId: null,
    title: 'Provider Test',
    status: 'active',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    draft: { text: '', mode: 'readonly', contextPaths: [], attachmentIds: [] },
  };
  const providers: ProviderEndpoint[] = [
    {
      id: 'deepseek',
      name: 'DeepSeek Anthropic',
      enabled: true,
      protocol: 'anthropic-messages',
      baseUrl: 'https://api.deepseek.com/anthropic',
      authScheme: 'x-api-key',
      discovery: 'static',
      models: ['deepseek-flash'],
    },
    {
      id: 'litellm',
      name: 'LiteLLM Chat',
      enabled: true,
      protocol: 'openai-chat',
      baseUrl: 'http://127.0.0.1:4000',
      authScheme: 'bearer',
      discovery: 'openai-models',
      models: ['gpt-4.1'],
    },
    {
      id: 'disabled-p',
      name: 'Disabled Provider',
      enabled: false,
      protocol: 'anthropic-messages',
      baseUrl: 'https://api.example.com/anthropic',
      authScheme: 'bearer',
      discovery: 'static',
      models: ['m1'],
    },
  ];

  let startedRun: Run | undefined;
  let gatewayProbeCalls = 0;
  const runs = new Map<string, Run>();

  const store = {
    get(table: string, id: string) {
      if (table === 'sessions' && id === session.id) return session;
      if (table === 'runs' && runs.has(id)) return runs.get(id)!;
      throw new Error(`unexpected store.get(${table}, ${id})`);
    },
    list() {
      return [];
    },
    update(_table: string, _id: string, patch: Partial<Session>) {
      return { ...session, ...patch };
    },
    put<T>(table: string, value: T) {
      if (table === 'runs') runs.set((value as unknown as Run).id, value as unknown as Run);
      return value;
    },
    event() {},
    transaction<T>(fn: () => T) {
      return fn();
    },
    gitWorktrees: { forSession: () => undefined },
    runReceipts: { find: () => undefined, insert: () => {} },
    sideChats: { get: () => undefined, update: () => undefined },
    repos: {
      interop: { binding: () => undefined },
      list: () => [],
      projectSessionRefs: { listProjectIdsBySession: () => [], has: () => false },
    },
  };

  const start = createRunStarter({
    store: store as unknown as Parameters<typeof createRunStarter>[0]['store'],
    worktrees: {
      directory: () => '',
      resolveSession: async () => '',
      assertUnlocked: () => {},
    },
    files: {
      attachmentFile: () => {
        throw new Error('unused');
      },
      attachmentContent: () => {
        throw new Error('unused');
      },
    },
    agents: {
      requireReady: () => {
        throw new Error('unused');
      },
    },
    extensions: {
      get: () => {
        throw new Error('unused');
      },
      resolve: () => ({ prompt: '', used: [], mcp: [], env: {} }),
    },
    inheritance: {
      snapshot: () => ({
        view: { enabled: false, projectMode: 'follow' as const, items: [] },
        local: new Map(),
      }),
    },
    skills: {
      resolve: () => ({ skills: [], automaticSkills: [], notices: [] }),
    } as unknown as Parameters<typeof createRunStarter>[0]['skills'],
    browserAccess: { read: () => ({ enabled: false }) } as unknown as Parameters<
      typeof createRunStarter
    >[0]['browserAccess'],
    runner: {
      start(run: Run) {
        startedRun = run;
      },
    },
    gateway: {
      effectiveConfig: () => baseConfig({ providers }),
      connection: async () => {
        gatewayProbeCalls += 1;
        return { available: false, message: 'shunt down' };
      },
      magpie: undefined,
      requireMagpieEnabled: () => {
        throw new AppError('MAGPIE_DISABLED', 'disabled', 409);
      },
    },
    messageQueue: {
      receipt: () => undefined,
      enqueue: () => {
        throw new Error('unused');
      },
      hasPending: () => false,
      pending: () => undefined,
      consume: () => {},
      resume: () => {},
    },
    nativeExecution: false,
    probeGateway: true,
    isShuttingDown: () => false,
    isSessionDeleting: () => false,
    sameSessionRunning: () => false,
    assertExecutionSlot: () => {},
    insertionAction: () => undefined,
    queueChanged: () => {},
    wakeQueue: () => {},
  });

  await assert.rejects(
    () =>
      start(session.id, {
        text: 'hello',
        mode: 'readonly',
        model: 'disabled-p:m1',
        idempotencyKey: randomUUID(),
      }),
    (error: unknown) =>
      error instanceof AppError && error.code === 'PROVIDER_DISABLED' && error.status === 409,
  );

  const bridged = await start(session.id, {
    text: 'hello openai chat',
    mode: 'readonly',
    model: 'litellm:gpt-4.1',
    idempotencyKey: randomUUID(),
  });
  assert.ok('run' in bridged && bridged.run);
  assert.equal(bridged.run.config.model, 'litellm:gpt-4.1');
  assert.equal(bridged.run.config.gateway, 'http://127.0.0.1:4000');

  const result = await start(session.id, {
    text: 'hello deepseek',
    mode: 'readonly',
    model: 'deepseek:deepseek-flash',
    idempotencyKey: randomUUID(),
  });
  assert.ok('run' in result && result.run);
  assert.equal(result.run.config.model, 'deepseek:deepseek-flash');
  assert.equal(result.run.config.gateway, 'https://api.deepseek.com/anthropic');
  assert.equal(result.run.config.managedGateway, false);
  assert.equal(startedRun?.id, result.run.id);
  assert.equal(gatewayProbeCalls, 0);
});

test('ProviderSecretStore persists direct API keys with 0600 permissions, overrides env var, redacts logs, and never leaks to AppConfig', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-provider-secrets-'));
  const prevEnv = process.env.TEST_FALLBACK_DS_KEY;
  process.env.TEST_FALLBACK_DS_KEY = 'env-fallback-key';
  const secretStore = new ProviderSecretStore(dir);

  try {
    let savedConfig = baseConfig();
    const gateway = createGatewayService({
      settings: {
        config: () => savedConfig,
        setConfig: (next) => {
          savedConfig = next;
        },
      },
      nativeExecution: false,
      providerSecrets: secretStore,
    });

    const deepseek: ProviderEndpoint = {
      id: 'deepseek',
      name: 'DeepSeek',
      enabled: true,
      protocol: 'anthropic-messages',
      baseUrl: 'https://api.deepseek.com/anthropic',
      authScheme: 'bearer',
      apiKeyEnv: 'TEST_FALLBACK_DS_KEY',
      discovery: 'static',
      models: ['deepseek-flash'],
    };

    gateway.update({
      providers: [deepseek],
      providerSecrets: { deepseek: 'direct-secret-value-9981' },
    });

    // Plaintext key must never be stored in AppConfig.
    assert.equal('providerSecrets' in savedConfig, false);
    assert.equal(JSON.stringify(savedConfig).includes('direct-secret-value-9981'), false);

    // Direct stored secret takes precedence over apiKeyEnv and is redacted automatically.
    assert.equal(resolveProviderToken(deepseek), 'direct-secret-value-9981');
    assert.equal(
      redactSecrets('Authorization failed for direct-secret-value-9981', 'diagnostic').includes(
        'direct-secret-value-9981',
      ),
      false,
    );

    // File permissions are restricted to owner read/write (0600).
    const fileInfo = await stat(join(dir, 'provider-secrets.json'));
    assert.equal(fileInfo.mode & 0o777, 0o600);

    // Reloading from disk restores the saved key.
    const reloaded = new ProviderSecretStore(dir, { registerGlobal: false });
    assert.equal(reloaded.get('deepseek'), 'direct-secret-value-9981');
    reloaded.dispose();

    // configInfo exposes only boolean status, never plaintext.
    const info = await gateway.configInfo();
    assert.deepEqual(info.providerSecrets, { deepseek: true });
    assert.equal(JSON.stringify(info).includes('direct-secret-value-9981'), false);

    // Clearing the direct key falls back to apiKeyEnv.
    gateway.update({ providerSecrets: { deepseek: null } });
    assert.equal(resolveProviderToken(deepseek), 'env-fallback-key');
    assert.deepEqual((await gateway.configInfo()).providerSecrets, {});

    // Deleting a provider prunes its stored key.
    gateway.update({ providerSecrets: { deepseek: 'direct-secret-again' } });
    assert.equal(secretStore.has('deepseek'), true);
    gateway.update({ providers: [] });
    assert.equal(secretStore.has('deepseek'), false);

    gateway.dispose();
  } finally {
    secretStore.dispose();
    if (prevEnv === undefined) delete process.env.TEST_FALLBACK_DS_KEY;
    else process.env.TEST_FALLBACK_DS_KEY = prevEnv;
    await rm(dir, { recursive: true, force: true });
  }
});

test('ProviderSecretStore quarantines a corrupt secret file instead of silently overwriting it', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-provider-secrets-corrupt-'));
  const corrupted = '{"formatVersion":1,"secrets":';
  try {
    await writeFile(join(dir, 'provider-secrets.json'), corrupted);
    const store = new ProviderSecretStore(dir, { registerGlobal: false });
    try {
      assert.equal(store.lastLoadIssue, 'corrupt');
      assert.equal(store.has('deepseek'), false);

      const backup = (await readdir(dir)).find((name) =>
        name.startsWith('provider-secrets.json.corrupt-'),
      );
      assert.ok(backup);
      assert.equal(await readFile(join(dir, backup), 'utf8'), corrupted);

      store.applyUpdates({ deepseek: 'fresh-secret' });
      assert.equal(store.get('deepseek'), 'fresh-secret');
      assert.ok((await readdir(dir)).includes(backup));

      const reloaded = new ProviderSecretStore(dir, { registerGlobal: false });
      try {
        assert.equal(reloaded.lastLoadIssue, undefined);
        assert.equal(reloaded.get('deepseek'), 'fresh-secret');
      } finally {
        reloaded.dispose();
      }
    } finally {
      store.dispose();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('GatewayService rolls back provider secrets when config persistence fails', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-provider-secrets-rollback-'));
  const secretStore = new ProviderSecretStore(dir, { registerGlobal: false });
  secretStore.applyUpdates({ deepseek: 'old-secret' });
  const savedConfig = baseConfig();
  const gateway = createGatewayService({
    settings: {
      config: () => savedConfig,
      setConfig: () => {
        throw new Error('disk full');
      },
    },
    nativeExecution: false,
    providerSecrets: secretStore,
  });
  const deepseek: ProviderEndpoint = {
    id: 'deepseek',
    name: 'DeepSeek',
    enabled: true,
    protocol: 'anthropic-messages',
    baseUrl: 'https://api.deepseek.com/anthropic',
    authScheme: 'bearer',
    discovery: 'static',
    models: ['deepseek-flash'],
  };
  try {
    assert.throws(
      () =>
        gateway.update({
          providers: [deepseek],
          providerSecrets: { deepseek: 'new-secret' },
        }),
      /disk full/u,
    );
    assert.equal(secretStore.get('deepseek'), 'old-secret');
    assert.deepEqual(savedConfig.providers, []);
  } finally {
    gateway.dispose();
    await rm(dir, { recursive: true, force: true });
  }
});

test('ProviderSecretStore leaves unreadable secret files in place and refuses overwrite', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-provider-secrets-unreadable-'));
  const secretPath = join(dir, 'provider-secrets.json');
  try {
    await writeFile(
      secretPath,
      JSON.stringify({ formatVersion: 1, secrets: { deepseek: 'keep-me' } }),
      { mode: 0o600 },
    );
    await chmod(secretPath, 0o000);
    const store = new ProviderSecretStore(dir, { registerGlobal: false });
    try {
      assert.equal(store.lastLoadIssue, 'unreadable');
      assert.deepEqual(await readdir(dir), ['provider-secrets.json']);
      assert.throws(
        () => store.applyUpdates({ deepseek: 'overwrite-attempt' }),
        (error: unknown) =>
          error instanceof AppError && error.code === 'PROVIDER_SECRETS_UNAVAILABLE',
      );
    } finally {
      store.dispose();
    }
  } finally {
    await chmod(secretPath, 0o600).catch(() => undefined);
    await rm(dir, { recursive: true, force: true });
  }
});
