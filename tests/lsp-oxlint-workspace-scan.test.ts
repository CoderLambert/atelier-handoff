/**
 * @file Oxlint 全仓扫描解析、诊断分桶自动去重、竞态防护与 LspManager 扫描/清理接口单元测试。
 * @implementation 覆盖 oxlint --format json 解析、实时 oxlint LSP 覆盖与未保存清零保护、stdout 超限/超时、扫描与清空竞态以及项目级设置透传。
 * @updated 2026-12-28T15:05:00-08:00
 */
import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { AppError } from '#shared/errors.js';
import type { LspDiagnostic, LspDiagnosticsEvent } from '#shared/lsp/index.js';
import {
  OXLINT_LIVE_SERVER_ID,
  OXLINT_WORKSPACE_BUCKET_ID,
  createDiagnosticsBucketStore,
} from '#server/modules/lsp/aggregation.js';
import { createLspManager } from '#server/modules/lsp/manager.js';
import {
  parseOxlintJsonOutput,
  runOxlintWorkspaceScan,
} from '#server/modules/lsp/oxlint-workspace-scan.js';

async function createFakeWorkspaceOxlint(dir: string, scriptBody: string): Promise<void> {
  const pkgDir = join(dir, 'node_modules', 'oxlint');
  const binDir = join(pkgDir, 'bin');
  await mkdir(binDir, { recursive: true });
  await writeFile(
    join(pkgDir, 'package.json'),
    JSON.stringify({ name: 'oxlint', version: '1.0.0', bin: { oxlint: 'bin/oxlint' } }),
    'utf8',
  );
  const binPath = join(binDir, 'oxlint');
  await writeFile(binPath, `#!/usr/bin/env node\n${scriptBody}\n`, 'utf8');
  await chmod(binPath, 0o755);
}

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

test('DiagnosticsBucketStore auto-deduplicates oxlint-workspace and retains live ownership when fixed to 0 errors until released', () => {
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
    serverId: OXLINT_LIVE_SERVER_ID,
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
  const liveEvent = store.setBucket('p1', 'src/a.ts', OXLINT_LIVE_SERVER_ID, [liveDiag]);
  assert.equal(liveEvent.diagnostics.length, 2);
  assert.ok(liveEvent.diagnostics.some((d) => d.message === 'live diag'));
  assert.ok(!liveEvent.diagnostics.some((d) => d.message === 'workspace diag'));

  // Live oxlint clears when user fixes the last issue (unsaved) -> still live-owned so rescan skips it
  const fixedEvent = store.setBucket('p1', 'src/a.ts', OXLINT_LIVE_SERVER_ID, []);
  assert.equal(fixedEvent.diagnostics.length, 1);
  assert.equal(fixedEvent.diagnostics[0]?.serverId, 'typescript');

  const ownedAfterFix = store.getLiveOwnedPaths('p1', OXLINT_LIVE_SERVER_ID);
  assert.ok(ownedAfterFix.has('src/a.ts'));

  const rescanEvents = store.replaceServerBuckets(
    'p1',
    OXLINT_WORKSPACE_BUCKET_ID,
    new Map([['src/a.ts', [wsDiag]]]),
    ownedAfterFix,
  );
  assert.equal(rescanEvents.length, 0);
  assert.ok(!store.getMergedForFile('p1', 'src/a.ts').some((d) => d.message === 'workspace diag'));

  // Releasing live owner (e.g. on closeDocument) allows subsequent workspace scan to populate again
  store.releaseLiveOwner('p1', 'src/a.ts', OXLINT_LIVE_SERVER_ID);
  assert.ok(!store.getLiveOwnedPaths('p1', OXLINT_LIVE_SERVER_ID).has('src/a.ts'));
  const afterRelease = store.replaceServerBuckets(
    'p1',
    OXLINT_WORKSPACE_BUCKET_ID,
    new Map([['src/a.ts', [wsDiag]]]),
    store.getLiveOwnedPaths('p1', OXLINT_LIVE_SERVER_ID),
  );
  assert.equal(afterRelease.length, 1);
  assert.ok(store.getMergedForFile('p1', 'src/a.ts').some((d) => d.message === 'workspace diag'));
});

test('runOxlintWorkspaceScan rejects with OXLINT_OUTPUT_TOO_LARGE when stdout exceeds limit and TIMEOUT on timeout', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-oxlint-limits-'));
  try {
    await createFakeWorkspaceOxlint(dir, `process.stdout.write('x'.repeat(2048));`);
    await assert.rejects(
      () =>
        runOxlintWorkspaceScan({
          projectRoot: dir,
          maxStdoutBytes: 256,
        }),
      (err: unknown) =>
        err instanceof AppError && err.code === 'OXLINT_OUTPUT_TOO_LARGE' && err.status === 413,
    );

    await createFakeWorkspaceOxlint(dir, `setTimeout(() => {}, 10_000);`);
    await assert.rejects(
      () =>
        runOxlintWorkspaceScan({
          projectRoot: dir,
          timeoutMs: 120,
        }),
      (err: unknown) => err instanceof AppError && err.code === 'TIMEOUT' && err.status === 504,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('LspManager.scanOxlintWorkspace prevents clearOxlintWorkspace race and forwards oxlint settings', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-oxlint-race-'));
  try {
    await createFakeWorkspaceOxlint(
      dir,
      `
      const args = process.argv.slice(2);
      const hasCustomConfig = args.includes('-c') && args.includes('.oxlintrc.custom.json');
      const delayMs = hasCustomConfig ? 15 : 220;
      setTimeout(() => {
        process.stdout.write(JSON.stringify({
          diagnostics: [{
            message: hasCustomConfig ? 'custom config active' : 'default scan diag',
            code: 'eslint(no-debugger)',
            severity: 'error',
            filename: 'src/race.ts',
            labels: [{ span: { offset: 0, length: 8, line: 1, column: 1 } }],
          }],
          number_of_files: 1,
        }));
      }, delayMs);
      `,
    );

    let activeConfig: string | undefined;
    const manager = createLspManager({
      resolveProjectRoot: (id) => (id === 'p-race' ? dir : null),
      getServerSettings: (_pid, serverId) =>
        serverId === 'oxlint' && activeConfig ? { configPath: activeConfig } : undefined,
      adapters: [],
    });

    try {
      // 1. Start slow scan, then clear while in flight -> scan must not resurrect diagnostics
      const slowScan = manager.scanOxlintWorkspace('p-race');
      await new Promise((r) => setTimeout(r, 40));
      manager.clearOxlintWorkspace('p-race');
      await assert.rejects(
        () => slowScan,
        (err: unknown) => err instanceof AppError && err.code === 'ABORTED',
      );
      const afterRace = await manager.getDiagnostics('p-race', { limit: 500 });
      assert.equal(afterRace.diagnostics.length, 0);

      // 2. Settings forwarding: configPath is passed as `-c .oxlintrc.custom.json`
      activeConfig = '.oxlintrc.custom.json';
      const configuredRes = await manager.scanOxlintWorkspace('p-race');
      assert.equal(configuredRes.diagnosticCount, 1);
      assert.equal(configuredRes.diagnostics[0]?.message, 'custom config active');
    } finally {
      await manager.disposeAll();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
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
