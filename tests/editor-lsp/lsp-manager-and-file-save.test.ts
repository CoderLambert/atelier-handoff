/**
 * @file 验证宿主 LSP 管理器、TypeScript 7 原生 LSP 进程协议、乐观锁受控保存与 HTTP 路由契约。
 * @implementation 覆盖真实 TS7 原生 LSP 诊断/定义/引用/悬停、spawning 并发去重、broken 熔断冷却、NearestRoot 与 deno.json 排除、路径越界与符号链接拦截、expectedMtimeMs 冲突检测与原子落盘。
 * @updated 2026-12-29T19:45:00-08:00
 */
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { AppError } from '#shared/errors.js';
import type { LspDiagnosticsEvent } from '#shared/lsp/index.js';
import { createLspRoutes } from '#server/http/lsp/routes.js';
import { sendRequestError } from '#server/http/response.js';
import {
  createLspManager,
  findNearestRoot,
  MAX_EDITABLE_FILE_BYTES,
  readProjectFileWithMeta,
  saveProjectFile,
  type LspBackendClient,
  type LspServerAdapter,
} from '#server/modules/lsp/index.js';

async function withTempDir<T>(fn: (dir: string) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-lsp-test-'));
  try {
    return await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function createSampleTsProject(root: string): Promise<void> {
  await mkdir(join(root, 'src'), { recursive: true });
  await writeFile(
    join(root, 'tsconfig.json'),
    JSON.stringify(
      {
        compilerOptions: {
          target: 'ES2022',
          module: 'NodeNext',
          moduleResolution: 'NodeNext',
          strict: true,
          noEmit: true,
        },
        include: ['src/**/*'],
      },
      null,
      2,
    ),
    'utf8',
  );
  await writeFile(
    join(root, 'src', 'math.ts'),
    ['export function addNumbers(a: number, b: number): number {', '  return a + b;', '}', ''].join(
      '\n',
    ),
    'utf8',
  );
  await writeFile(
    join(root, 'src', 'app.ts'),
    [
      "import { addNumbers } from './math.js';",
      'export const sum = addNumbers(1, 2);',
      'export const broken: number = "not-a-number";',
      '',
    ].join('\n'),
    'utf8',
  );
}

test('Real TypeScript 7 native LSP reports diagnostics, definition, references, hover, and live sync updates', async () => {
  await withTempDir(async (root) => {
    await createSampleTsProject(root);
    const events: LspDiagnosticsEvent[] = [];
    const manager = createLspManager({
      resolveProjectRoot: (id) => (id === 'proj-1' ? root : null),
      emitDiagnostics: (ev) => events.push(ev),
    });

    try {
      const diagRes = await manager.getDiagnostics('proj-1', {
        path: 'src/app.ts',
        waitMs: 10_000,
      });
      assert.equal(diagRes.projectId, 'proj-1');
      assert.ok(
        diagRes.diagnostics.some(
          (d) => d.path === 'src/app.ts' && d.severity === 'error' && d.line === 3,
        ),
        `Expected TS error on line 3 of src/app.ts, got: ${JSON.stringify(diagRes.diagnostics)}`,
      );

      const status = manager.getStatus('proj-1');
      const tsServer = status.servers.find((s) => s.serverId === 'typescript');
      assert.ok(
        tsServer,
        `Expected typescript server in status, got: ${JSON.stringify(status.servers)}`,
      );
      assert.equal(tsServer.state, 'ready');
      assert.ok(status.totalErrors >= 1);

      // Go to definition on `addNumbers` in `export const sum = addNumbers(1, 2);` (line 2, col 22)
      const defs = await manager.getDefinition('proj-1', 'src/app.ts', 2, 22);
      assert.ok(
        defs.some((loc) => loc.path === 'src/math.ts' && loc.line === 1),
        `Expected definition in src/math.ts:1, got: ${JSON.stringify(defs)}`,
      );

      // Find references on `addNumbers`
      const refs = await manager.getReferences('proj-1', 'src/math.ts', 1, 18, true);
      assert.ok(
        refs.some((loc) => loc.path === 'src/app.ts'),
        `Expected reference in src/app.ts, got: ${JSON.stringify(refs)}`,
      );

      // Hover on `addNumbers`
      const hover = await manager.getHover('proj-1', 'src/app.ts', 2, 22);
      assert.ok(
        hover && hover.contents.includes('addNumbers'),
        `Unexpected hover: ${JSON.stringify(hover)}`,
      );

      // Fix the error in memory via syncDocument -> diagnostics should clear
      const fixedContent = [
        "import { addNumbers } from './math.js';",
        'export const sum = addNumbers(1, 2);',
        'export const broken: number = 42;',
        '',
      ].join('\n');
      await manager.syncDocument('proj-1', 'src/app.ts', fixedContent, 2);
      // Wait briefly for debounced diagnostics update
      const deadline = Date.now() + 8_000;
      let latestErrors = 1;
      while (Date.now() < deadline) {
        const after = await manager.getDiagnostics('proj-1', {
          path: 'src/app.ts',
          severity: 'error',
          waitMs: 500,
        });
        latestErrors = after.diagnostics.length;
        if (latestErrors === 0) break;
        await new Promise((r) => setTimeout(r, 150));
      }
      assert.equal(latestErrors, 0, 'Expected diagnostics to clear after fixing code in memory');
      assert.ok(events.length > 0, 'Expected diagnostics events to be emitted');
    } finally {
      await manager.disposeAll();
    }
  });
});

test('NearestRoot resolves monorepo subpackage roots and excludes deno.json projects', async () => {
  await withTempDir(async (root) => {
    const pkgWeb = join(root, 'packages', 'web');
    const pkgDeno = join(root, 'packages', 'deno-fn');
    await mkdir(join(pkgWeb, 'src'), { recursive: true });
    await mkdir(join(pkgDeno, 'src'), { recursive: true });
    await writeFile(join(root, 'package.json'), '{}', 'utf8');
    await writeFile(join(pkgWeb, 'tsconfig.json'), '{}', 'utf8');
    await writeFile(join(pkgWeb, 'src', 'index.ts'), 'export const x = 1;\n', 'utf8');
    await writeFile(join(pkgDeno, 'deno.json'), '{}', 'utf8');
    await writeFile(join(pkgDeno, 'src', 'mod.ts'), 'export const y = 2;\n', 'utf8');

    const webRoot = await findNearestRoot({
      absoluteFilePath: join(pkgWeb, 'src', 'index.ts'),
      projectRoot: root,
      includeMarkers: ['tsconfig.json', 'jsconfig.json', 'package.json'],
      excludeMarkers: ['deno.json', 'deno.jsonc'],
    });
    assert.equal(webRoot, pkgWeb);

    const denoRoot = await findNearestRoot({
      absoluteFilePath: join(pkgDeno, 'src', 'mod.ts'),
      projectRoot: root,
      includeMarkers: ['tsconfig.json', 'jsconfig.json', 'package.json'],
      excludeMarkers: ['deno.json', 'deno.jsonc'],
    });
    assert.equal(denoRoot, null);
  });
});

test('LspManager deduplicates concurrent spawns and applies broken cooldown circuit breaker', async () => {
  await withTempDir(async (root) => {
    await createSampleTsProject(root);
    let spawnCount = 0;

    const stubAdapter: LspServerAdapter = {
      id: 'stub-ts',
      languageIds: ['typescript'],
      extensions: ['.ts'],
      resolveRoot: async () => root,
      resolveSpawn: async () => ({
        serverId: 'stub-ts',
        backend: 'stdio',
        languageIds: ['typescript'],
        root,
        command: 'stub',
      }),
    };

    const manager = createLspManager({
      resolveProjectRoot: () => root,
      adapters: [stubAdapter],
      createStdioClient: async () => {
        spawnCount += 1;
        await new Promise((r) => setTimeout(r, 40));
        const client: LspBackendClient = {
          serverId: 'stub-ts',
          backend: 'stdio',
          languageIds: ['typescript'],
          root,
          projectRoot: root,
          state: 'ready',
          syncDocument: async () => undefined,
          notifySaved: async () => undefined,
          closeDocument: async () => undefined,
          ensureFileOpened: async () => undefined,
          waitForDiagnostics: async () => [],
          getDiagnostics: () => [],
          getDefinition: async () => [
            { path: 'src/math.ts', line: 1, column: 1, endLine: 1, endColumn: 5 },
          ],
          getReferences: async () => [],
          getHover: async () => null,
          getStatus: () => ({
            serverId: 'stub-ts',
            backend: 'stdio',
            languageIds: ['typescript'],
            root: '.',
            state: 'ready',
            errorCount: 0,
            warningCount: 0,
          }),
          dispose: async () => undefined,
        };
        return client;
      },
    });

    try {
      const results = await Promise.all([
        manager.getDefinition('proj-1', 'src/app.ts', 1, 1),
        manager.getDefinition('proj-1', 'src/app.ts', 1, 1),
        manager.getDefinition('proj-1', 'src/app.ts', 1, 1),
        manager.getDefinition('proj-1', 'src/app.ts', 1, 1),
        manager.getDefinition('proj-1', 'src/app.ts', 1, 1),
      ]);
      assert.equal(spawnCount, 1, 'Concurrent requests must share a single spawn');
      assert.equal(results.length, 5);
      assert.equal(results[0]?.[0]?.path, 'src/math.ts');
    } finally {
      await manager.disposeAll();
    }

    // Now test broken cooldown circuit breaker
    let failingSpawns = 0;
    const brokenManager = createLspManager({
      resolveProjectRoot: () => root,
      adapters: [stubAdapter],
      brokenCooldownMs: 60_000,
      createStdioClient: async () => {
        failingSpawns += 1;
        throw new Error('simulated spawn crash');
      },
    });

    try {
      const first = await brokenManager.getDefinition('proj-1', 'src/app.ts', 1, 1);
      const second = await brokenManager.getDefinition('proj-1', 'src/app.ts', 1, 1);
      assert.deepEqual(first, []);
      assert.deepEqual(second, []);
      assert.equal(failingSpawns, 1, 'Broken server must stay in cooldown without re-spawning');
      const status = brokenManager.getStatus('proj-1');
      assert.equal(status.servers[0]?.state, 'broken');
      assert.match(status.servers[0]?.lastError ?? '', /simulated spawn crash/u);
    } finally {
      await brokenManager.disposeAll();
    }
  });
});

test('saveProjectFile enforces optimistic locking, atomic writes, size limits, and workspace security rails', async () => {
  await withTempDir(async (root) => {
    await withTempDir(async (outsideDir) => {
      await mkdir(join(root, 'src'), { recursive: true });
      await mkdir(join(root, '.git'), { recursive: true });
      await writeFile(join(root, '.git', 'config'), '[core]\n', 'utf8');
      await writeFile(join(root, '.env.local'), 'SECRET=1\n', 'utf8');
      await writeFile(join(root, 'src', 'hello.ts'), 'export const v = 1;\n', 'utf8');
      await writeFile(join(outsideDir, 'outside.ts'), 'export const out = 1;\n', 'utf8');
      await symlink(join(outsideDir, 'outside.ts'), join(root, 'src', 'escape-link.ts'));

      // 1. Read with mtimeMs & save with matching expectedMtimeMs
      const initial = await readProjectFileWithMeta(root, 'src/hello.ts');
      assert.equal(initial.path, 'src/hello.ts');
      assert.equal(initial.text, 'export const v = 1;\n');
      assert.ok(initial.mtimeMs > 0);

      await new Promise((r) => setTimeout(r, 15));
      const saved = await saveProjectFile({
        projectRoot: root,
        relativePath: 'src/hello.ts',
        content: 'export const v = 2;\n',
        expectedMtimeMs: initial.mtimeMs,
      });
      assert.equal(saved.path, 'src/hello.ts');
      assert.ok(saved.mtimeMs >= initial.mtimeMs);
      assert.equal(saved.bytesWritten, Buffer.byteLength('export const v = 2;\n', 'utf8'));
      assert.equal(await readFile(join(root, 'src', 'hello.ts'), 'utf8'), 'export const v = 2;\n');

      // Verify no leftover temp files
      const entries = await readdir(join(root, 'src'));
      assert.equal(
        entries.some((name) => name.startsWith('.atelier-save-')),
        false,
        'No temporary save files should remain',
      );

      // 2. External edit triggers 409 FILE_CONFLICT when saving with stale expectedMtimeMs
      await new Promise((r) => setTimeout(r, 20));
      await writeFile(join(root, 'src', 'hello.ts'), 'export const v = 999;\n', 'utf8');
      await assert.rejects(
        () =>
          saveProjectFile({
            projectRoot: root,
            relativePath: 'src/hello.ts',
            content: 'export const v = 3;\n',
            expectedMtimeMs: saved.mtimeMs,
          }),
        (err: unknown) => {
          assert.ok(err instanceof AppError);
          assert.equal(err.code, 'FILE_CONFLICT');
          assert.equal(err.status, 409);
          assert.equal(typeof err.details?.currentMtimeMs, 'number');
          return true;
        },
      );

      // 3. Force save (omitting expectedMtimeMs) succeeds
      const forced = await saveProjectFile({
        projectRoot: root,
        relativePath: 'src/hello.ts',
        content: 'export const v = 4;\n',
      });
      assert.equal(forced.path, 'src/hello.ts');
      assert.equal(await readFile(join(root, 'src', 'hello.ts'), 'utf8'), 'export const v = 4;\n');

      // 4. External deletion triggers 409 FILE_CONFLICT when expectedMtimeMs is provided
      await rm(join(root, 'src', 'hello.ts'));
      await assert.rejects(
        () =>
          saveProjectFile({
            projectRoot: root,
            relativePath: 'src/hello.ts',
            content: 'export const v = 5;\n',
            expectedMtimeMs: forced.mtimeMs,
          }),
        (err: unknown) => {
          assert.ok(err instanceof AppError);
          assert.equal(err.code, 'FILE_CONFLICT');
          assert.equal(err.status, 409);
          assert.equal(err.details?.currentMtimeMs, null);
          return true;
        },
      );

      // 5. Path traversal, sensitive files, symlinks, and oversized content are rejected
      for (const forbiddenPath of [
        '../outside.ts',
        '.git/config',
        '.env.local',
        'src/escape-link.ts',
      ]) {
        await assert.rejects(
          () =>
            saveProjectFile({
              projectRoot: root,
              relativePath: forbiddenPath,
              content: 'hacked',
            }),
          (err: unknown) => err instanceof AppError && err.status >= 400 && err.status < 500,
          `Expected ${forbiddenPath} to be rejected`,
        );
      }

      await assert.rejects(
        () =>
          saveProjectFile({
            projectRoot: root,
            relativePath: 'src/huge.ts',
            content: 'a'.repeat(MAX_EDITABLE_FILE_BYTES + 1),
          }),
        (err: unknown) =>
          err instanceof AppError && err.code === 'FILE_TOO_LARGE' && err.status === 413,
      );
    });
  });
});

test('HTTP LSP routes serve status, diagnostics, definition, sync, and controlled save (200, 409, 503)', async () => {
  await withTempDir(async (root) => {
    await createSampleTsProject(root);
    let shuttingDown = false;
    const manager = createLspManager({
      resolveProjectRoot: (id) => (id === 'proj-http' ? root : null),
    });
    const route = createLspRoutes({
      lsp: manager,
      resolveProjectRoot: (id) => (id === 'proj-http' ? root : null),
      isShuttingDown: () => shuttingDown,
    });

    const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
      try {
        const url = new URL(req.url ?? '/', 'http://127.0.0.1');
        const parts = url.pathname.split('/').filter(Boolean);
        const handled = await route({ req, res, url, parts, method: req.method ?? 'GET' });
        if (!handled) {
          res.writeHead(404).end();
        }
      } catch (error) {
        sendRequestError(res, error);
      }
    });

    await new Promise<void>((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const baseUrl = `http://127.0.0.1:${address.port}`;

    try {
      // 1. GET status
      const statusRes = await fetch(`${baseUrl}/api/projects/proj-http/lsp/status`);
      assert.equal(statusRes.status, 200);
      const statusJson = (await statusRes.json()) as { projectId: string; servers: unknown[] };
      assert.equal(statusJson.projectId, 'proj-http');

      // 2. PUT save with valid expectedMtimeMs
      const meta = await readProjectFileWithMeta(root, 'src/app.ts');
      await new Promise((r) => setTimeout(r, 15));
      const fixedSource = [
        "import { addNumbers } from './math.js';",
        'export const sum = addNumbers(10, 20);',
        '',
      ].join('\n');
      const saveRes = await fetch(`${baseUrl}/api/projects/proj-http/files/content`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          path: 'src/app.ts',
          content: fixedSource,
          expectedMtimeMs: meta.mtimeMs,
        }),
      });
      assert.equal(saveRes.status, 200);
      const saveJson = (await saveRes.json()) as { path: string; mtimeMs: number };
      assert.equal(saveJson.path, 'src/app.ts');

      // 3. PUT save with stale expectedMtimeMs -> 409 FILE_CONFLICT
      const conflictRes = await fetch(`${baseUrl}/api/projects/proj-http/files/content`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          path: 'src/app.ts',
          content: '// stale overwrite',
          expectedMtimeMs: meta.mtimeMs,
        }),
      });
      assert.equal(conflictRes.status, 409);
      const conflictJson = (await conflictRes.json()) as {
        error: { code: string; details?: { currentMtimeMs?: number } };
      };
      assert.equal(conflictJson.error.code, 'FILE_CONFLICT');
      assert.equal(typeof conflictJson.error.details?.currentMtimeMs, 'number');

      // 4. POST definition via HTTP
      const defRes = await fetch(`${baseUrl}/api/projects/proj-http/lsp/definition`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ path: 'src/app.ts', line: 2, column: 22 }),
      });
      assert.equal(defRes.status, 200);
      const defJson = (await defRes.json()) as { locations: Array<{ path: string; line: number }> };
      assert.ok(defJson.locations.some((loc) => loc.path === 'src/math.ts' && loc.line === 1));

      // 5. 503 during shutdown
      shuttingDown = true;
      const shuttingDownRes = await fetch(`${baseUrl}/api/projects/proj-http/files/content`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ path: 'src/app.ts', content: '// blocked' }),
      });
      assert.equal(shuttingDownRes.status, 503);
    } finally {
      await manager.disposeAll();
      await new Promise<void>((resolveClose) => server.close(() => resolveClose()));
    }
  });
});

