/**
 * @file 验证工单内置 MCP 工具（list_tickets / create_ticket）的注册范围与 Backlog 落库行为。
 * @implementation 使用真实 SQLite Store 与 createTicketService 驱动 buildRunMcpTools，核验普通项目会话可拆单进 Backlog，工单原子会话/定时任务/无项目会话禁止挂载。
 * @updated 2027-01-02T11:25:00+08:00
 */
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { Store } from '../../server/store.js';
import { createTicketService } from '../../server/modules/tickets/service.js';
import {
  buildRunMcpTools,
  type RunMcpToolHost,
} from '../../server/modules/runs/mcp-tools/index.js';
import type { TicketToolService } from '../../server/modules/runs/mcp-tools/types.js';
import { emptyDraft, type Project, type Run } from '../../shared/types.js';

function unexpected(): never {
  throw new Error('unexpected fixture operation');
}

function createHost(options: {
  projectId: string | null;
  sessionId?: string;
  mode?: Run['mode'];
  purpose?: Run['purpose'];
  scheduleMeta?: Run['scheduleMeta'];
  tickets?: TicketToolService;
}): RunMcpToolHost {
  const cancellation = new AbortController();
  const toolContext = new AsyncLocalStorage<AbortSignal>();
  const run: Run = {
    id: randomUUID(),
    sessionId: options.sessionId ?? randomUUID(),
    projectId: options.projectId,
    prompt: '请帮我把刚讨论的需求拆成工单',
    status: 'running',
    mode: options.mode ?? 'readonly',
    approvalMode: 'automatic',
    purpose: options.purpose,
    scheduleMeta: options.scheduleMeta,
    createdAt: '2026-12-07T00:00:00Z',
    startedAt: null,
    endedAt: null,
    reason: null,
    error: null,
    retryOf: null,
    contextPaths: [],
    attachmentIds: [],
    plan: [],
    usage: null,
    config: { gateway: 'https://example.invalid', model: 'fixture', maxTurns: 1, timeoutMs: 1000 },
  };
  return {
    run,
    projectId: options.projectId,
    workingDirectory: '/workspace',
    native: true,
    automaticApproval: true,
    allowed: () => true,
    verifyCurrent: () => {},
    verifyDispatch: async () => {},
    signal: cancellation.signal,
    toolSignal: () => cancellation.signal,
    branchSignal: () => undefined,
    toolContext,
    toolWork: new Map(),
    sendInsertion: () => {},
    claimTool: (_ticket, name) => ({ id: `tool-${name}` }),
    finishTool: () => undefined,
    cleanError: (error) => (error instanceof Error ? error.message : String(error)),
    pagedOutputIds: new Set(),
    updatePlan: () => {},
    requestClarification: () => 'clarification',
    getTool: unexpected,
    getExtension: unexpected,
    event: () => {},
    approve: async () => undefined,
    writeProject: async (effect) => effect(),
    artifacts: {
      publish: unexpected,
      publishScreenshot: unexpected,
      toolOutput: unexpected,
    },
    mcp: [],
    skillBindings: [],
    readSkillBindings: () => [],
    weatherEnabled: false,
    packages: new Map(),
    storage: '/tmp',
    executePackage: unexpected,
    tickets: options.tickets,
  };
}

