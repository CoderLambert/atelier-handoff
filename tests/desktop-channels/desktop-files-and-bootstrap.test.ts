/**
 * @file 验证桌面原生文件服务与桌面引导层运行时浏览器调用桥的边界行为。
 * @implementation 通过 node:module registerHooks 隔离 Electron 模块，覆盖 saveArtifact 流式限额预检、revealGitFile URL 编码、exportDiagnostics 原子写入与 handleRuntimeBrowserCall 路由及错误处理。
 * @updated 2027-01-01T11:02:00-08:00
 */
import assert from 'node:assert/strict';
import type { ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readdir, readFile, rm, stat } from 'node:fs/promises';
import { registerHooks } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { desktopBrowserProtocolVersion } from '../../shared/desktop/browser.js';
import { AppError } from '../../shared/errors.js';

const mockElectronUrl =
  'data:text/javascript,' +
  encodeURIComponent(`
    export const state = {
      openResult: { canceled: false, filePaths: ['/fixture/dir'] },
      saveResult: { canceled: false, filePath: '' },
      shownInFolder: [],
      openedPaths: [],
      openPathError: '',
      isPackaged: false,
      version: '1.2.3-test',
      quitCalls: 0,
    };
    export const app = {
      get isPackaged() { return state.isPackaged; },
      getVersion: () => state.version,
      getLocale: () => 'zh-CN',
      quit: () => { state.quitCalls += 1; },
      once: () => {},
    };
    export const dialog = {
      showOpenDialog: async () => state.openResult,
      showSaveDialog: async () => state.saveResult,
    };
    export const shell = {
      showItemInFolder: (p) => { state.shownInFolder.push(p); },
      openPath: async (p) => {
        state.openedPaths.push(p);
        return state.openPathError;
      },
    };
    export const ipcMain = {
      handle: () => {},
      removeHandler: () => {},
      on: () => {},
      off: () => {},
    };
    export const powerMonitor = {
      on: () => {},
      off: () => {},
    };
    export class Tray {}
    export const Menu = { buildFromTemplate: () => ({}) };
    export const nativeImage = { createFromPath: () => ({}) };
    export const BrowserWindow = class {};
    export class Notification { static isSupported() { return false; } }
    export const nativeTheme = { shouldUseDarkColors: false, on: () => {}, off: () => {} };
    export const screen = { getPrimaryDisplay: () => ({ workAreaSize: { width: 1280, height: 800 } }) };
  `);

type ElectronMockState = {
  openResult: { canceled: boolean; filePaths: string[] };
  saveResult: { canceled: boolean; filePath: string };
  shownInFolder: string[];
  openedPaths: string[];
  openPathError: string;
  isPackaged: boolean;
  version: string;
  quitCalls: number;
};

const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'electron') return { url: mockElectronUrl, shortCircuit: true };
    return next(specifier, context);
  },
});

const electronMock = (await import(mockElectronUrl)) as { state: ElectronMockState };
const { createNativeFileActionsService } = await import('../../desktop/host/files/service.mjs');
const { handleRuntimeBrowserCall } =
  await import('../../desktop/bootstrap/runtime-browser-bridge.mjs');

const owner = {} as Parameters<
  ReturnType<typeof createNativeFileActionsService>['pickDirectory']
>[0];
const runtime = { origin: 'http://127.0.0.1:4321', pairing: 'pair-token' };
const noopAssert = () => {};

function resetElectronState() {
  electronMock.state.openResult = { canceled: false, filePaths: ['/fixture/dir'] };
  electronMock.state.saveResult = { canceled: false, filePath: '' };
  electronMock.state.shownInFolder.length = 0;
  electronMock.state.openedPaths.length = 0;
  electronMock.state.openPathError = '';
}

test('pickDirectory returns selected path or null when canceled', async () => {
  resetElectronState();
  const service = createNativeFileActionsService();
  assert.equal(await service.pickDirectory(owner, noopAssert), '/fixture/dir');
  electronMock.state.openResult = { canceled: true, filePaths: [] };
  assert.equal(await service.pickDirectory(owner, noopAssert), null);
});