test('saveProjectFile preserves POSIX file mode and rejects multi-hardlink targets', async () => {
  if (process.platform === 'win32') return;
  const { chmod, link, stat: fsStat } = await import('node:fs/promises');
  await withTempDir(async (root) => {
    await mkdir(join(root, 'scripts'), { recursive: true });
    const scriptPath = join(root, 'scripts', 'run.sh');
    await writeFile(scriptPath, '#!/bin/sh\necho hi\n', 'utf8');
    await chmod(scriptPath, 0o755);

    const meta = await readProjectFileWithMeta(root, 'scripts/run.sh');
    await new Promise((r) => setTimeout(r, 15));
    await saveProjectFile({
      projectRoot: root,
      relativePath: 'scripts/run.sh',
      content: '#!/bin/sh\necho updated\n',
      expectedMtimeMs: meta.mtimeMs,
    });

    const after = await fsStat(scriptPath);
    assert.equal(after.mode & 0o777, 0o755, 'Expected executable 0o755 mode to be preserved');

    const hardlinkPath = join(root, 'scripts', 'run-hardlink.sh');
    await link(scriptPath, hardlinkPath);
    await assert.rejects(
      () =>
        saveProjectFile({
          projectRoot: root,
          relativePath: 'scripts/run.sh',
          content: '#!/bin/sh\necho blocked\n',
        }),
      (err: unknown) => err instanceof AppError && err.status === 403,
      'Expected multi-hardlink file save to be rejected with 403',
    );
  });
});

