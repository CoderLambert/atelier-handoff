/**
 * @file 验证共享工作台动作的高危脚本识别、受控 MCP 工具注册裁剪及 SSE 在线探测。
 * @implementation 覆盖注释忽略的高危命令识别、各运行态下 UI 工具裁剪、离线客户端回执与实时 ui.action 事件载荷校验。
 * @updated 2027-01-02T11:25:00+08:00
 */
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createServer, request as httpRequest, type ServerResponse } from 'node:http';
import test from 'node:test';
import { z } from 'zod';
import { allWorkbenchActions } from '../../shared/actions/index.js';
import { isHighRiskScheduleScript } from '../../shared/schedules.js';
import type { Run } from '../../shared/types.js';
import { createEventRoutes } from '../../server/http/events/routes.js';
import type {
  CustomToolRegistrar,
  McpTools,
  RunMcpToolHost,
} from '../../server/modules/runs/mcp-tools/types.js';
import {
  registerWorkbenchActionTools,
  shouldExposeWorkbenchUiTools,
} from '../../server/modules/runs/mcp-tools/workbench-action-tools.js';

test('isHighRiskScheduleScript flags destructive commands while ignoring comments and benign scripts', () => {
  assert.equal(isHighRiskScheduleScript('shutdown -h +30'), true);
  assert.equal(isHighRiskScheduleScript('sudo systemctl poweroff'), true);
  assert.equal(isHighRiskScheduleScript('rm -rf ./build'), true);
  assert.equal(isHighRiskScheduleScript('git reset --hard origin/main'), true);
  assert.equal(isHighRiskScheduleScript('git clean -fd'), true);
  assert.equal(isHighRiskScheduleScript('dd if=/dev/zero of=/tmp/blob bs=1M count=1'), true);

  assert.equal(
    isHighRiskScheduleScript('# shutdown -h now\n# rm -rf /\nrtk git status\nnpm test'),
    false,
  );
  assert.equal(isHighRiskScheduleScript('echo "syncing branch" && git fetch origin'), false);
});

interface CapturedTool {
  name: string;
  description: string;
  invoke: (args: Record<string, unknown>, id: string) => Promise<unknown>;
}

function baseRun(overrides: Partial<Run> = {}): Run {
  return {
    id: 'run-1',
    sessionId: 'sess-1',
    projectId: 'proj-1',
    prompt: 'open git history',
    status: 'running',
    mode: 'readonly',
    createdAt: '2026-12-03T12:00:00Z',
    startedAt: '2026-12-03T12:00:01Z',
    endedAt: null,
    reason: null,
    error: null,
    retryOf: null,
    contextPaths: [],
    attachmentIds: [],
    plan: [],
    usage: null,
    config: {
      gateway: 'http://127.0.0.1:8787',
      model: 'claude-sonnet-4-5',
      maxTurns: 10,
      timeoutMs: 60_000,
    },
    ...overrides,
  };
}

function captureRegisteredTools(options: {
  run?: Partial<Run>;
  projectId?: string | null;
  online?: boolean;
}) {
  const captured: CapturedTool[] = [];
  const emittedEvents: Array<{ type: string; payload: Record<string, unknown> }> = [];
  const mcpTools: McpTools = [];
  const custom: CustomToolRegistrar = (name, description, schema, handler) => {
    const parser = z.strictObject(schema);
    captured.push({
      name,
      description,
      invoke: async (raw, id) => handler(parser.parse(raw), id),
    });
    return { name } as unknown as McpTools[number];
  };

  const host = {
    run: baseRun(options.run),
    projectId: options.projectId === undefined ? 'proj-1' : options.projectId,
    verifyCurrent: () => {},
    hasActiveUiClient: () => options.online ?? true,
    event: (type: string, payload: Record<string, unknown>) => {
      emittedEvents.push({ type, payload });
    },
    approve: async () => ({}),
    toolSignal: () => new AbortController().signal,
  } as unknown as RunMcpToolHost;

  registerWorkbenchActionTools(host, {
    custom,
    path: z.string(),
    reason: z.string(),
    mcpTools,
  });

  return { captured, emittedEvents };
}