test('saveArtifact encodes artifact id, writes atomically, and revealArtifact handles present/deleted files', async () => {
  resetElectronState();
  const dir = await mkdtemp(join(tmpdir(), 'atelier-files-save-'));
  const targetPath = join(dir, 'report.txt');
  electronMock.state.saveResult = { canceled: false, filePath: targetPath };
  const fetchedUrls: string[] = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request) => {
    fetchedUrls.push(String(input));
    return new Response('hello-artifact', {
      status: 200,
      headers: { 'content-length': '14' },
    });
  }) as typeof fetch;
  try {
    const service = createNativeFileActionsService();
    const saved = await service.saveArtifact(
      owner,
      runtime,
      { id: 'art/1?foo=bar#hash', name: 'report.txt' },
      noopAssert,
    );
    assert.equal(saved, true);
    assert.equal(
      fetchedUrls[0],
      'http://127.0.0.1:4321/api/artifacts/art%2F1%3Ffoo%3Dbar%23hash/download',
    );
    assert.equal(await readFile(targetPath, 'utf8'), 'hello-artifact');
    assert.equal(await service.revealArtifact('art/1?foo=bar#hash', noopAssert), true);
    assert.deepEqual(electronMock.state.shownInFolder, [targetPath]);

    await rm(targetPath, { force: true });
    assert.equal(await service.revealArtifact('art/1?foo=bar#hash', noopAssert), false);
    assert.equal(await service.revealArtifact('unknown-id', noopAssert), false);
  } finally {
    globalThis.fetch = originalFetch;
    await rm(dir, { recursive: true, force: true });
  }
});

test('saveArtifact rejects oversize Content-Length before reading response body', async () => {
  resetElectronState();
  const dir = await mkdtemp(join(tmpdir(), 'atelier-files-cl-'));
  electronMock.state.saveResult = { canceled: false, filePath: join(dir, 'big.bin') };
  let chunksPulled = 0;
  let canceled = false;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    const stream = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          chunksPulled += 1;
          controller.enqueue(new Uint8Array(1024));
        },
        cancel() {
          canceled = true;
        },
      },
      { highWaterMark: 0 },
    );
    return new Response(stream, {
      status: 200,
      headers: { 'content-length': String(20 * 1024 * 1024 + 1) },
    });
  }) as typeof fetch;
  try {
    const service = createNativeFileActionsService();
    await assert.rejects(() =>
      service.saveArtifact(owner, runtime, { id: 'big-cl', name: 'big.bin' }, noopAssert),
    );
    assert.equal(chunksPulled, 0, 'body stream must not be read when Content-Length exceeds limit');
    assert.equal(canceled, true, 'oversize response stream should be canceled');
    assert.deepEqual(await readdir(dir), []);
  } finally {
    globalThis.fetch = originalFetch;
    await rm(dir, { recursive: true, force: true });
  }
});

test('saveArtifact aborts streaming download when cumulative bytes exceed 20 MiB without Content-Length', async () => {
  resetElectronState();
  const dir = await mkdtemp(join(tmpdir(), 'atelier-files-stream-'));
  electronMock.state.saveResult = { canceled: false, filePath: join(dir, 'stream.bin') };
  let chunksProduced = 0;
  let canceled = false;
  const chunk = new Uint8Array(5 * 1024 * 1024); // 5 MiB per chunk
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        chunksProduced += 1;
        if (chunksProduced > 10) {
          controller.close();
          return;
        }
        controller.enqueue(chunk);
      },
      cancel() {
        canceled = true;
      },
    });
    return new Response(stream, { status: 200 });
  }) as typeof fetch;
  try {
    const service = createNativeFileActionsService();
    await assert.rejects(() =>
      service.saveArtifact(owner, runtime, { id: 'big-stream', name: 'stream.bin' }, noopAssert),
    );
    assert.equal(canceled, true, 'stream reader must be canceled on overflow');
    assert.ok(
      chunksProduced <= 6,
      `expected streaming cap to stop early around 5 chunks, got ${chunksProduced}`,
    );
    assert.deepEqual(await readdir(dir), []);
  } finally {
    globalThis.fetch = originalFetch;
    await rm(dir, { recursive: true, force: true });
  }
});

