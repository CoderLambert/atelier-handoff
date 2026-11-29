/**
 * @file 验证 ModelCapabilities.imageInput 默认判定、目录透传与后端发送强校验闭环。
 * @implementation 覆盖 DeepSeek Flash/V4 Pro 与未知模型状态、附件归属优先校验，以及服务端网关能力解析与队列派发。
 * @updated 2026-11-29T20:20:00+08:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import {
  AppError,
  defaultModelCapabilities,
  modelSupportsImageInput,
  resolveImageInputCapability,
  type GatewayModelCatalog,
} from '../shared/types.js';
import { createRunStarter } from '../server/modules/runs/create-run.js';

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
      runReceipts: { find: () => undefined },
      repos: { runs: { findActiveBySession: () => undefined } },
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
        gateway: 'http://127.0.0.1:3001',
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
      error instanceof AppError && error.code === 'CONTEXT_DENIED' && error.status === 409,
  );
});