test('LspManager disposes in-flight spawns on disposeProject/disposeAll and preserves BrokenRecord backend', async () => {
  await withTempDir(async (root) => {
    await createSampleTsProject(root);
    let disposedCount = 0;
    const spawnGate: { release?: () => void } = {};
    const releasePendingSpawn = (): void => {
      const fn = spawnGate.release;
      fn?.();
    };

    const slowAdapter: LspServerAdapter = {
      id: 'slow-ts',
      languageIds: ['typescript'],
      extensions: ['.ts'],
      resolveRoot: async () => root,
      resolveSpawn: async () => ({
        serverId: 'slow-ts',
        backend: 'ts-native',
        languageIds: ['typescript'],
        root,
        command: 'stub',
      }),
    };

    const manager = createLspManager({
      resolveProjectRoot: () => root,
      adapters: [slowAdapter],
      createStdioClient: async () => {
        await new Promise<void>((resolveGate) => {
          spawnGate.release = resolveGate;
        });
        return {
          serverId: 'slow-ts',
          backend: 'ts-native',
          languageIds: ['typescript'],
          root,
          projectRoot: root,
          state: 'ready',
          syncDocument: async () => undefined,
          notifySaved: async () => undefined,
          closeDocument: async () => undefined,
          ensureFileOpened: async () => undefined,
          waitForDiagnostics: async () => [],
          getDiagnostics: () => [],
          getDefinition: async () => [],
          getReferences: async () => [],
          getHover: async () => null,
          getStatus: () => ({
            serverId: 'slow-ts',
            backend: 'ts-native',
            languageIds: ['typescript'],
            root: '.',
            state: 'ready',
            errorCount: 0,
            warningCount: 0,
          }),
          dispose: async () => {
            disposedCount += 1;
          },
        };
      },
    });

    const pendingCall = manager.getDefinition('proj-1', 'src/app.ts', 1, 1);
    // Wait a tick for spawn to enter stdioFactory
    await new Promise((r) => setTimeout(r, 20));
    await manager.disposeProject('proj-1');
    releasePendingSpawn();
    const result = await pendingCall;
    assert.deepEqual(result, []);
    assert.equal(
      disposedCount,
      1,
      'In-flight spawned client must be disposed after disposeProject',
    );
    assert.equal(manager.getStatus('proj-1').servers.length, 0);

    // Also verify disposeAll() disposes an in-flight spawn immediately
    delete spawnGate.release;
    const pendingOnAll = manager.getDefinition('proj-1', 'src/app.ts', 1, 1);
    await new Promise((r) => setTimeout(r, 20));
    await manager.disposeAll();
    releasePendingSpawn();
    assert.deepEqual(await pendingOnAll, []);
    assert.equal(disposedCount, 2, 'In-flight spawned client must be disposed after disposeAll');

    // Verify BrokenRecord preserves ts-native backend
    const failingManager = createLspManager({
      resolveProjectRoot: () => root,
      adapters: [slowAdapter],
      createStdioClient: async () => {
        throw new Error('ts-native failed');
      },
    });
    try {
      await failingManager.getDefinition('proj-1', 'src/app.ts', 1, 1);
      const status = failingManager.getStatus('proj-1');
      assert.equal(status.servers[0]?.state, 'broken');
      assert.equal(status.servers[0]?.backend, 'ts-native');
    } finally {
      await failingManager.disposeAll();
    }
  });
});