test('revealGitFile URL-encodes projectId and worktreeId and rejects relative locations', async () => {
  resetElectronState();
  const fetchedUrls: string[] = [];
  let responseLocation = '/abs/repo/file.ts';
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request) => {
    fetchedUrls.push(String(input));
    return Response.json({ location: responseLocation });
  }) as typeof fetch;
  try {
    const service = createNativeFileActionsService();
    const ok = await service.revealGitFile(
      runtime,
      { projectId: 'proj/1#a', worktreeId: 'wt/feat#2', path: 'src/index.ts' },
      noopAssert,
    );
    assert.equal(ok, true);
    assert.equal(
      fetchedUrls[0],
      'http://127.0.0.1:4321/api/projects/proj%2F1%23a/git/worktrees/wt%2Ffeat%232/file-location?path=src%2Findex.ts',
    );
    assert.deepEqual(electronMock.state.shownInFolder, ['/abs/repo/file.ts']);

    responseLocation = 'relative/path.ts';
    electronMock.state.shownInFolder.length = 0;
    assert.equal(
      await service.revealGitFile(
        runtime,
        { projectId: 'proj-1', worktreeId: 'wt-1', path: 'src/index.ts' },
        noopAssert,
      ),
      false,
    );
    assert.deepEqual(electronMock.state.shownInFolder, []);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('openGitWorktree encodes ids, validates directory, and surfaces shell.openPath errors', async () => {
  resetElectronState();
  const dir = await mkdtemp(join(tmpdir(), 'atelier-wt-open-'));
  const fetchedUrls: string[] = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request) => {
    fetchedUrls.push(String(input));
    return Response.json({ location: dir });
  }) as typeof fetch;
  try {
    const service = createNativeFileActionsService();
    assert.equal(
      await service.openGitWorktree(
        runtime,
        { projectId: 'proj/x', worktreeId: 'wt/y' },
        noopAssert,
      ),
      true,
    );
    assert.equal(
      fetchedUrls[0],
      'http://127.0.0.1:4321/api/projects/proj%2Fx/git/worktrees/wt%2Fy/location',
    );
    assert.deepEqual(electronMock.state.openedPaths, [dir]);

    electronMock.state.openPathError = 'permission denied';
    await assert.rejects(
      () => service.openGitWorktree(runtime, { projectId: 'proj', worktreeId: 'wt' }, noopAssert),
      /permission denied/,
    );
  } finally {
    globalThis.fetch = originalFetch;
    await rm(dir, { recursive: true, force: true });
  }
});