function setupStoreAndTickets() {
  const dir = mkdtempSync(join(tmpdir(), 'atelier-ticket-mcp-'));
  const store = new Store(dir);
  const projectId = randomUUID();
  const project: Project = {
    id: projectId,
    name: 'Demo',
    path: dir,
    branch: 'main',
    available: true,
    createdAt: '2026-12-07T00:00:00Z',
  };
  store.put('projects', project);

  const changedIds: string[] = [];
  const service = createTicketService({
    store,
    onTicketChanged: (ticket) => changedIds.push(ticket.id),
  });
  const mcpHost: TicketToolService = {
    isTicketSession: (sessionId) => Boolean(store.tickets.findSessionRef(sessionId)),
    list: ({ projectId: pid, includeCanceled }) => {
      const items = service.list({ projectId: pid });
      return includeCanceled ? items : items.filter((item) => item.status !== 'canceled');
    },
    create: (input) => service.create(input),
  };

  return {
    dir,
    store,
    projectId,
    service,
    mcpHost,
    changedIds,
    cleanup() {
      store.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

test('regular project session creates tickets into Backlog via MCP and lists them', async () => {
  const ctx = setupStoreAndTickets();
  try {
    const host = createHost({
      projectId: ctx.projectId,
      mode: 'readonly',
      tickets: ctx.mcpHost,
    });
    const { mcpTools } = buildRunMcpTools(host);
    const createTool = mcpTools.find((t) => t.name === 'create_ticket');
    const listTool = mcpTools.find((t) => t.name === 'list_tickets');
    assert.ok(createTool, 'create_ticket should be registered in regular project session');
    assert.ok(listTool, 'list_tickets should be registered in regular project session');

    const createRes = await createTool.handler(
      {
        title: '新增 formatDuration 工具函数',
        description: '实现秒数格式化工具并补充单测。',
        baseBranch: 'main',
      },
      {},
    );
    assert.ok(!createRes.isError, 'create_ticket should succeed');
    const firstCreateBlock = createRes.content[0];
    assert.ok(firstCreateBlock && firstCreateBlock.type === 'text');
    const created = JSON.parse(firstCreateBlock.text) as {
      id: string;
      code: string;
      status: string;
      branch: string;
      useWorktree: boolean;
      skipPlan: boolean;
    };
    assert.equal(created.code, 'T-001');
    assert.equal(created.status, 'backlog');
    assert.equal(created.branch, 'ticket/t-001');
    assert.equal(created.useWorktree, true);
    assert.equal(created.skipPlan, false);
    assert.deepEqual(ctx.changedIds, [created.id]);

    const listRes = await listTool.handler({}, {});
    assert.ok(!listRes.isError, 'list_tickets should succeed');
    const firstListBlock = listRes.content[0];
    assert.ok(firstListBlock && firstListBlock.type === 'text');
    const listed = JSON.parse(firstListBlock.text) as {
      items: Array<{ id: string; code: string; status: string }>;
    };
    assert.equal(listed.items.length, 1);
    assert.equal(listed.items[0]?.id, created.id);
    assert.equal(listed.items[0]?.status, 'backlog');
  } finally {
    ctx.cleanup();
  }
});

test('ticket atomic sessions, workspace-free, compact, plan-proposal, and scheduled runs do not expose ticket tools', async () => {
  const ctx = setupStoreAndTickets();
  try {
    const ticket = await ctx.service.create({
      projectId: ctx.projectId,
      title: 'Existing ticket',
    });
    const atomicSessionId = randomUUID();
    ctx.store.put('sessions', {
      id: atomicSessionId,
      projectId: null,
      title: 'T-001 · Plan',
      status: 'active',
      sdkSessionId: null,
      createdAt: '2026-12-07T00:00:00Z',
      updatedAt: '2026-12-07T00:00:00Z',
      draft: emptyDraft(),
    });
    ctx.store.tickets.attachSession({
      ticketId: ticket.id,
      stageId: ticket.stages[0]!.id,
      sessionId: atomicSessionId,
      projectId: ctx.projectId,
      worktreeId: null,
      role: 'primary',
      createdAt: '2026-12-07T00:00:00Z',
    });

    const cases: Array<[string, RunMcpToolHost]> = [
      [
        'ticket atomic session',
        createHost({
          projectId: ctx.projectId,
          sessionId: atomicSessionId,
          tickets: ctx.mcpHost,
        }),
      ],
      ['workspace-free session', createHost({ projectId: null, tickets: ctx.mcpHost })],
      [
        'compact run',
        createHost({ projectId: ctx.projectId, purpose: 'compact', tickets: ctx.mcpHost }),
      ],
      [
        'plan-proposal run',
        createHost({ projectId: ctx.projectId, purpose: 'plan-proposal', tickets: ctx.mcpHost }),
      ],
      [
        'scheduled run',
        createHost({
          projectId: ctx.projectId,
          scheduleMeta: {
            taskId: 'sched-1',
            taskName: 'nightly',
            triggerKind: 'scheduled',
            scheduledFor: '2026-12-07T00:00:00Z',
          },
          tickets: ctx.mcpHost,
        }),
      ],
    ];

    for (const [label, host] of cases) {
      const { mcpTools } = buildRunMcpTools(host);
      assert.equal(
        mcpTools.some((t) => t.name === 'create_ticket' || t.name === 'list_tickets'),
        false,
        `${label} must not register ticket tools`,
      );
    }
  } finally {
    ctx.cleanup();
  }
});
