/**
 * @file Oxlint 全仓扫描解析、诊断分桶自动去重与 LspManager 扫描/清理接口单元测试。
 * @implementation 覆盖 oxlint --format json 解析、实时 oxlint LSP 覆盖 oxlint-workspace 自动去重、全仓扫描真实执行与清空全仓结果。
 * @updated 2026-12-28T14:42:00-08:00
 */
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { LspDiagnostic, LspDiagnosticsEvent } from '#shared/lsp/index.js';
import {
  OXLINT_WORKSPACE_BUCKET_ID,
  createDiagnosticsBucketStore,
} from '#server/modules/lsp/aggregation.js';
import { createLspManager } from '#server/modules/lsp/manager.js';
import { parseOxlintJsonOutput } from '#server/modules/lsp/oxlint-workspace-scan.js';

test('parseOxlintJsonOutput normalizes paths, maps severities, and drops out-of-root entries', () => {
  const projectRoot = '/workspace/demo';
  const raw = JSON.stringify({
    diagnostics: [
      {
        message: 'Debugger statement is not allowed',
        code: 'eslint(no-debugger)',
        severity: 'error',
        filename: 'src/app.ts',
        labels: [{ span: { offset: 10, length: 9, line: 3, column: 5 } }],
      },
      {
        message: 'Duplicate import',
        code: 'import(no-duplicates)',
        severity: 'warning',
        filename: '/workspace/demo/src/utils.ts',
        labels: [{ span: { offset: 0, length: 16, line: 2, column: 1 } }],
      },
      {
        message: 'Outside workspace',
        code: 'eslint(no-console)',
        severity: 'warning',
        filename: '../secret.ts',
        labels: [{ span: { offset: 0, length: 5, line: 1, column: 1 } }],
      },
    ],
    number_of_files: 42,
  });

  const parsed = parseOxlintJsonOutput(raw, projectRoot);
  assert.equal(parsed.totalFiles, 42);
  assert.equal(parsed.diagnostics.length, 2);

  const first = parsed.diagnostics[0];
  assert.ok(first);
  assert.equal(first.path, 'src/app.ts');
  assert.equal(first.line, 3);
  assert.equal(first.column, 5);
  assert.equal(first.endLine, 3);
  assert.equal(first.endColumn, 14);
  assert.equal(first.severity, 'error');
  assert.equal(first.code, 'eslint(no-debugger)');
  assert.equal(first.source, 'oxc');
  assert.equal(first.serverId, OXLINT_WORKSPACE_BUCKET_ID);

  const second = parsed.diagnostics[1];
  assert.ok(second);
  assert.equal(second.path, 'src/utils.ts');
  assert.equal(second.severity, 'warning');
});

test('DiagnosticsBucketStore auto-deduplicates oxlint-workspace when live oxlint takes over a file', () => {
  const store = createDiagnosticsBucketStore();
  const wsDiag: LspDiagnostic = {
    path: 'src/a.ts',
    line: 1,
    column: 1,
    endLine: 1,
    endColumn: 9,
    severity: 'warning',
    code: 'eslint(no-debugger)',
    source: 'oxc',
    serverId: OXLINT_WORKSPACE_BUCKET_ID,
    message: 'workspace diag',
  };
  const tsDiag: LspDiagnostic = {
    path: 'src/a.ts',
    line: 2,
    column: 1,
    endLine: 2,
    endColumn: 5,
    severity: 'error',
    code: '2322',
    source: 'typescript',
    serverId: 'typescript',
    message: 'ts error',
  };
  const liveDiag: LspDiagnostic = {
    path: 'src/a.ts',
    line: 1,
    column: 1,
    endLine: 1,
    endColumn: 9,
    severity: 'error',
    code: 'eslint(no-debugger)',
    source: 'oxc',
    serverId: 'oxlint',
    message: 'live diag',
  };

  store.setBucket('p1', 'src/a.ts', 'typescript', [tsDiag]);
  const wsEvents = store.replaceServerBuckets(
    'p1',
    OXLINT_WORKSPACE_BUCKET_ID,
    new Map([['src/a.ts', [wsDiag]]]),
  );
  assert.equal(wsEvents.length, 1);
  assert.equal(store.getMergedForFile('p1', 'src/a.ts').length, 2);

  // Live oxlint publishes diagnostics for src/a.ts -> supersedes oxlint-workspace without duplicates
  const liveEvent = store.setBucket('p1', 'src/a.ts', 'oxlint', [liveDiag]);
  assert.equal(liveEvent.diagnostics.length, 2);
  assert.ok(liveEvent.diagnostics.some((d) => d.message === 'live diag'));
  assert.ok(!liveEvent.diagnostics.some((d) => d.message === 'workspace diag'));

  // Subsequent workspace scan skips files already owned by live oxlint
  const rescanEvents = store.replaceServerBuckets(
    'p1',
    OXLINT_WORKSPACE_BUCKET_ID,
    new Map([['src/a.ts', [wsDiag]]]),
    new Set(['src/a.ts']),
  );
  assert.equal(rescanEvents.length, 0);
  assert.ok(!store.getMergedForFile('p1', 'src/a.ts').some((d) => d.message === 'workspace diag'));

  // Live oxlint clears when user fixes the issue -> still no stale workspace diag
  const fixedEvent = store.setBucket('p1', 'src/a.ts', 'oxlint', []);
  assert.equal(fixedEvent.diagnostics.length, 1);
  assert.equal(fixedEvent.diagnostics[0]?.serverId, 'typescript');
});

test('LspManager.scanOxlintWorkspace runs oxlint --format json, publishes bucket, and clears cleanly', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-oxlint-scan-'));
  try {
    await writeFile(join(dir, 'bad.ts'), 'export function demo() {\n  debugger;\n}\n', 'utf8');
    const emitted: LspDiagnosticsEvent[] = [];
    const manager = createLspManager({
      resolveProjectRoot: (id) => (id === 'p-scan' ? dir : null),
      emitDiagnostics: (ev) => emitted.push(ev),
      adapters: [],
    });

    try {
      const scanRes = await manager.scanOxlintWorkspace('p-scan');
      assert.equal(scanRes.projectId, 'p-scan');
      assert.ok(scanRes.diagnosticCount >= 1);
      assert.ok(scanRes.diagnostics.some((d) => d.path === 'bad.ts' && d.source === 'oxc'));
      assert.ok(emitted.some((ev) => ev.path === 'bad.ts' && ev.diagnostics.length >= 1));

      const listed = await manager.getDiagnostics('p-scan', { limit: 500 });
      assert.ok(
        listed.diagnostics.some(
          (d) => d.path === 'bad.ts' && d.serverId === OXLINT_WORKSPACE_BUCKET_ID,
        ),
      );

      const cleared = manager.clearOxlintWorkspace('p-scan');
      assert.equal(cleared.projectId, 'p-scan');
      assert.ok(cleared.clearedFiles >= 1);

      const afterClear = await manager.getDiagnostics('p-scan', { limit: 500 });
      assert.equal(afterClear.diagnostics.length, 0);
    } finally {
      await manager.disposeAll();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
