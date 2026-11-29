/**
 * @file 验证 ModelCapabilities.imageInput 默认判定与后端发送强校验闭环。
 * @implementation 覆盖模型能力默认值、目录覆盖优先级，以及 createRunStarter 对不支持图片模型的拦截。
 * @updated 2026-11-29T19:45:00+08:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import {
  AppError,
  defaultModelCapabilities,
  modelSupportsImageInput,
  type GatewayModelCatalog,
} from '../shared/types.js';
import { createRunStarter } from '../server/modules/runs/create-run.js';

test('defaultModelCapabilities marks known text-only models false and defaults others true', () => {
  assert.equal(defaultModelCapabilities('claude-sonnet-4-5').imageInput, true);
  assert.equal(defaultModelCapabilities('gpt-5').imageInput, true);
  assert.equal(defaultModelCapabilities('deepseek-reasoner').imageInput, false);
  assert.equal(defaultModelCapabilities('magpie:deepseek-chat').imageInput, false);
  assert.equal(defaultModelCapabilities('deepseek-r1-0528').imageInput, false);
});

test('modelSupportsImageInput prefers explicit catalog capabilities over defaults', () => {
  const catalog: Pick<GatewayModelCatalog, 'models'> = {
    models: [
      { id: 'custom-text-model', capabilities: { imageInput: false } },
      { id: 'deepseek-chat', capabilities: { imageInput: true } },
    ],
  };

  assert.equal(modelSupportsImageInput('custom-text-model', catalog), false);
  assert.equal(modelSupportsImageInput('deepseek-chat', catalog), true);
  assert.equal(modelSupportsImageInput('unlisted-claude-model', catalog), true);
});

test('createRunStarter rejects image attachments when resolved model disables imageInput', async () => {
  const sessionId = randomUUID();
  const projectId = randomUUID();
  const attachmentId = randomUUID();

  const startRun = createRunStarter({
    store: {
      get: (table: string, id: string) => {
        if (table === 'sessions')
          return {
            id: sessionId,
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
        if (table === 'attachments' && id === attachmentId)
          return {
            id: attachmentId,
            sessionId,
            name: 'screenshot.png',
            mime: 'image/png',
            removed: false,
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
        model: 'deepseek-reasoner',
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
  });

  await assert.rejects(
    () =>
      startRun(sessionId, {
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
});