test('closeDocument succeeds for externally deleted files and clears cached diagnostics', async () => {
  await withTempDir(async (root) => {
    await createSampleTsProject(root);
    const manager = createLspManager({
      resolveProjectRoot: () => root,
    });
    try {
      const before = await manager.getDiagnostics('proj-1', { path: 'src/app.ts', waitMs: 8_000 });
      assert.ok(before.diagnostics.length > 0);

      // Delete file externally, then closeDocument must still succeed and clear cached diagnostics
      await rm(join(root, 'src', 'app.ts'));
      await manager.closeDocument('proj-1', 'src/app.ts');

      const afterAll = await manager.getDiagnostics('proj-1');
      assert.equal(
        afterAll.diagnostics.some((d) => d.path === 'src/app.ts'),
        false,
        'Diagnostics for closed file must be cleared',
      );
    } finally {
      await manager.disposeAll();
    }
  });
});

test('Mock push-only stdio LSP deduplicates concurrent didOpen, waits for fresh push diagnostics, and honors AbortSignal', async () => {
  await withTempDir(async (root) => {
    await createSampleTsProject(root);
    const mockServerPath = join(root, 'mock-lsp.mjs');
    const didOpenLogPath = join(root, 'did-open-count.log');
    await writeFile(
      mockServerPath,
      `
import { appendFileSync } from 'node:fs';
let buf = Buffer.alloc(0);
function send(msg) {
  const body = Buffer.from(JSON.stringify(msg), 'utf8');
  process.stdout.write('Content-Length: ' + body.length + '\\r\\n\\r\\n');
  process.stdout.write(body);
}
process.stdin.on('data', (chunk) => {
  buf = Buffer.concat([buf, chunk]);
  while (true) {
    const idx = buf.indexOf('\\r\\n\\r\\n');
    if (idx === -1) break;
    const header = buf.slice(0, idx).toString('utf8');
    const m = /Content-Length:\\s*(\\d+)/i.exec(header);
    if (!m) break;
    const len = Number(m[1]);
    if (buf.length < idx + 4 + len) break;
    const msg = JSON.parse(buf.slice(idx + 4, idx + 4 + len).toString('utf8'));
    buf = buf.slice(idx + 4 + len);
    if (msg.method === 'initialize') {
      send({ jsonrpc: '2.0', id: msg.id, result: { capabilities: { textDocumentSync: 1, definitionProvider: true, hoverProvider: true } } });
    } else if (msg.method === 'textDocument/didOpen') {
      appendFileSync(${JSON.stringify(didOpenLogPath)}, 'open\\n');
      const uri = msg.params.textDocument.uri;
      send({ jsonrpc: '2.0', method: 'textDocument/publishDiagnostics', params: { uri, diagnostics: [{ range: { start: { line: 0, character: 0 }, end: { line: 0, character: 5 } }, severity: 1, message: 'initial error' }] } });
    } else if (msg.method === 'textDocument/didChange') {
      const uri = msg.params.textDocument.uri;
      setTimeout(() => {
        send({ jsonrpc: '2.0', method: 'textDocument/publishDiagnostics', params: { uri, diagnostics: [] } });
      }, 60);
    } else if (msg.method === 'textDocument/definition') {
      if (msg.params.position.line === 99) {
        // Deliberately hang to test AbortSignal cancellation
        return;
      }
      send({ jsonrpc: '2.0', id: msg.id, result: [{ uri: msg.params.textDocument.uri, range: { start: { line: 0, character: 0 }, end: { line: 0, character: 3 } } }] });
    } else if (msg.method === 'textDocument/hover') {
      send({ jsonrpc: '2.0', id: msg.id, result: { contents: { kind: 'markdown', value: 'mock hover' } } });
    } else if (msg.method === 'shutdown') {
      send({ jsonrpc: '2.0', id: msg.id, result: null });
    } else if (msg.method === 'exit') {
      process.exit(0);
    }
  }
});
`,
      'utf8',
    );

    const mockAdapter: LspServerAdapter = {
      id: 'mock-push',
      languageIds: ['typescript'],
      extensions: ['.ts'],
      resolveRoot: async () => root,
      resolveSpawn: async () => ({
        serverId: 'mock-push',
        backend: 'stdio',
        languageIds: ['typescript'],
        root,
        command: process.execPath,
        args: [mockServerPath],
      }),
    };

    const manager = createLspManager({
      resolveProjectRoot: () => root,
      adapters: [mockAdapter],
    });

    try {
      // 1. Concurrent definition + hover must send didOpen exactly once
      const [defs, hover] = await Promise.all([
        manager.getDefinition('proj-1', 'src/app.ts', 1, 1),
        manager.getHover('proj-1', 'src/app.ts', 1, 1),
      ]);
      assert.equal(defs.length, 1);
      assert.equal(hover?.contents, 'mock hover');
      const opens = (await readFile(didOpenLogPath, 'utf8')).trim().split('\n').filter(Boolean);
      assert.equal(opens.length, 1, `Expected exactly 1 didOpen notification, got ${opens.length}`);

      // 2. Initial push diagnostics arrive, then syncDocument clears them; waitForDiagnostics must wait for fresh empty diagnostics
      const firstDiag = await manager.getDiagnostics('proj-1', {
        path: 'src/app.ts',
        waitMs: 2_000,
      });
      assert.equal(firstDiag.diagnostics.length, 1);

      await manager.syncDocument('proj-1', 'src/app.ts', 'export const clean = 1;\n', 2);
      const refreshed = await manager.getDiagnostics('proj-1', {
        path: 'src/app.ts',
        waitMs: 2_000,
      });
      assert.equal(
        refreshed.diagnostics.length,
        0,
        'waitForDiagnostics must wait for fresh push diagnostics after syncDocument',
      );

      // 3. AbortSignal cancels hanging definition request
      const ac = new AbortController();
      const hangingPromise = manager.getDefinition('proj-1', 'src/app.ts', 100, 1, ac.signal);
      setTimeout(() => ac.abort(), 30);
      await assert.rejects(
        () => hangingPromise,
        (err: unknown) =>
          err instanceof AppError && err.code === 'LSP_ABORTED' && err.status === 499,
      );
    } finally {
      await manager.disposeAll();
    }
  });
});

