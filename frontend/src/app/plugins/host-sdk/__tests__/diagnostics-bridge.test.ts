/**
 * @file 验证前端瞬态 LSP 诊断事件总线与 sdk.workbench.diagnostics / 受控保存桥接行为。
 * @implementation 覆盖 Schema 过滤、异常监听器隔离、409 FILE_CONFLICT 与全状态码映射、disposed/切项目取消保护、null 项目防泄漏与显式退订防内存泄漏。
 * @updated 2026-12-23T08:40:00-08:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { LspDiagnosticsEvent } from '@shared/lsp';
import { ApiError } from '@/api/client';
import {
  publishLspDiagnosticsEvent,
  publishLspProgressEvent,
  subscribeLspDiagnostics,
  subscribeLspProgress,
} from '@/app/lsp/events-bus';
import { createWorkbenchDiagnosticsBridge } from '../diagnostics-bridge';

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

test('createWorkbenchDiagnosticsBridge maps errors, prevents cross-project leaks, and releases cleanup entries on unsubscribe', async () => {
  let disposed = false;
  let activeProjectId: string | null = null;
  const cleanupSet = new Set<() => void>();
  const ac = new AbortController();
  const forwardedCalls: string[] = [];

  const bridge = createWorkbenchDiagnosticsBridge({
    isDisposed: () => disposed,
    getActiveProjectId: () => activeProjectId,
    signal: ac.signal,
    registerCleanup: (fn) => {
      cleanupSet.add(fn);
      return () => {
        cleanupSet.delete(fn);
      };
    },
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
      getDiagnostics: async (projectId, query) => {
        forwardedCalls.push(`list:${projectId}:${query?.path ?? '*'}`);
        return { projectId, total: 0, truncated: false, diagnostics: [] };
      },
      getDefinition: async (projectId, req) => {
        forwardedCalls.push(`def:${projectId}:${req.path}:${req.line}:${req.column}`);
        return [];
      },
      getReferences: async (projectId, req) => {
        forwardedCalls.push(`ref:${projectId}:${req.path}:${String(req.includeDeclaration)}`);
        return [];
      },
      getHover: async (projectId, req) => {
        forwardedCalls.push(`hover:${projectId}:${req.path}`);
        return null;
      },
      syncDocument: async (projectId, req) => {
        forwardedCalls.push(`sync:${projectId}:${req.path}:${String(req.version)}`);
      },
      closeDocument: async (projectId, req) => {
        forwardedCalls.push(`close:${projectId}:${req.path}`);
      },
      subscribe: subscribeLspDiagnostics,
    },
  });

  // 1. No active project: requests fail with no-active-project, and onDidChange does NOT leak events.
  const noProj = await bridge.diagnostics.getStatus();
  assert.equal(noProj.ok, false);
  if (!noProj.ok) assert.equal(noProj.reason, 'no-active-project');

  const liveEvents: LspDiagnosticsEvent[] = [];
  const off = bridge.diagnostics.onDidChange((ev) => liveEvents.push(ev));
  assert.equal(cleanupSet.size, 1);

  publishLspDiagnosticsEvent({
    projectId: 'proj-other',
    path: 'src/leak.ts',
    errorCount: 1,
    warningCount: 0,
    diagnostics: [],
  });
  assert.equal(liveEvents.length, 0);

  // 2. Active project receives matching events and forwards all API methods.
  activeProjectId = 'proj-ui';
  publishLspDiagnosticsEvent({
    projectId: 'proj-ui',
    path: 'src/app.ts',
    errorCount: 0,
    warningCount: 0,
    diagnostics: [],
  });
  assert.equal(liveEvents.length, 1);

  // Explicit unsubscribe removes the disposable from cleanupSet (no retained closure) and is idempotent.
  off();
  off();
  assert.equal(cleanupSet.size, 0);
  publishLspDiagnosticsEvent({
    projectId: 'proj-ui',
    path: 'src/app.ts',
    errorCount: 2,
    warningCount: 0,
    diagnostics: [],
  });
  assert.equal(liveEvents.length, 1);

  // Explicit options.projectId filters independently of activeProjectId, and explicit null blocks events.
  const pinnedEvents: LspDiagnosticsEvent[] = [];
  const offPinned = bridge.diagnostics.onDidChange((ev) => pinnedEvents.push(ev), {
    projectId: 'proj-pinned',
  });
  const nullEvents: LspDiagnosticsEvent[] = [];
  const offNull = bridge.diagnostics.onDidChange((ev) => nullEvents.push(ev), { projectId: null });
  publishLspDiagnosticsEvent({
    projectId: 'proj-pinned',
    path: 'src/p.ts',
    errorCount: 0,
    warningCount: 0,
    diagnostics: [],
  });
  assert.equal(pinnedEvents.length, 1);
  assert.equal(nullEvents.length, 0);
  offPinned();
  offNull();
  assert.equal(cleanupSet.size, 0);

  // Explicit { projectId: null } on RPC does not silently fall back to activeProjectId.
  const explicitNullRes = await bridge.diagnostics.getStatus({ projectId: null });
  assert.equal(explicitNullRes.ok, false);
  if (!explicitNullRes.ok) assert.equal(explicitNullRes.reason, 'no-active-project');

  // Forwarded methods
  assert.equal((await bridge.diagnostics.list({ path: 'src/a.ts' })).ok, true);
  assert.equal(
    (await bridge.diagnostics.getDefinition({ path: 'src/a.ts', line: 2, column: 3 })).ok,
    true,
  );
  assert.equal(
    (
      await bridge.diagnostics.getReferences({
        path: 'src/a.ts',
        line: 2,
        column: 3,
        includeDeclaration: false,
      })
    ).ok,
    true,
  );
  assert.equal(
    (await bridge.diagnostics.getHover({ path: 'src/a.ts', line: 2, column: 3 })).ok,
    true,
  );
  assert.equal(
    (await bridge.diagnostics.syncDocument({ path: 'src/a.ts', content: 'x', version: 2 })).ok,
    true,
  );
  assert.equal((await bridge.diagnostics.closeDocument({ path: 'src/a.ts' })).ok, true);
  assert.deepEqual(forwardedCalls, [
    'list:proj-ui:src/a.ts',
    'def:proj-ui:src/a.ts:2:3',
    'ref:proj-ui:src/a.ts:false',
    'hover:proj-ui:src/a.ts',
    'sync:proj-ui:src/a.ts:2',
    'close:proj-ui:src/a.ts',
  ]);

  // 3. 409 FILE_CONFLICT preserves conflict reason and details.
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

  // 4. Dispose shuts down subsequent calls.
  disposed = true;
  const afterDispose = await bridge.diagnostics.getStatus();
  assert.equal(afterDispose.ok, false);
  if (!afterDispose.ok) assert.equal(afterDispose.reason, 'aborted');
});

test('createWorkbenchDiagnosticsBridge maps ApiError status codes and handles mid-flight dispose / project switch', async () => {
  const statusCases: Array<{ error: unknown; expectedReason: string }> = [
    { error: new ApiError('forbidden', 403, 'FORBIDDEN'), expectedReason: 'permission-denied' },
    { error: new ApiError('bad', 400, 'BAD_REQUEST'), expectedReason: 'invalid-target' },
    { error: new ApiError('missing', 404, 'NOT_FOUND'), expectedReason: 'invalid-target' },
    { error: new ApiError('too large', 413, 'FILE_TOO_LARGE'), expectedReason: 'limit-reached' },
    { error: new ApiError('busy', 409, 'LOCKED'), expectedReason: 'busy' },
    { error: new ApiError('cancelled', 499, 'LSP_ABORTED'), expectedReason: 'aborted' },
    { error: new ApiError('timeout', 504, 'LSP_TIMEOUT'), expectedReason: 'timeout' },
    { error: new ApiError('down', 503, 'LSP_UNAVAILABLE'), expectedReason: 'module-unavailable' },
    { error: new DOMException('aborted', 'AbortError'), expectedReason: 'aborted' },
  ];

  for (const tc of statusCases) {
    const bridge = createWorkbenchDiagnosticsBridge({
      isDisposed: () => false,
      getActiveProjectId: () => 'proj-err',
      signal: new AbortController().signal,
      registerCleanup: () => () => undefined,
      client: {
        getStatus: async () => {
          throw tc.error;
        },
      },
    });
    const res = await bridge.diagnostics.getStatus();
    assert.equal(res.ok, false);
    if (!res.ok) assert.equal(res.reason, tc.expectedReason);
  }

  // Mid-flight dispose during a rejecting call must report 'aborted', not 'module-unavailable'.
  let disposed = false;
  let activeProjectId: string | null = 'proj-1';
  const bridge = createWorkbenchDiagnosticsBridge({
    isDisposed: () => disposed,
    getActiveProjectId: () => activeProjectId,
    signal: new AbortController().signal,
    registerCleanup: () => () => undefined,
    client: {
      getStatus: async () => {
        disposed = true;
        throw new Error('network closed during unload');
      },
      getDiagnostics: async (projectId) => {
        activeProjectId = 'proj-2';
        return { projectId, total: 0, truncated: false, diagnostics: [] };
      },
      saveFile: async (_projectId, req) => {
        activeProjectId = 'proj-3';
        return { path: req.path, mtimeMs: 999, bytesWritten: req.content.length };
      },
    },
  });

  const switched = await bridge.diagnostics.list();
  assert.equal(switched.ok, false);
  if (!switched.ok) assert.equal(switched.reason, 'aborted');

  // Mutations that already landed on disk still return ok even if active project switched mid-flight.
  const saveAcrossSwitch = await bridge.saveFileContent({ path: 'src/x.ts', content: 'saved' });
  assert.equal(saveAcrossSwitch.ok, true);

  const disposedErr = await bridge.diagnostics.getStatus();
  assert.equal(disposedErr.ok, false);
  if (!disposedErr.ok) assert.equal(disposedErr.reason, 'aborted');
});

test('LSP progress bus & diagnostics.onProgress filter by projectId and clean up on dispose', () => {
  let disposed = false;
  const cleanups: Array<() => void> = [];
  const received: Array<{ projectId: string; phase: string; percentage?: number }> = [];

  const bridge = createWorkbenchDiagnosticsBridge({
    isDisposed: () => disposed,
    getActiveProjectId: () => 'proj-A',
    signal: new AbortController().signal,
    registerCleanup: (fn) => {
      cleanups.push(fn);
      return () => {
        const idx = cleanups.indexOf(fn);
        if (idx >= 0) cleanups.splice(idx, 1);
      };
    },
    client: {
      subscribeProgress: subscribeLspProgress,
    },
  });

  const unsub = bridge.diagnostics.onProgress?.((ev) => {
    received.push({ projectId: ev.projectId, phase: ev.phase, percentage: ev.percentage });
  });
  assert.ok(unsub, 'onProgress should return an unsubscribe function');

  assert.equal(publishLspProgressEvent({ bad: true }), false);
  assert.equal(
    publishLspProgressEvent({
      projectId: 'proj-B',
      serverId: 'typescript',
      token: 't1',
      phase: 'begin',
      kind: 'indexing',
      title: 'Indexing',
    }),
    true,
  );
  assert.equal(
    publishLspProgressEvent({
      projectId: 'proj-A',
      serverId: 'typescript',
      token: 't1',
      phase: 'report',
      kind: 'indexing',
      title: 'Indexing',
      percentage: 45,
    }),
    true,
  );

  assert.equal(received.length, 1);
  assert.equal(received[0]?.projectId, 'proj-A');
  assert.equal(received[0]?.percentage, 45);

  disposed = true;
  for (const fn of [...cleanups]) fn();

  publishLspProgressEvent({
    projectId: 'proj-A',
    serverId: 'typescript',
    token: 't1',
    phase: 'end',
    kind: 'indexing',
    title: 'Indexing',
  });
  assert.equal(received.length, 1);
});
