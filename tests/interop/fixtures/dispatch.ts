/**
 * @file 为受控工具派发测试提供隔离的 SQLite 运行、真实审批服务与可中止的工具。
 * @implementation 每例使用独立临时目录，记录写入次数，可在审批等待或执行期间切换授权与基线。
 * @updated 2027-01-01T02:29:32+08:00
 */
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { setImmediate as tick } from 'node:timers/promises';
import { z } from 'zod';
import { emptyDraft } from '#shared/sessions/types.js';
import { now } from '#shared/errors.js';
import type { Run, ToolCall } from '#shared/run/types.js';
import { Store } from '#server/store.js';
import { PermissionService } from '#server/infra/agent/permissions.js';
import { bindTool } from '#server/modules/runs/capabilities/contract/binding.js';
import type { ToolExecutionContext } from '#server/modules/runs/capabilities/contract/types.js';
import type { Binding } from '#server/modules/runs/capabilities/dispatch/types.js';
import { createToolDispatch } from '#server/modules/runs/capabilities/dispatch/index.js';

export async function fixture(
  t: TestContext,
  options: {
    access?: 'read' | 'approval';
    timeoutMs?: number;
    ttlMs?: number;
    handlerApproval?: boolean;
    budget?: number;
    maxRequests?: number;
    reader?: boolean;
    loseReceipt?: boolean;
    actor?: ToolExecutionContext['actor'];
  } = {},
) {
  const root = await mkdtemp(join(tmpdir(), 'ia06-'));
  const store = new Store(join(root, 'data'));
  const stop = new AbortController();
  t.after(async () => {
    stop.abort();
    store.close();
    await rm(root, { recursive: true, force: true });
  });
  store.put('projects', {
    id: 'p',
    name: 'project',
    path: root,
    branch: '',
    available: true,
    createdAt: now(),
  });
  store.put('sessions', {
    id: 's',
    projectId: 'p',
    title: 'session',
    status: 'active',
    sdkSessionId: null,
    draft: emptyDraft(),
    createdAt: now(),
    updatedAt: now(),
  });
  const run: Run = store.put('runs', {
    id: 'r',
    sessionId: 's',
    projectId: 'p',
    prompt: 'run',
    mode: 'edit',
    status: 'running',
    createdAt: now(),
    startedAt: now(),
    endedAt: null,
    reason: null,
    error: null,
    retryOf: null,
    contextPaths: [],
    attachmentIds: [],
    plan: [],
    usage: null,
    config: {
      gateway: 'http://127.0.0.1',
      model: 'offline',
      limitExecution: true,
      maxTurns: 10,
      timeoutMs: 10000,
    },
  });
  const connection = {
    runId: 'r',
    sessionId: 's',
    engine: 'codex',
    generation: 3,
    scope: { kind: 'workspace', projectId: 'p' },
    actor: options.actor ?? { kind: 'main' },
  };
  const permissions = new PermissionService(store, options.ttlMs ?? 3000);
  const granted = { revision: 'v1', ownerId: 'plugin', baseline: 'attached:1', active: true };
  const effects: ToolExecutionContext[] = [];
  const finished: unknown[] = [];
  const events: string[] = [];
  const pagedOutputIds = new Set<string>();
  const response: { work: (text: string) => Promise<unknown> } = { work: async (text) => text };
  const dispatch = createToolDispatch({
    signal: stop.signal,
    timeoutMs: options.timeoutMs,
    maxRequests: options.maxRequests,
    workingDirectory: root,
    permissions,
    resolve: () => connection,
    getCurrentRun: () => store.get('runs', run.id),
    permissionStatus: (id) => {
      const permissionId = store.get('tools', id).permissionId;
      return permissionId ? store.get('permissions', permissionId).status : undefined;
    },
    authorize: (descriptor) =>
      descriptor.source.localName === 'read_tool_output'
        ? descriptor
        : granted.active
          ? {
              ...descriptor,
              revision: granted.revision,
              source: { ...descriptor.source, ownerId: granted.ownerId },
            }
          : undefined,
    verifyTarget: async () => granted.baseline,
    prepareApproval: (_tool, args) =>
      options.handlerApproval
        ? 'handler'
        : { kind: 'mcp', command: String(args.text), reason: 'fixture' },
    event: (type, payload) => events.push(JSON.stringify({ type, payload })),
    recorder: {
      pagedOutputIds,
      createTool: (id, name, args, subagentId) =>
        store.put('tools', {
          id,
          name,
          runId: run.id,
          sessionId: run.sessionId,
          subagentId,
          inputSummary: JSON.stringify(args),
          status: 'running',
          output: '',
          startedAt: now(),
          endedAt: null,
        }),
      finishTool: (id, status, output) => {
        finished.push(status);
        if (options.loseReceipt) throw new Error('store unavailable');
        const prior = store.get('tools', id);
        if (prior.status === 'canceled' || prior.status === 'denied') return prior;
        const state: ToolCall['status'] =
          status === true
            ? 'succeeded'
            : status === 'denied'
              ? 'denied'
              : status === false || status === 'timed_out'
                ? 'failed'
                : 'canceled';
        return store.update('tools', id, { status: state, output, endedAt: now() });
      },
    },
    tools: (approve) => {
      const tool = bindTool(
        {
          source: { sourceKind: 'plugin-worker', ownerId: 'plugin', localName: 'change' },
          revision: 'v1',
          access: options.access ?? 'approval',
          publicName: 'change',
          scope: 'workspace',
          description: 'change',
          resultBudgetBytes: options.budget ?? 65536,
        },
        { text: z.string().trim().min(1) },
        async (args, ctx) => {
          if (options.handlerApproval)
            await approve(
              { toolCallId: ctx.toolCallId, kind: 'mcp', command: args.text, reason: 'handler' },
              ctx.signal,
            );
          effects.push(ctx);
          return response.work(args.text);
        },
      );
      const reader = bindTool(
        {
          ...tool.descriptor,
          source: { sourceKind: 'builtin', ownerId: 'atelier', localName: 'read_tool_output' },
          access: 'read',
          publicName: 'read_tool_output',
        },
        { toolCallId: z.string(), offset: z.int() },
        async ({ toolCallId, offset }) => store.get('tools', toolCallId).output.slice(offset),
      );
      const bindings = new Map<string, Binding>();
      bindings.set('change', {
        ...tool,
        handler: (args, ctx) => tool.handler(tool.parseArguments(args), ctx),
      });
      if (options.reader)
        bindings.set('read_tool_output', {
          ...reader,
          handler: (args, ctx) => reader.handler(reader.parseArguments(args), ctx),
        });
      return bindings;
    },
  });
  async function pending() {
    await tick();
    const approval = store.repos.permissions.listPendingByRun(run.id)[0];
    assert.ok(approval);
    return (decision: 'allow' | 'deny') =>
      permissions.decide(approval.id, decision, approval.version);
  }
  return {
    dispatch,
    granted,
    connection,
    effects,
    finished,
    events,
    store,
    stop,
    pending,
    response,
    pagedOutputIds,
  };
}