test('createLspRuntime streams ephemeral SSE lsp.diagnostics over /api/events without SSE id or SQLite persistence', async () => {
  const { EventEmitter } = await import('node:events');
  const { createEventRoutes } = await import('#server/http/events/routes.js');
  const { createLspRuntime } = await import('#server/runtime/lsp-runtime.js');
  await withTempDir(async (root) => {
    await createSampleTsProject(root);
    const emitter = new EventEmitter();
    const streams = new Set<ServerResponse>();
    const eventRoute = createEventRoutes(
      {
        cursor: () => 0,
        events: emitter,
        since: () => [],
      },
      streams,
    );
    const server = createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      const handled = eventRoute({
        req,
        res,
        url,
        parts: url.pathname.split('/').filter(Boolean),
        method: req.method ?? 'GET',
      });
      if (!handled) res.writeHead(404).end();
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const addr = server.address();
    assert.ok(addr && typeof addr !== 'string');

    const storeStub: Parameters<typeof createLspRuntime>[0] = {
      get: ((_table: string, id: string) => {
        if (id === 'proj-sse') return { path: root };
        throw new Error('not found');
      }) as Parameters<typeof createLspRuntime>[0]['get'],
      events: emitter,
    };
    const lsp = createLspRuntime(storeStub);
    const ac = new AbortController();

    try {
      const sseRes = await fetch(`http://127.0.0.1:${addr.port}/api/events`, {
        signal: ac.signal,
      });
      assert.equal(sseRes.status, 200);
      const reader = sseRes.body?.getReader();
      assert.ok(reader);

      const chunks: string[] = [];
      const readUntilLsp = (async () => {
        const decoder = new TextDecoder();
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          chunks.push(decoder.decode(value, { stream: true }));
          if (chunks.join('').includes('event: lsp.diagnostics')) break;
        }
      })();

      await lsp.getDiagnostics('proj-sse', { path: 'src/app.ts', waitMs: 8_000 });
      await Promise.race([
        readUntilLsp,
        new Promise((_, rej) => setTimeout(() => rej(new Error('SSE timeout')), 3_000)),
      ]);

      const wire = chunks.join('');
      const frame = wire.split('\n\n').find((block) => block.includes('event: lsp.diagnostics'));
      assert.ok(frame, `Expected lsp.diagnostics SSE frame, got: ${wire}`);
      assert.equal(frame.includes('id: '), false, 'Ephemeral SSE frame must not emit an id: line');
      assert.ok(frame.includes('"projectId":"proj-sse"'));
    } finally {
      ac.abort();
      for (const stream of streams) stream.end();
      await lsp.disposeAll();
      await new Promise<void>((r) => server.close(() => r()));
    }
  });
});

