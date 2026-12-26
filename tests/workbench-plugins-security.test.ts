/**
 * @file 验证 T02 插件安全加固：scan-local 授权门禁、worker-host child.on('error') 守护与 RPC 超时 unref、以及插件 PTY 环境变量白名单隔离。
 * @implementation 通过真实 HTTP 路由、真实 ChildProcess error 事件注入与真实 PTY 进程环境检查，覆盖默认拒绝、合法子路径放行、兄弟/父目录与符号链接拦截、Worker 异常不击溃主进程及敏感密钥剥离。
 * @updated 2026-12-25T11:30:00-08:00
 */
import assert from 'node:assert/strict';
import { fork, type ChildProcess, type ForkOptions } from 'node:child_process';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import test from 'node:test';
import { AppError } from '#shared/errors.js';
import { Store } from '#server/store.js';
import { createApp } from '#server/app.js';
import { createPluginRoutes } from '#server/http/plugins/routes.js';
import {
  createExternalPluginInstallerService,
  createExternalPluginWorkerHost,
  createPluginLifecycleService,
  createPluginStorageService,
} from '#server/modules/plugins/index.js';
import { pluginTerminalEnvironment } from '#server/modules/terminal/process.js';
import { createPluginHostTerminalAdapter } from '#server/runtime/plugin-terminal-manager.js';

async function writeLocalPluginDir(
  dir: string,
  manifest: Record<string, unknown>,
  files: Record<string, string>,
): Promise<void> {
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'atelier-plugin.json'), JSON.stringify(manifest, null, 2), 'utf8');
  for (const [relPath, content] of Object.entries(files)) {
    const full = join(dir, ...relPath.split('/'));
    await mkdir(dirname(full), { recursive: true });
    await writeFile(full, content, 'utf8');
  }
}

function makeJsonRequest(method: string, urlPath: string, payload?: unknown): IncomingMessage {
  const serialized = payload === undefined ? '' : JSON.stringify(payload);
  const req = Readable.from(serialized ? [Buffer.from(serialized, 'utf8')] : []) as IncomingMessage;
  req.method = method;
  req.url = urlPath;
  req.headers = {
    host: '127.0.0.1:4310',
    'content-type': 'application/json',
  };
  return req;
}

function makeMockResponse(): {
  res: ServerResponse;
  statusCode: () => number;
  bodyText: () => string;
} {
  let status = 200;
  let raw = '';
  const headers = new Map<string, string>();
  const res = {
    get statusCode() {
      return status;
    },
    set statusCode(code: number) {
      status = code;
    },
    setHeader(name: string, value: string) {
      headers.set(name.toLowerCase(), value);
      return res;
    },
    getHeader(name: string) {
      return headers.get(name.toLowerCase());
    },
    writeHead(code: number) {
      status = code;
      return res;
    },
    end(chunk?: string | Buffer) {
      if (chunk !== undefined) {
        raw += typeof chunk === 'string' ? chunk : chunk.toString('utf8');
      }
      return res;
    },
  } as unknown as ServerResponse;

  return {
    res,
    statusCode: () => status,
    bodyText: () => raw,
  };
}