test('exportDiagnostics writes atomically with 0o600 and cleans up temp file on rename failure', async () => {
  resetElectronState();
  const dir = await mkdtemp(join(tmpdir(), 'atelier-diag-'));
  const targetFile = join(dir, 'atelier-diagnostics.json');
  const blockingDir = join(dir, 'occupied-dir');
  await mkdir(blockingDir);
  try {
    const service = createNativeFileActionsService();
    electronMock.state.saveResult = { canceled: false, filePath: targetFile };
    assert.equal(await service.exportDiagnostics(owner, noopAssert), true);
    const parsed = JSON.parse(await readFile(targetFile, 'utf8')) as {
      formatVersion: number;
      applicationVersion: string;
      runtime: string;
    };
    assert.equal(parsed.formatVersion, 1);
    assert.equal(parsed.applicationVersion, '1.2.3-test');
    assert.equal(parsed.runtime, 'connected');
    if (process.platform !== 'win32') {
      const info = await stat(targetFile);
      assert.equal(info.mode & 0o777, 0o600);
    }

    // Rename onto an existing directory must fail and leave no temp file behind.
    electronMock.state.saveResult = { canceled: false, filePath: blockingDir };
    await assert.rejects(() => service.exportDiagnostics(owner, noopAssert));
    const remaining = await readdir(dir);
    assert.equal(
      remaining.some((name) => name.startsWith('.atelier-diag-')),
      false,
      `temp file leaked in ${dir}: ${remaining.join(', ')}`,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('handleRuntimeBrowserCall routes cancel, policy, dispose, tool success, and AppError fallback', async () => {
  const sent: unknown[] = [];
  const canceled: string[] = [];
  const policies: unknown[] = [];
  const disposed: unknown[] = [];
  let toolBehavior: () => Promise<{ text: string }> = async () => ({ text: 'ok-text' });

  const child = {
    connected: true,
    send(payload: unknown, cb?: (err: Error | null) => void) {
      sent.push(payload);
      cb?.(null);
      return true;
    },
  } as unknown as ChildProcess;

  const projectId = randomUUID();
  const requestId = randomUUID();
  const runId = randomUUID();

  let owned = true;
  let stopping = false;
  const supervisor = { owns: (c: ChildProcess) => owned && c === child } as Parameters<
    typeof handleRuntimeBrowserCall
  >[0]['supervisor'];
  const browser = {
    cancel: (id: string) => {
      canceled.push(id);
    },
    setPluginPolicy: (policy: unknown) => {
      policies.push(policy);
    },
    disposeByScope: (scope: unknown) => {
      disposed.push(scope);
    },
    runTool: async () => toolBehavior(),
  } as unknown as Parameters<typeof handleRuntimeBrowserCall>[0]['browser'];

  // 1. Cancel
  await handleRuntimeBrowserCall({
    child,
    value: {
      type: 'desktop-browser-cancel',
      protocolVersion: desktopBrowserProtocolVersion,
      id: requestId,
    },
    supervisor,
    browser,
    isStopping: () => stopping,
  });
  assert.deepEqual(canceled, [requestId]);

  // 2. Plugin policy
  await handleRuntimeBrowserCall({
    child,
    value: {
      type: 'desktop-browser-plugin-policy',
      protocolVersion: desktopBrowserProtocolVersion,
      globalEnabled: true,
      byProject: { [projectId]: false },
    },
    supervisor,
    browser,
    isStopping: () => stopping,
  });
  assert.deepEqual(policies, [{ globalEnabled: true, byProject: { [projectId]: false } }]);

  // 3. Dispose
  await handleRuntimeBrowserCall({
    child,
    value: {
      type: 'desktop-browser-dispose',
      protocolVersion: desktopBrowserProtocolVersion,
      projectId,
    },
    supervisor,
    browser,
    isStopping: () => stopping,
  });
  assert.deepEqual(disposed, [{ projectId, excludeProjectIds: undefined }]);

  // 4. Tool call success
  const callPayload = {
    type: 'desktop-browser-call',
    protocolVersion: desktopBrowserProtocolVersion,
    id: requestId,
    projectId,
    runId,
    allowedOrigins: ['https://example.com'],
    name: 'browser_open_tab',
    args: { url: 'https://example.com/page' },
  };
  await handleRuntimeBrowserCall({
    child,
    value: callPayload,
    supervisor,
    browser,
    isStopping: () => stopping,
  });
  assert.deepEqual(sent.at(-1), {
    type: 'desktop-browser-result',
    protocolVersion: desktopBrowserProtocolVersion,
    id: requestId,
    text: 'ok-text',
  });

  // 5. AppError preserves known errorCode
  toolBehavior = async () => {
    throw new AppError('DESKTOP_BROWSER_TIMEOUT', 'timed out', 504);
  };
  await handleRuntimeBrowserCall({
    child,
    value: callPayload,
    supervisor,
    browser,
    isStopping: () => stopping,
  });
  assert.deepEqual(sent.at(-1), {
    type: 'desktop-browser-result',
    protocolVersion: desktopBrowserProtocolVersion,
    id: requestId,
    error: 'timed out',
    errorCode: 'DESKTOP_BROWSER_TIMEOUT',
  });

  // 6. Unowned child or stopping host ignores messages
  const sentBefore = sent.length;
  owned = false;
  await handleRuntimeBrowserCall({
    child,
    value: callPayload,
    supervisor,
    browser,
    isStopping: () => stopping,
  });
  owned = true;
  stopping = true;
  await handleRuntimeBrowserCall({
    child,
    value: callPayload,
    supervisor,
    browser,
    isStopping: () => stopping,
  });
  assert.equal(sent.length, sentBefore);
});

test.after(() => {
  hooks.deregister();
});