test('disposeProject clears in-flight spawning entries and emits empty diagnostics', async () => {
  await withTempDir(async (root) => {
    await writeFile(join(root, 'demo.fake'), 'hello\n', 'utf8');
    let releaseSpawn!: () => void;
    const spawnGate = new Promise<void>((r) => {
      releaseSpawn = r;
    });
    const fakeAdapter: LspServerAdapter = {
      id: 'fake-slow',
      languageIds: ['fake'],
      extensions: ['.fake'],
      resolveRoot: async () => root,
      resolveSpawn: async () => ({
        serverId: 'fake-slow',
        backend: 'stdio',
        languageIds: ['fake'],
        root,
        command: 'stub',
      }),
    };
    const manager = createLspManager({
      resolveProjectRoot: (id) => (id === 'proj-dispose' ? root : null),
      adapters: [fakeAdapter],
      createStdioClient: async () => {
        await spawnGate;
        throw new Error('aborted after disposeProject');
      },
    });
    try {
      const syncPromise = manager.syncDocument('proj-dispose', 'demo.fake', 'hello\n', 1);
      await new Promise((r) => setTimeout(r, 20));
      assert.equal(manager.getStatus('proj-dispose').servers.length, 1);
      assert.equal(manager.getStatus('proj-dispose').servers[0]?.state, 'starting');

      await manager.disposeProject('proj-dispose');
      assert.equal(
        manager.getStatus('proj-dispose').servers.length,
        0,
        'disposeProject must clear in-flight spawning entries',
      );
      releaseSpawn();
      await syncPromise;
    } finally {
      await manager.disposeAll();
    }
  });
});