test('workbench UI tools are hidden in workspace-free, proposal, Telegram channel, scheduled, and retry runs', () => {
  assert.equal(shouldExposeWorkbenchUiTools({ run: baseRun(), projectId: 'proj-1' }), true);
  assert.equal(shouldExposeWorkbenchUiTools({ run: baseRun(), projectId: null }), false);
  assert.equal(
    shouldExposeWorkbenchUiTools({
      run: baseRun({ purpose: 'plan-proposal' }),
      projectId: 'proj-1',
    }),
    false,
  );
  assert.equal(
    shouldExposeWorkbenchUiTools({
      run: baseRun({ channelRouteRevision: 'tg-rev-1' }),
      projectId: 'proj-1',
    }),
    false,
  );
  assert.equal(
    shouldExposeWorkbenchUiTools({
      run: baseRun({
        scheduleMeta: {
          taskId: 't-1',
          taskName: 'nightly',
          triggerKind: 'scheduled',
          scheduledFor: '2026-12-03T12:00:00Z',
        },
      }),
      projectId: 'proj-1',
    }),
    false,
  );
  assert.equal(
    shouldExposeWorkbenchUiTools({ run: baseRun({ retryOf: 'run-0' }), projectId: 'proj-1' }),
    false,
  );

  const telegram = captureRegisteredTools({ run: { channelRouteRevision: 'tg-rev-1' } });
  assert.equal(telegram.captured.length, 0);
});

test('workbench UI tools report offline client honestly and emit validated ui.action when online', async () => {
  const offline = captureRegisteredTools({ online: false });
  const offlineOpen = offline.captured.find((tool) => tool.name === 'open_workbench_panel');
  assert.ok(offlineOpen);
  const offlineResult = (await offlineOpen.invoke({ surface: 'git_history' }, 'tc-1')) as {
    executed: boolean;
    reason: string;
  };
  assert.equal(offlineResult.executed, false);
  assert.equal(offline.emittedEvents.length, 0);

  const online = captureRegisteredTools({ online: true });
  const openPanel = online.captured.find((tool) => tool.name === 'open_workbench_panel');
  const openAiCommit = online.captured.find((tool) => tool.name === 'open_git_ai_commit');
  assert.ok(openPanel);
  assert.ok(openAiCommit);

  const panelRes = (await openPanel.invoke({ surface: 'git_history' }, 'tc-2')) as {
    executed: boolean;
  };
  assert.equal(panelRes.executed, true);
  assert.deepEqual(online.emittedEvents[0], {
    type: 'ui.action',
    payload: {
      actionId: 'workbench.openPanel',
      projectId: 'proj-1',
      target: { kind: 'panel', panelId: 'atelier.git', tab: 'history' },
    },
  });

  const commitRes = (await openAiCommit.invoke({}, 'tc-3')) as { executed: boolean };
  assert.equal(commitRes.executed, true);
  assert.deepEqual(online.emittedEvents[1], {
    type: 'ui.action',
    payload: {
      actionId: 'git.aiCommit',
      projectId: 'proj-1',
      target: { kind: 'panel', panelId: 'atelier.git', tab: 'files', panelAction: 'ai-commit' },
    },
  });

  const schedulesRes = (await openPanel.invoke({ surface: 'schedules' }, 'tc-4')) as {
    executed: boolean;
  };
  assert.equal(schedulesRes.executed, true);
  assert.deepEqual(online.emittedEvents[2], {
    type: 'ui.action',
    payload: {
      actionId: 'workbench.openPanel',
      projectId: 'proj-1',
      target: { kind: 'panel', panelId: 'atelier.schedule' },
    },
  });
});

test('all LLM-exposed workbench actions declare non-empty parameter descriptions in JSON Schema', () => {
  for (const action of allWorkbenchActions) {
    if (!action.exposure.some((item) => item === 'llm') || !action.inputShape) continue;
    const jsonSchema = z.toJSONSchema(z.strictObject(action.inputShape)) as {
      properties?: Record<string, { description?: unknown }>;
    };
    for (const field of Object.keys(action.inputShape)) {
      const description = jsonSchema.properties?.[field]?.description;
      assert.equal(typeof description, 'string', `${action.id}.${field} missing description`);
      assert.ok(
        String(description).trim().length >= 4,
        `${action.id}.${field} description too short`,
      );
    }
  }
});

test('createEventRoutes tracks active sse.client listeners across connect and disconnect', async () => {
  const events = new EventEmitter();
  const streams = new Set<ServerResponse>();
  const handler = createEventRoutes(
    {
      cursor: () => 5,
      events,
      since: () => [],
    },
    streams,
  );

  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const handled = handler({
      req,
      res,
      url,
      parts: url.pathname.split('/').filter(Boolean),
      method: req.method ?? 'GET',
    });
    if (!handled) {
      res.statusCode = 404;
      res.end();
    }
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    assert.equal(events.listenerCount('sse.client'), 0);

    await new Promise<void>((resolve, reject) => {
      const req = httpRequest(`http://127.0.0.1:${address.port}/api/events?after=5`, (res) => {
        res.once('data', () => {
          assert.equal(events.listenerCount('sse.client'), 1);
          req.destroy();
        });
        res.once('close', () => resolve());
      });
      req.once('error', (error) => {
        if ((error as NodeJS.ErrnoException).code === 'ECONNRESET') resolve();
        else reject(error);
      });
      req.end();
    });

    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.equal(events.listenerCount('sse.client'), 0);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