test('HTTP POST /api/plugins/external/scan-local rejects unauthorized paths with 403 LOCAL_PLUGINS_DISABLED and does not self-authorize', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-t02-scan-http-'));
  const dataDir = join(dir, 'data');
  const workspaceDir = join(dir, 'workspace');
  const pluginDir = join(workspaceDir, 'alpha');
  await mkdir(dataDir, { recursive: true });

  await writeLocalPluginDir(
    pluginDir,
    {
      id: 'community.t02-scan-alpha',
      name: 'T02 Alpha',
      description: 'Unauthorized scan target',
      version: '1.0.0',
      apiVersion: 1,
      trustLevel: 'sandboxed',
      permissions: ['storage'],
      uiEntry: 'ui/index.html',
    },
    { 'ui/index.html': '<!doctype html><p>alpha</p>' },
  );

  const store = new Store(dataDir);
  try {
    const lifecycle = createPluginLifecycleService({
      repo: store.plugins,
      transaction: (work) => store.transaction(work),
      emitEvent: (runId, sessionId, type, payload) => store.event(runId, sessionId, type, payload),
    });
    const storage = createPluginStorageService({
      repo: store.plugins,
      lifecycle,
      transaction: (work) => store.transaction(work),
      emitEvent: (runId, sessionId, type, payload) => store.event(runId, sessionId, type, payload),
    });
    const installer = createExternalPluginInstallerService({
      dataDir,
      repo: store.plugins,
      lifecycle,
      transaction: (work) => store.transaction(work),
      emitEvent: (runId, sessionId, type, payload) => store.event(runId, sessionId, type, payload),
      localAuth: { isEnvEnabled: () => false },
    });
    const routes = createPluginRoutes({
      lifecycle,
      storage,
      installer,
      isShuttingDown: () => false,
    });

    const req = makeJsonRequest('POST', '/api/plugins/external/scan-local', { path: workspaceDir });
    const mockRes = makeMockResponse();
    await assert.rejects(
      async () =>
        await routes({
          req,
          res: mockRes.res,
          url: new URL('http://127.0.0.1:4310/api/plugins/external/scan-local'),
          parts: ['api', 'plugins', 'external', 'scan-local'],
          method: 'POST',
        }),
      (err: unknown) =>
        err instanceof AppError && err.status === 403 && err.code === 'LOCAL_PLUGINS_DISABLED',
    );

    // Non-existent path must also return 403 (no filesystem existence oracle)
    await assert.rejects(
      () => installer.scanLocal(join(dir, 'does-not-exist')),
      (err: unknown) =>
        err instanceof AppError && err.status === 403 && err.code === 'LOCAL_PLUGINS_DISABLED',
    );

    // Subsequent preview must still be denied (no self-authorization)
    await assert.rejects(
      () => installer.preview(`local:${pluginDir}`),
      (err: unknown) =>
        err instanceof AppError && err.status === 403 && err.code === 'LOCAL_PLUGINS_DISABLED',
    );
  } finally {
    store.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('scanLocal allows pre-authorized root and legal subpaths, but blocks sibling, parent, and symlink escapes', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-t02-scan-scope-'));
  const dataDir = join(dir, 'data');
  const authorizedRoot = join(dir, 'workspace');
  const subDir = join(authorizedRoot, 'packages', 'demo');
  const siblingDir = join(dir, 'workspace-evil');
  const outsideDir = join(dir, 'outside');
  const escapeLink = join(authorizedRoot, 'escape-link');
  await mkdir(dataDir, { recursive: true });
  await mkdir(outsideDir, { recursive: true });

  await writeLocalPluginDir(
    subDir,
    {
      id: 'community.t02-sub',
      name: 'T02 Sub',
      description: 'Valid subpath plugin',
      version: '1.0.0',
      apiVersion: 1,
      trustLevel: 'sandboxed',
      permissions: ['storage'],
      uiEntry: 'ui/index.html',
    },
    { 'ui/index.html': '<!doctype html><p>sub</p>' },
  );
  await writeLocalPluginDir(
    siblingDir,
    {
      id: 'community.t02-sibling',
      name: 'T02 Sibling',
      description: 'Sibling prefix confusion target',
      version: '1.0.0',
      apiVersion: 1,
      trustLevel: 'sandboxed',
      permissions: ['storage'],
      uiEntry: 'ui/index.html',
    },
    { 'ui/index.html': '<!doctype html><p>sibling</p>' },
  );
  await writeLocalPluginDir(
    join(outsideDir, 'outside-plugin'),
    {
      id: 'community.t02-outside',
      name: 'T02 Outside',
      description: 'Should never be discovered via symlink',
      version: '1.0.0',
      apiVersion: 1,
      trustLevel: 'sandboxed',
      permissions: ['storage'],
      uiEntry: 'ui/index.html',
    },
    { 'ui/index.html': '<!doctype html><p>outside</p>' },
  );
  await symlink(outsideDir, escapeLink);

  const store = new Store(dataDir);
  try {
    const lifecycle = createPluginLifecycleService({
      repo: store.plugins,
      transaction: (work) => store.transaction(work),
      emitEvent: (runId, sessionId, type, payload) => store.event(runId, sessionId, type, payload),
    });
    const installer = createExternalPluginInstallerService({
      dataDir,
      repo: store.plugins,
      lifecycle,
      transaction: (work) => store.transaction(work),
      emitEvent: (runId, sessionId, type, payload) => store.event(runId, sessionId, type, payload),
      localAuth: { isEnvEnabled: () => false },
    });

    installer.authorizeLocalPath(authorizedRoot);

    const rootScan = await installer.scanLocal(authorizedRoot);
    assert.deepEqual(
      rootScan.plugins.map((item) => item.id),
      ['community.t02-sub'],
    );

    const subScan = await installer.scanLocal(join(authorizedRoot, 'packages'));
    assert.deepEqual(
      subScan.plugins.map((item) => item.id),
      ['community.t02-sub'],
    );

    // Prefix-similar sibling directory must be rejected
    await assert.rejects(
      () => installer.scanLocal(siblingDir),
      (err: unknown) =>
        err instanceof AppError && err.status === 403 && err.code === 'LOCAL_PLUGINS_DISABLED',
    );

    // Parent directory of authorized root must be rejected
    await assert.rejects(
      () => installer.scanLocal(dir),
      (err: unknown) =>
        err instanceof AppError && err.status === 403 && err.code === 'LOCAL_PLUGINS_DISABLED',
    );

    // Symlink escaping authorized root must be rejected
    await assert.rejects(
      () => installer.scanLocal(escapeLink),
      (err: unknown) =>
        err instanceof AppError && err.status === 403 && err.code === 'LOCAL_PLUGINS_DISABLED',
    );
  } finally {
    store.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('worker-host handles child error events without crashing the host process, rejects pending RPCs/streams, and records Tier 2 crash diagnostics once', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-t02-worker-err-'));
  const dataDir = join(dir, 'data');
  const pluginDir = join(dir, 'worker-plugin');
  await mkdir(dataDir, { recursive: true });

  await writeLocalPluginDir(
    pluginDir,
    {
      id: 'community.t02-worker',
      name: 'T02 Worker',
      description: 'Worker error test',
      version: '1.0.0',
      apiVersion: 1,
      trustLevel: 'trusted-host',
      permissions: ['backend-worker'],
      uiBundle: 'client/index.mjs',
      serverEntry: 'worker/index.mjs',
    },
    {
      'client/index.mjs': 'export function activate() {}',
      'worker/index.mjs': `
        process.on('message', (msg) => {
          if (msg && msg.kind === 'ping') {
            process.send?.({ kind: 'pong', ts: msg.ts });
            return;
          }
          if (msg && msg.method === 'ping') {
            process.send?.({ id: msg.id, ok: true, result: 'pong' });
          }
          // 'hang' and stream.open intentionally remain open
        });
      `,
    },
  );

  const store = new Store(dataDir);
  let spawnedChild: ChildProcess | undefined;
  try {
    const lifecycle = createPluginLifecycleService({
      repo: store.plugins,
      transaction: (work) => store.transaction(work),
      emitEvent: (runId, sessionId, type, payload) => store.event(runId, sessionId, type, payload),
    });
    await lifecycle.updateTrustPolicy({ allowTrustedHostPlugins: true });
    const installer = createExternalPluginInstallerService({
      dataDir,
      repo: store.plugins,
      lifecycle,
      transaction: (work) => store.transaction(work),
      emitEvent: (runId, sessionId, type, payload) => store.event(runId, sessionId, type, payload),
      localAuth: { isEnvEnabled: () => true },
    });

    const preview = await installer.preview(`local:${pluginDir}`);
    await installer.install({
      source: `local:${pluginDir}`,
      expectedDigest: preview.packageDigest,
      grantedPermissions: preview.manifest.permissions,
      confirmPermissions: true,
      confirmTrustedHost: true,
    });

    const workerHost = createExternalPluginWorkerHost({
      lifecycle,
      dataDir,
      defaultTimeoutMs: 5000,
      forkImpl: (modulePath: string, args: readonly string[], options: ForkOptions) => {
        const child = fork(modulePath, args, options);
        spawnedChild = child;
        return child;
      },
    });

    try {
      const pong = await workerHost.call('community.t02-worker', 'ping');
      assert.equal(pong, 'pong');
      assert.ok(spawnedChild, 'Expected real child process to be captured');
      assert.equal(spawnedChild.listenerCount('error') > 0, true);

      let streamErrorCode: string | undefined;
      await workerHost.openStream(
        'community.t02-worker',
        { method: 'watch' },
        {
          onChunk: () => undefined,
          onError: (err) => {
            streamErrorCode = err.code;
          },
        },
      );

      const pendingCall = workerHost.call('community.t02-worker', 'hang');
      // Allow RPC message to be dispatched before emitting child error
      await new Promise((resolve) => setTimeout(resolve, 30));

      spawnedChild.emit('error', new Error('simulated EACCES ipc failure'));

      await assert.rejects(
        () => pendingCall,
        (err: unknown) =>
          err instanceof AppError && err.code === 'PLUGIN_WORKER_EXITED' && err.status === 502,
      );
      assert.equal(streamErrorCode, 'PLUGIN_WORKER_EXITED');

      assert.equal(workerHost.isRunning('community.t02-worker'), false);
      const diag = workerHost
        .getDiagnostics()
        .find((item) => item.pluginId === 'community.t02-worker');
      assert.ok(diag);
      assert.equal(diag.crashCount, 1);
      assert.match(diag.lastError ?? '', /simulated EACCES ipc failure/i);

      // Emitting a trailing 'exit' must not double-count crashes
      await new Promise((resolve) => setTimeout(resolve, 50));
      const diagAfterExit = workerHost
        .getDiagnostics()
        .find((item) => item.pluginId === 'community.t02-worker');
      assert.equal(diagAfterExit?.crashCount, 1);
    } finally {
      workerHost.terminateAll();
    }
  } finally {
    store.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('pluginTerminalEnvironment strictly allowlists safe vars and strips host API keys and tokens on POSIX and Windows', () => {
  const dirtyPosixEnv: NodeJS.ProcessEnv = {
    PATH: '/opt/atelier/bin:/usr/local/bin:/usr/bin:/bin',
    HOME: '/home/dev',
    USER: 'dev',
    SHELL: '/bin/bash',
    TERM: 'dumb',
    LANG: 'en_US.UTF-8',
    LC_ALL: 'en_US.UTF-8',
    LC_CTYPE: 'UTF-8',
    LC_API_KEY: 'lc-api-secret',
    LC_SECRET: 'lc-secret',
    TMPDIR: '/tmp',
    TZ: 'UTC',
    ANTHROPIC_API_KEY: 'sk-ant-secret',
    OPENAI_API_KEY: 'sk-openai-secret',
    GEMINI_API_KEY: 'gemini-secret',
    GITHUB_TOKEN: 'ghp_secret',
    AWS_SECRET_ACCESS_KEY: 'aws-secret',
    TELEGRAM_BOT_TOKEN: '123:telegram-secret',
    DATABASE_URL: 'postgres://secret',
    ATELIER_TOKEN: 'atelier-secret',
    NODE_OPTIONS: '--require /evil.js',
    TMUX: '/tmp/tmux-1000/default,123,0',
    HERDR_SESSION: 'default',
    CUSTOM_SECRET_VAR: 'top-secret',
  };

  const posixClean = pluginTerminalEnvironment(dirtyPosixEnv, '/opt/atelier/bin', 'linux');
  assert.equal(posixClean.PATH, '/usr/local/bin:/usr/bin:/bin');
  assert.equal(posixClean.HOME, '/home/dev');
  assert.equal(posixClean.USER, 'dev');
  assert.equal(posixClean.SHELL, '/bin/bash');
  assert.equal(posixClean.TERM, 'xterm-256color');
  assert.equal(posixClean.COLORTERM, 'truecolor');
  assert.equal(posixClean.TERM_PROGRAM, 'atelier');
  assert.equal(posixClean.LANG, 'en_US.UTF-8');
  assert.equal(posixClean.LC_ALL, 'en_US.UTF-8');
  assert.equal(posixClean.LC_CTYPE, 'UTF-8');
  assert.equal(posixClean.TMPDIR, '/tmp');
  assert.equal(posixClean.TZ, 'UTC');

  for (const leaked of [
    'ANTHROPIC_API_KEY',
    'OPENAI_API_KEY',
    'GEMINI_API_KEY',
    'GITHUB_TOKEN',
    'AWS_SECRET_ACCESS_KEY',
    'TELEGRAM_BOT_TOKEN',
    'DATABASE_URL',
    'ATELIER_TOKEN',
    'NODE_OPTIONS',
    'TMUX',
    'HERDR_SESSION',
    'LC_API_KEY',
    'LC_SECRET',
    'CUSTOM_SECRET_VAR',
  ]) {
    assert.equal(posixClean[leaked], undefined, `Expected ${leaked} to be stripped`);
  }

  const dirtyWinEnv: NodeJS.ProcessEnv = {
    Path: 'C:\\Atelier\\bin;C:\\Windows\\System32;C:\\Windows',
    SystemRoot: 'C:\\Windows',
    ComSpec: 'C:\\Windows\\System32\\cmd.exe',
    PATHEXT: '.COM;.EXE;.BAT',
    USERPROFILE: 'C:\\Users\\dev',
    TEMP: 'C:\\Users\\dev\\AppData\\Local\\Temp',
    lc_all: 'en_US.UTF-8',
    LC_TOKEN: 'win-lc-secret',
    ANTHROPIC_API_KEY: 'sk-ant-win-secret',
    GITHUB_TOKEN: 'ghp_win_secret',
    OPENAI_API_KEY: 'sk-openai-win-secret',
  };
  const winClean = pluginTerminalEnvironment(dirtyWinEnv, 'C:\\Atelier\\bin', 'win32');
  assert.equal(winClean.Path, 'C:\\Windows\\System32;C:\\Windows');
  assert.equal(winClean.SystemRoot, 'C:\\Windows');
  assert.equal(winClean.ComSpec, 'C:\\Windows\\System32\\cmd.exe');
  assert.equal(winClean.PATHEXT, '.COM;.EXE;.BAT');
  assert.equal(winClean.USERPROFILE, 'C:\\Users\\dev');
  assert.equal(winClean.TEMP, 'C:\\Users\\dev\\AppData\\Local\\Temp');
  assert.equal(winClean.lc_all, 'en_US.UTF-8');
  assert.equal(winClean.LC_TOKEN, undefined);
  assert.equal(winClean.ANTHROPIC_API_KEY, undefined);
  assert.equal(winClean.GITHUB_TOKEN, undefined);
  assert.equal(winClean.OPENAI_API_KEY, undefined);
});

test('createPluginHostTerminalAdapter spawns plugin PTY without leaking host secrets from process.env', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-t02-pty-env-'));
  const prevAnthropic = process.env.ANTHROPIC_API_KEY;
  const prevGithub = process.env.GITHUB_TOKEN;
  process.env.ANTHROPIC_API_KEY = 'sk-ant-t02-must-not-leak';
  process.env.GITHUB_TOKEN = 'ghp_t02_must_not_leak';

  const adapter = createPluginHostTerminalAdapter({
    projects: {
      getProject: (id) => (id === 'proj-1' ? { id: 'proj-1', path: dir } : undefined),
    },
    supported: true,
  });

  try {
    let output = '';
    const marker = '__T02_ENV_DONE__';
    let resolveDone: (() => void) | undefined;
    const donePromise = new Promise<void>((resolve) => {
      resolveDone = resolve;
    });

    const created = await adapter.create('community.t02-pty', 'proj-1', {
      onData: (chunk) => {
        output += chunk;
        if (output.includes(marker)) {
          resolveDone?.();
        }
      },
    });

    adapter.write(
      'community.t02-pty',
      'proj-1',
      created.terminalId,
      `printf "A=%s G=%s %s%s\\n" "$ANTHROPIC_API_KEY" "$GITHUB_TOKEN" "__T02_ENV_" "DONE__"\n`,
    );

    await Promise.race([
      donePromise,
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error(`Timed out waiting for PTY output: ${output}`)), 4000),
      ),
    ]);

    assert.equal(output.includes('sk-ant-t02-must-not-leak'), false);
    assert.equal(output.includes('ghp_t02_must_not_leak'), false);
    assert.match(output, /A= G= __T02_ENV_DONE__/);
  } finally {
    await adapter.closeAll({ permanent: true });
    if (prevAnthropic === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = prevAnthropic;
    if (prevGithub === undefined) delete process.env.GITHUB_TOKEN;
    else process.env.GITHUB_TOKEN = prevGithub;
    await rm(dir, { recursive: true, force: true });
  }
});

test('POST /api/projects/pick-directory authorizes the OS-picked directory for scan-local without ATELIER_ENABLE_LOCAL_PLUGINS', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-t02-picker-auth-'));
  const pickedDir = join(dir, 'picked-plugins');
  const unpickedSibling = join(dir, 'unpicked-plugins');
  const prevFlag = process.env.ATELIER_ENABLE_LOCAL_PLUGINS;
  delete process.env.ATELIER_ENABLE_LOCAL_PLUGINS;

  await writeLocalPluginDir(
    join(pickedDir, 'sample-plugin'),
    {
      id: 'community.picker-auth',
      name: 'Picker Auth Plugin',
      description: 'Picked via OS dialog',
      version: '1.0.0',
      apiVersion: 1,
      trustLevel: 'sandboxed',
      permissions: ['storage'],
      uiEntry: 'ui/index.html',
    },
    { 'ui/index.html': '<!doctype html><p>picked</p>' },
  );
  await writeLocalPluginDir(
    join(unpickedSibling, 'other-plugin'),
    {
      id: 'community.unpicked-sibling',
      name: 'Unpicked Sibling',
      description: 'Unpicked sibling plugin',
      version: '1.0.0',
      apiVersion: 1,
      trustLevel: 'sandboxed',
      permissions: ['storage'],
      uiEntry: 'ui/index.html',
    },
    { 'ui/index.html': '<!doctype html><p>sibling</p>' },
  );

  const app = await createApp({
    data: join(dir, 'data'),
    root: dir,
    pickDirectory: async () => pickedDir,
  });

  try {
    await new Promise<void>((resolve) => app.server.listen(0, '127.0.0.1', resolve));
    const addr = app.server.address();
    assert.ok(addr && typeof addr === 'object');
    const baseUrl = `http://127.0.0.1:${addr.port}`;
    const bootRes = await fetch(`${baseUrl}/api/bootstrap`);
    assert.equal(bootRes.status, 200);
    const boot = (await bootRes.json()) as { csrfToken: string };
    const authHeaders = {
      'content-type': 'application/json',
      'x-atelier-token': boot.csrfToken,
    };

    // 1. Before picking, scan-local must reject with 403 LOCAL_PLUGINS_DISABLED.
    const preScan = await fetch(`${baseUrl}/api/plugins/external/scan-local`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ path: pickedDir }),
    });
    assert.equal(preScan.status, 403);

    // 2. Native directory picker returns pickedDir and authorizes it server-side.
    const pickRes = await fetch(`${baseUrl}/api/projects/pick-directory`, {
      method: 'POST',
      headers: authHeaders,
      body: '{}',
    });
    assert.equal(pickRes.status, 200);
    const pickJson = (await pickRes.json()) as { path: string | null };
    assert.equal(pickJson.path, pickedDir);

    // 3. scan-local on the picked directory now succeeds without ATELIER_ENABLE_LOCAL_PLUGINS.
    const postScan = await fetch(`${baseUrl}/api/plugins/external/scan-local`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ path: pickedDir }),
    });
    assert.equal(postScan.status, 200);
    const scanJson = (await postScan.json()) as { plugins: Array<{ id: string }> };
    assert.equal(
      scanJson.plugins.some((item) => item.id === 'community.picker-auth'),
      true,
    );

    // 4. Unpicked sibling directory remains blocked with 403.
    const siblingScan = await fetch(`${baseUrl}/api/plugins/external/scan-local`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ path: unpickedSibling }),
    });
    assert.equal(siblingScan.status, 403);
  } finally {
    await app.close();
    if (prevFlag === undefined) delete process.env.ATELIER_ENABLE_LOCAL_PLUGINS;
    else process.env.ATELIER_ENABLE_LOCAL_PLUGINS = prevFlag;
    await rm(dir, { recursive: true, force: true });
  }
});
