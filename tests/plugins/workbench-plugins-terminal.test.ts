/**
 * @file 验证 atelier.terminal 插件停用时的按项目隔离终止、确认守卫、路由门控与前端销毁信号。
 * @implementation 使用隔离的 TerminalManager（进程替身）与 PluginLifecycleService 验证 activeSummary、closeByScope、409 二次确认与 403 PLUGIN_DISABLED 拦截。
 * @updated 2026-12-17T14:10:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { mkdir, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import { emptyDraft, now, type Project, type Session } from '../../shared/types.js';
import { TerminalManager } from '../../server/modules/terminal/manager.js';
import { createTerminalRoutes } from '../../server/http/terminal/routes.js';
import { createPluginLifecycleService } from '../../server/modules/plugins/lifecycle-service.js';
import { terminalFixture } from '../fixtures/terminal-fixture.js';
import { processDoubleProvider, TerminalSink } from '../fixtures/terminal-process-double.js';

async function createMultiProjectTerminalFixture() {
  const f = await terminalFixture();
  const fake = processDoubleProvider();
  const projectBDir = join(f.base, 'project-b');
  await mkdir(projectBDir, { recursive: true });
  const projectB: Project = {
    id: randomUUID(),
    name: 'Project B',
    path: await realpath(projectBDir),
    branch: '',
    available: true,
    createdAt: now(),
  };
  f.store.put('projects', projectB);
  const sessionB: Session = {
    id: randomUUID(),
    projectId: projectB.id,
    title: 'Session B',
    status: 'active',
    sdkSessionId: null,
    createdAt: now(),
    updatedAt: now(),
    draft: emptyDraft(),
  };
  f.store.put('sessions', sessionB);
  f.store.projectSessionRefs.attach(projectB.id, sessionB.id, sessionB.createdAt);

  const manager = new TerminalManager({
    store: f.store,
    worktrees: f.worktrees,
    supported: true,
    isSessionDeleting: () => false,
    processProvider: fake.provider,
  });

  const spawnRunningTerminal = async (sessionId: string) => {
    const req = {
      runtimeId: manager.capabilities().runtimeId,
      terminalId: randomUUID(),
      expectedWorkspaceId: null,
      cols: 80,
      rows: 24,
    };
    await manager.create(sessionId, req);
    const sink = new TerminalSink();
    const attachment = manager.attach(sessionId, req.terminalId, sink);
    const snapshot = await sink.frame('snapshot');
    attachment.receive({
      type: 'ready',
      attachmentId: attachment.attachmentId,
      seq: snapshot.seq,
    });
    await sink.frame('readyAccepted');
    return { terminalId: req.terminalId, sink, attachment };
  };

  return {
    ...f,
    ...fake,
    projectB,
    sessionB,
    manager,
    spawnRunningTerminal,
    async dispose() {
      await manager.shutdown();
      await f.dispose();
    },
  };
}

test('TerminalManager activeSummary and closeByScope isolate terminals by project and honor shouldAffectProject', async () => {
  const f = await createMultiProjectTerminalFixture();
  try {
    const termA = await f.spawnRunningTerminal(f.session.id);
    const termB = await f.spawnRunningTerminal(f.sessionB.id);

    assert.equal(f.manager.activeSummary().activeCount, 2);
    assert.deepEqual(f.manager.activeSummary({ projectId: f.project.id }), {
      activeCount: 1,
      projectIds: [f.project.id],
    });
    assert.deepEqual(
      f.manager.activeSummary({
        shouldAffectProject: (pid) => pid !== f.projectB.id,
      }),
      {
        activeCount: 1,
        projectIds: [f.project.id],
      },
    );

    const closed = await f.manager.closeByScope({
      shouldAffectProject: (pid) => pid !== f.projectB.id,
    });
    assert.equal(closed.closed, 1);
    assert.deepEqual(closed.failed, []);

    assert.equal(f.manager.activeSummary().activeCount, 1);
    assert.equal(f.manager.activeSummary({ projectId: f.project.id }).activeCount, 0);
    assert.equal(f.manager.activeSummary({ projectId: f.projectB.id }).activeCount, 1);

    // Project A's session is now idle (worktree reservation released), while Project B stays active.
    assert.doesNotThrow(() => f.manager.assertSessionIdle(f.session.id));
    assert.throws(() => f.manager.assertSessionIdle(f.sessionB.id), { code: 'TERMINAL_ACTIVE' });
    assert.equal(f.manager.projectIdFor(f.sessionB.id, termB.terminalId), f.projectB.id);
    assert.equal(f.manager.projectIdFor(f.session.id, termA.terminalId), f.project.id);
  } finally {
    await f.dispose();
  }
});

test('PluginLifecycleService enforces 409 CONFIRMATION_REQUIRED and closes scoped terminals on confirm', async () => {
  const f = await createMultiProjectTerminalFixture();
  try {
    await f.spawnRunningTerminal(f.session.id);
    await f.spawnRunningTerminal(f.sessionB.id);

    const lifecycle = createPluginLifecycleService({
      repo: f.store.plugins,
      transaction: (work) => f.store.transaction(work),
      emitEvent: (runId, sessionId, type, payload) =>
        f.store.event(runId, sessionId, type, payload),
    });
    lifecycle.registerHooks('atelier.terminal', {
      checkDisable: ({ projectId, confirm, shouldAffectProject }) => {
        const { activeCount } = f.manager.activeSummary({ projectId, shouldAffectProject });
        if (activeCount > 0 && !confirm) {
          return {
            allowed: false,
            code: 'CONFIRMATION_REQUIRED',
            message: `当前有 ${activeCount} 个运行中的终端会话。`,
            activeCount,
          };
        }
        return { allowed: true };
      },
      onDisabled: async ({ projectId, shouldAffectProject }) => {
        await f.manager.closeByScope({ projectId, shouldAffectProject });
      },
    });

    // Enable explicit projectB override first so global disable spares projectB.
    await lifecycle.updatePreference({
      pluginId: 'atelier.terminal',
      enabled: true,
      projectId: f.projectB.id,
    });

    await assert.rejects(
      lifecycle.updatePreference({ pluginId: 'atelier.terminal', enabled: false }),
      (error: unknown) => {
        const err = error as { code?: string; status?: number; details?: { activeCount?: number } };
        assert.equal(err.code, 'CONFIRMATION_REQUIRED');
        assert.equal(err.status, 409);
        assert.equal(err.details?.activeCount, 1);
        return true;
      },
    );

    // Still running before confirmation.
    assert.equal(f.manager.activeSummary().activeCount, 2);

    await lifecycle.updatePreference({
      pluginId: 'atelier.terminal',
      enabled: false,
      confirm: true,
    });

    // Project A closed, Project B spared by byProject override.
    assert.equal(f.manager.activeSummary({ projectId: f.project.id }).activeCount, 0);
    assert.equal(f.manager.activeSummary({ projectId: f.projectB.id }).activeCount, 1);
  } finally {
    await f.dispose();
  }
});

test('createTerminalRoutes rejects create and attach-ticket with 403 PLUGIN_DISABLED when plugin is disabled', async () => {
  const f = await createMultiProjectTerminalFixture();
  try {
    let enabled = false;
    const handler = createTerminalRoutes(f.manager, () => false, {
      isPluginEnabled: (pluginId) => (pluginId === 'atelier.terminal' ? enabled : true),
      sessionProjectId: (sessionId) => f.store.get('sessions', sessionId)?.projectId,
    });

    const invoke = async (method: string, parts: string[], payload: unknown) => {
      const req = Readable.from([JSON.stringify(payload)]) as unknown as IncomingMessage;
      req.headers = {
        'content-type': 'application/json',
        origin: 'http://127.0.0.1:4173',
      };
      const res = {
        writeHead() {},
        end() {},
      } as unknown as ServerResponse;
      return handler({
        req,
        res,
        url: new URL(`http://127.0.0.1:4173/${parts.join('/')}`),
        parts,
        method,
      });
    };

    await assert.rejects(
      invoke('POST', ['api', 'sessions', f.session.id, 'terminals'], {
        runtimeId: f.manager.capabilities().runtimeId,
        terminalId: randomUUID(),
        expectedWorkspaceId: null,
        cols: 80,
        rows: 24,
      }),
      { code: 'PLUGIN_DISABLED', status: 403 },
    );

    // Spawn while enabled, then disable and verify attach-ticket is blocked.
    enabled = true;
    const term = await f.spawnRunningTerminal(f.session.id);
    enabled = false;

    await assert.rejects(
      invoke(
        'POST',
        ['api', 'sessions', f.session.id, 'terminals', term.terminalId, 'attach-ticket'],
        {
          runtimeId: f.manager.capabilities().runtimeId,
        },
      ),
      { code: 'PLUGIN_DISABLED', status: 403 },
    );
  } finally {
    await f.dispose();
  }
});
