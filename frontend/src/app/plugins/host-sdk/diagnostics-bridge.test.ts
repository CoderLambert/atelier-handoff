/**
 * @file 验证前端瞬态 LSP 诊断事件总线与 sdk.workbench.diagnostics / 受控保存桥接行为。
 * @implementation 覆盖 Schema 过滤、异常监听器隔离、409 FILE_CONFLICT 详情透传、disposed 短路保护与卸载自动解绑。
 * @updated 2026-12-20T08:42:00-08:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { LspDiagnosticsEvent } from '@shared/lsp';
import { ApiError } from '@/api/client';
import { publishLspDiagnosticsEvent, subscribeLspDiagnostics } from '@/app/lsp/events-bus';
import { createWorkbenchDiagnosticsBridge } from './diagnostics-bridge';

test('lsp/events-bus validates schema, filters by projectId, and isolates throwing listeners', () => {
  const received: LspDiagnosticsEvent[] = [];
  const unsubBad = subscribeLspDiagnostics(() => {
    throw new Error('listener boom');
  });
  const unsubGood = subscribeLspDiagnostics((ev) => received.push(ev), 'proj-A');

  try {
    assert.equal(publishLspDiagnosticsEvent({ broken: true }), false);
    assert.equal(
      publishLspDiagnosticsEvent({
        projectId: 'proj-B',
        path: 'src/b.ts',
        errorCount: 0,
        warningCount: 0,
        diagnostics: [],
      }),
      true,
    );
    assert.equal(received.length, 0);

    assert.equal(
      publishLspDiagnosticsEvent({
        projectId: 'proj-A',
        path: 'src/a.ts',
        errorCount: 1,
        warningCount: 0,
        diagnostics: [
          {
            path: 'src/a.ts',
            line: 2,
            column: 1,
            endLine: 2,
            endColumn: 5,
            severity: 'error',
            message: 'Type mismatch',
          },
        ],
      }),
      true,
    );
    assert.equal(received.length, 1);
    assert.equal(received[0]?.path, 'src/a.ts');
  } finally {
    unsubBad();
    unsubGood();
  }
});

test('createWorkbenchDiagnosticsBridge maps 409 FILE_CONFLICT, enforces disposed guard, and cleans up live subscriptions', async () => {
  let disposed = false;
  let activeProjectId: string | null = null;
  const cleanups: Array<() => void> = [];
  const ac = new AbortController();

  const bridge = createWorkbenchDiagnosticsBridge({
    isDisposed: () => disposed,
    getActiveProjectId: () => activeProjectId,
    signal: ac.signal,
    registerCleanup: (fn) => cleanups.push(fn),
    client: {
      saveFile: async (_projectId, req) => {
        if (req.expectedMtimeMs === 100) {
          throw new ApiError('文件已被外部修改', 409, 'FILE_CONFLICT', {
            currentMtimeMs: 250,
            expectedMtimeMs: 100,
          });
        }
        return { path: req.path, mtimeMs: 300, bytesWritten: req.content.length };
      },
      getStatus: async (projectId) => ({
        projectId,
        servers: [],
        totalErrors: 0,
        totalWarnings: 0,
      }),
      subscribe: subscribeLspDiagnostics,
    },
  });

  const noProj = await bridge.diagnostics.getStatus();
  assert.equal(noProj.ok, false);
  if (!noProj.ok) assert.equal(noProj.reason, 'no-active-project');

  activeProjectId = 'proj-ui';
  const okStatus = await bridge.diagnostics.getStatus();
  assert.equal(okStatus.ok, true);

  const conflict = await bridge.saveFileContent({
    path: 'src/app.ts',
    content: 'new',
    expectedMtimeMs: 100,
  });
  assert.equal(conflict.ok, false);
  if (!conflict.ok) {
    assert.equal(conflict.reason, 'conflict');
    assert.equal(conflict.details?.currentMtimeMs, 250);
  }

  const saved = await bridge.saveFileContent({ path: 'src/app.ts', content: 'new' });
  assert.equal(saved.ok, true);

  const liveEvents: LspDiagnosticsEvent[] = [];
  bridge.diagnostics.onDidChange((ev) => liveEvents.push(ev));
  publishLspDiagnosticsEvent({
    projectId: 'proj-ui',
    path: 'src/app.ts',
    errorCount: 0,
    warningCount: 0,
    diagnostics: [],
  });
  assert.equal(liveEvents.length, 1);

  for (const cleanup of cleanups) cleanup();
  disposed = true;
  publishLspDiagnosticsEvent({
    projectId: 'proj-ui',
    path: 'src/app.ts',
    errorCount: 1,
    warningCount: 0,
    diagnostics: [],
  });
  assert.equal(liveEvents.length, 1);

  const afterDispose = await bridge.diagnostics.getStatus();
  assert.equal(afterDispose.ok, false);
  if (!afterDispose.ok) assert.equal(afterDispose.reason, 'aborted');
});
