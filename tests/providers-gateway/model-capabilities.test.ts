/**
 * @file 验证 ModelCapabilities.imageInput 默认判定、目录透传与后端发送强校验闭环。
 * @implementation 在未绑定外部引擎的会话中验证模型目录、附件归属、网关能力解析和排队派发。
 * @updated 2027-01-02T11:25:00+08:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import {
  AppError,
  defaultModelCapabilities,
  modelSupportsImageInput,
  resolveImageInputCapability,
  type GatewayModelCatalog,
} from '../../shared/types.js';
import { createGatewayService } from '../../server/modules/gateway/service.js';
import { createRunStarter } from '../../server/modules/runs/create-run.js';

test('defaultModelCapabilities and resolveImageInputCapability distinguish supported, unsupported, and unknown models', () => {
  assert.equal(resolveImageInputCapability('claude-sonnet-4-5'), 'supported');
  assert.equal(resolveImageInputCapability('gpt-5'), 'supported');
  assert.equal(resolveImageInputCapability('deepseek-flash'), 'supported');
  assert.equal(resolveImageInputCapability('magpie:deepseek-flash'), 'supported');

  assert.equal(resolveImageInputCapability('deepseek-v4-pro'), 'unsupported');
  assert.equal(resolveImageInputCapability('magpie:deepseek-v4-pro'), 'unsupported');
  assert.equal(resolveImageInputCapability('deepseek-reasoner'), 'unsupported');
  assert.equal(resolveImageInputCapability('magpie:deepseek-chat'), 'unsupported');
  assert.equal(resolveImageInputCapability('deepseek-r1-0528'), 'unsupported');

  // Unrecognized models stay 'unknown' rather than falsely reporting verified support.
  assert.equal(resolveImageInputCapability('custom-unlisted-model'), 'unknown');
  assert.equal(defaultModelCapabilities('custom-unlisted-model').imageInput, undefined);
  assert.equal(modelSupportsImageInput('custom-unlisted-model'), true);
  assert.equal(modelSupportsImageInput('deepseek-flash'), true);
  assert.equal(modelSupportsImageInput('deepseek-v4-pro'), false);
});

test('modelSupportsImageInput prefers explicit catalog capabilities over defaults', () => {
  const catalog: Pick<GatewayModelCatalog, 'models'> = {
    models: [
      { id: 'custom-text-model', capabilities: { imageInput: false } },
      { id: 'deepseek-v4-pro', capabilities: { imageInput: true } },
    ],
  };

  assert.equal(resolveImageInputCapability('custom-text-model', catalog), 'unsupported');
  assert.equal(modelSupportsImageInput('custom-text-model', catalog), false);
  assert.equal(resolveImageInputCapability('deepseek-v4-pro', catalog), 'supported');
  assert.equal(modelSupportsImageInput('deepseek-v4-pro', catalog), true);
  assert.equal(resolveImageInputCapability('unlisted-vendor-model', catalog), 'unknown');
});

function buildStarter(options: {
  model: string;
  gatewayUrl?: string;
  attachment: { id: string; sessionId: string; mime: string; removed?: boolean };
  sessionId: string;
  resolveModelCapabilities?: Parameters<typeof createRunStarter>[0]['resolveModelCapabilities'];
}) {
  const projectId = randomUUID();
  return createRunStarter({
    store: {
      get: (table: string, id: string) => {
        if (table === 'sessions')
          return {
            id: options.sessionId,
            projectId,
            status: 'active',
            draft: {
              text: '',
              mode: 'readonly',
              contextPaths: [],
              attachmentIds: [],
            },
          };
        if (table === 'projects') return { id: projectId, path: '/tmp/project', available: true };
        if (table === 'attachments' && id === options.attachment.id)
          return {
            id: options.attachment.id,
            sessionId: options.attachment.sessionId,
            name: 'file.png',
            mime: options.attachment.mime,
            removed: options.attachment.removed ?? false,
          };
        throw new Error(`unexpected store.get(${table}, ${id})`);
      },
      list: () => [],
      update: () => {},
      put: () => {},
      event: () => {},
      transaction: <T>(fn: () => T) => fn(),
      gitWorktrees: { forSession: () => undefined },
      sideChats: { get: () => undefined },
      runReceipts: { find: () => undefined },
      repos: {
        interop: { binding: () => undefined },
        runs: { findActiveBySession: () => undefined },
        projectSessionRefs: { listProjectIdsBySession: () => [projectId] },
      },
    } as never,
    worktrees: {
      resolveSession: async () => '/tmp/project',
      assertUnlocked: () => {},
    } as never,
    files: {} as never,
    agents: { requireReady: () => {} } as never,
    extensions: {
      get: () => undefined,
      resolve: () => ({ used: [], skills: [], mcpServers: {}, skillScope: '' }),
    } as never,
    inheritance: { snapshot: () => ({ view: { items: [] }, local: new Map() }) } as never,
    skills: {
      context: () => ({ installed: [], local: [] }),
      automatic: () => '',
      resolveRun: () => ({ skills: [], scope: '' }),
    } as never,
    browserAccess: { read: () => ({ enabled: false }) } as never,
    runner: { start: () => {} } as never,
    gateway: {
      effectiveConfig: () => ({
        gateway: options.gatewayUrl ?? 'http://127.0.0.1:3001',
        model: options.model,
        maxTurns: 20,
        timeoutMs: 60_000,
      }),
      connection: async () => ({ available: true, message: 'ok' }),
      magpie: undefined,
      requireMagpieEnabled: () => {},
    },
    messageQueue: {
      receipt: () => undefined,
      enqueue: () => {
        throw new Error('should not enqueue unsupported image attachment');
      },
      hasPending: () => false,
      pending: () => undefined,
      consume: () => {},
      resume: () => {},
    } as never,
    nativeExecution: false,
    probeGateway: false,
    isShuttingDown: () => false,
    isSessionDeleting: () => false,
    sameSessionRunning: () => false,
    assertExecutionSlot: () => {},
    insertionAction: () => undefined,
    queueChanged: () => {},
    wakeQueue: () => {},
    resolveModelCapabilities: options.resolveModelCapabilities,
  });
}

test('createRunStarter rejects image attachments for deepseek-v4-pro and gateway-declared false models', async () => {
  const sessionId = randomUUID();
  const attachmentId = randomUUID();

  const starterDefault = buildStarter({
    sessionId,
    model: 'deepseek-v4-pro',
    attachment: { id: attachmentId, sessionId, mime: 'image/png' },
  });
  await assert.rejects(
    () =>
      starterDefault(sessionId, {
        text: 'look at this screenshot',
        mode: 'readonly',
        idempotencyKey: randomUUID(),
        attachmentIds: [attachmentId],
      }),
    (error: unknown) =>
      error instanceof AppError &&
      error.code === 'MODEL_IMAGE_INPUT_UNSUPPORTED' &&
      error.status === 400,
  );

  // Gateway explicitly declares imageInput: false for a normally-capable model.
  let seenGateway: string | undefined;
  const starterDeclaredFalse = buildStarter({
    sessionId,
    model: 'claude-sonnet-4-5',
    attachment: { id: attachmentId, sessionId, mime: 'image/jpeg' },
    resolveModelCapabilities: async (_model, cfg) => {
      seenGateway = cfg?.gateway;
      return { imageInput: false };
    },
  });
  await assert.rejects(
    () =>
      starterDeclaredFalse(sessionId, {
        text: 'look at this screenshot',
        mode: 'readonly',
        idempotencyKey: randomUUID(),
        attachmentIds: [attachmentId],
      }),
    (error: unknown) =>
      error instanceof AppError &&
      error.code === 'MODEL_IMAGE_INPUT_UNSUPPORTED' &&
      error.status === 400,
  );
  assert.equal(seenGateway, 'http://127.0.0.1:3001');
});

test('createRunStarter validates attachment ownership before checking model image capability', async () => {
  const sessionId = randomUUID();
  const otherSessionId = randomUUID();
  const attachmentId = randomUUID();

  const starter = buildStarter({
    sessionId,
    model: 'deepseek-v4-pro',
    attachment: { id: attachmentId, sessionId: otherSessionId, mime: 'image/png' },
  });

  await assert.rejects(
    () =>
      starter(sessionId, {
        text: 'steal attachment from another session',
        mode: 'readonly',
        idempotencyKey: randomUUID(),
        attachmentIds: [attachmentId],
      }),
    (error: unknown) =>
      error instanceof AppError && error.code === 'CONTEXT_DENIED' && error.status === 403,
  );
});

test('transient gateway catalog 503 preserves known imageInput: false across direct send and queued dispatch, without leaking across routes', async (t) => {
  let routeMode: 'ready' | '503' | 'partial-missing' = 'ready';
  const serverA = createServer((req, res) => {
    if (req.url === '/routes') {
      if (routeMode === '503') {
        res.writeHead(503, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'temporarily unavailable' }));
        return;
      }
      if (routeMode === 'partial-missing') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            data: [
              { model: 'other-gateway-model', provider: 'custom', image_input: true },
              { model: '', provider: 'broken' },
            ],
            routers: [],
          }),
        );
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          data: [{ model: 'custom-gateway-model', provider: 'custom', image_input: false }],
          routers: [],
        }),
      );
      return;
    }
    res.writeHead(404).end();
  });
  const serverB = createServer((req, res) => {
    if (req.url === '/routes') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          data: [{ model: 'custom-gateway-model', provider: 'custom', image_input: true }],
          routers: [],
        }),
      );
      return;
    }
    res.writeHead(404).end();
  });
  await new Promise<void>((resolve) => serverA.listen(0, '127.0.0.1', resolve));
  await new Promise<void>((resolve) => serverB.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise<void>((resolve) => serverA.close(() => resolve()));
    await new Promise<void>((resolve) => serverB.close(() => resolve()));
  });

  const originA = `http://127.0.0.1:${(serverA.address() as AddressInfo).port}`;
  const originB = `http://127.0.0.1:${(serverB.address() as AddressInfo).port}`;
  let currentConfig = {
    gateway: originA,
    model: 'custom-gateway-model',
    maxTurns: 20,
    timeoutMs: 60_000,
  };
  const gateway = createGatewayService({
    settings: {
      config: () => currentConfig,
      setConfig: (next) => {
        currentConfig = next;
      },
    },
    nativeExecution: false,
    catalogCacheTtlMs: 1,
  });
  t.after(() => gateway.dispose());

  // 1. Initial discovery learns imageInput: false for custom-gateway-model on route A.
  const firstCatalog = await gateway.models(false);
  assert.equal(firstCatalog.discovery.routes.status, 'ready');
  assert.deepEqual(await gateway.resolveModelCapabilities('custom-gateway-model'), {
    imageInput: false,
  });

  // 2. Transient 503 during refresh must NOT wipe known imageInput: false restriction.
  routeMode = '503';
  const degraded = await gateway.models(true);
  assert.equal(degraded.discovery.routes.status, 'unavailable');
  assert.deepEqual(await gateway.resolveModelCapabilities('custom-gateway-model'), {
    imageInput: false,
  });

  // Both direct send and queued dispatch (pending intent) still reject image attachment.
  const sessionId = randomUUID();
  const attachmentId = randomUUID();
  const starter = buildStarter({
    sessionId,
    model: 'custom-gateway-model',
    gatewayUrl: originA,
    attachment: { id: attachmentId, sessionId, mime: 'image/png' },
    resolveModelCapabilities: (modelId, cfg) => gateway.resolveModelCapabilities(modelId, cfg),
  });
  await assert.rejects(
    () =>
      starter(sessionId, {
        text: 'direct send during 503',
        mode: 'readonly',
        idempotencyKey: randomUUID(),
        attachmentIds: [attachmentId],
      }),
    (error: unknown) =>
      error instanceof AppError &&
      error.code === 'MODEL_IMAGE_INPUT_UNSUPPORTED' &&
      error.status === 400,
  );
  await assert.rejects(
    () =>
      starter(sessionId, {}, null, {
        id: randomUUID(),
        sessionId,
        body_hash: 'hash-1',
        intent: {
          request: {
            text: 'queued dispatch during 503',
            mode: 'readonly',
            idempotencyKey: randomUUID(),
            contextPaths: [],
            attachmentIds: [attachmentId],
            extensionSelections: [],
          },
          model: 'custom-gateway-model',
          scope: '',
          executor: 'project-v1',
        },
      } as never),
    (error: unknown) =>
      error instanceof AppError &&
      error.code === 'MODEL_IMAGE_INPUT_UNSUPPORTED' &&
      error.status === 400,
  );

  // 2b. Unrelated config update (maxTurns) during 503 outage must NOT wipe known restrictions on the same route.
  gateway.update({ maxTurns: 30 });
  assert.deepEqual(await gateway.resolveModelCapabilities('custom-gateway-model'), {
    imageInput: false,
  });
  await assert.rejects(
    () =>
      starter(sessionId, {
        text: 'direct send after unrelated maxTurns update during 503',
        mode: 'readonly',
        idempotencyKey: randomUUID(),
        attachmentIds: [attachmentId],
      }),
    (error: unknown) =>
      error instanceof AppError &&
      error.code === 'MODEL_IMAGE_INPUT_UNSUPPORTED' &&
      error.status === 400,
  );

  // 2c. After cache TTL expires, a partial catalog omitting target model must still preserve known imageInput: false.
  routeMode = 'partial-missing';
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(await gateway.resolveModelCapabilities('custom-gateway-model'), {
    imageInput: false,
  });
  await assert.rejects(
    () =>
      starter(sessionId, {}, null, {
        id: randomUUID(),
        sessionId,
        body_hash: 'hash-partial',
        intent: {
          request: {
            text: 'queued dispatch during partial catalog refresh',
            mode: 'readonly',
            idempotencyKey: randomUUID(),
            contextPaths: [],
            attachmentIds: [attachmentId],
            extensionSelections: [],
          },
          model: 'custom-gateway-model',
          scope: '',
          executor: 'project-v1',
        },
      } as never),
    (error: unknown) =>
      error instanceof AppError &&
      error.code === 'MODEL_IMAGE_INPUT_UNSUPPORTED' &&
      error.status === 400,
  );

  // 3. Switching to a different route clears old route restrictions and reads new route capabilities.
  gateway.update({ gateway: originB });
  assert.deepEqual(await gateway.resolveModelCapabilities('custom-gateway-model'), {
    imageInput: true,
  });
});
