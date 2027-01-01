/**
 * @file 覆盖 Phase 3 T10：/plugin-assets 静态资源隔离与 Origin: null ESM CORS、声明式 storageTools MCP 映射及 Node.js fork Worker 超时/停用强杀测试。
 * @implementation 使用真实 HTTP Server、临时隔离数据根、真实子进程 Worker 与实时事件收集器验证全链路安全边界。
 * @updated 2026-12-20T06:29:00-08:00
 */
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { z } from 'zod';
import { AppError } from '#shared/errors.js';
import { externalPluginManifestSchema } from '#shared/plugins/index.js';
import { Store } from '../../server/store.js';
import {
  createExternalPluginInstallerService,
  createExternalPluginWorkerHost,
  createPluginLifecycleService,
  createPluginStorageService,
  registerExternalPluginStorageTools,
  registerExternalPluginWorkerTools,
} from '../../server/modules/plugins/index.js';
import { createExternalPluginAssetRoute } from '../../server/http/plugins/asset-route.js';
import { createRequestHandler } from '../../server/http/request-handler.js';

test('T10: /plugin-assets serves Origin: null ESM with strict CORS/CSP and blocks symlinks', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'atelier-t10-asset-data-'));
  const srcDir = await mkdtemp(join(tmpdir(), 'atelier-t10-asset-src-'));
  const store = new Store(dataDir);
  const server = createServer();

  try {
    await mkdir(join(srcDir, 'ui'), { recursive: true });
    await writeFile(
      join(srcDir, 'atelier-plugin.json'),
      JSON.stringify({
        id: 'acme.asset-test',
        name: 'Asset Test',
        description: 'Tests Origin null ESM asset serving.',
        version: '1.0.0',
        apiVersion: 1,
        permissions: ['storage'],
        uiEntry: 'ui/index.html',
      }),
    );
    await writeFile(
      join(srcDir, 'ui', 'index.html'),
      '<!doctype html><script type="module" src="./app.mjs"></script>',
    );
    await writeFile(join(srcDir, 'ui', 'app.mjs'), 'export const ok = true;\n');

    const lifecycle = createPluginLifecycleService({
      repo: store.plugins,
      transaction: (work) => store.transaction(work),
      emitEvent: () => undefined,
    });
    const installer = createExternalPluginInstallerService({
      dataDir,
      repo: store.plugins,
      lifecycle,
      transaction: (work) => store.transaction(work),
      emitEvent: () => undefined,
      localAuth: { isEnvEnabled: () => true },
    });

    const preview = await installer.preview(`local:${srcDir}`);
    await installer.install({
      source: `local:${srcDir}`,
      expectedDigest: preview.packageDigest,
      grantedPermissions: ['storage'],
      confirmPermissions: true,
    });

    // Inject a symlink directly into the installed directory to verify runtime realpath guard
    const record = lifecycle.getInstalledRecord('acme.asset-test');
    assert.ok(record);
    await symlink('/etc/hosts', join(record.installDir, 'ui', 'escape.txt'));

    const handler = createRequestHandler({
      root: dataDir,
      csrfToken: 'test-csrf',
      isShuttingDown: () => false,
      routes: [createExternalPluginAssetRoute(lifecycle)],
    });
    server.on('request', (req, res) => void handler(req, res));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    // 1. Opaque Origin: null + cross-site ESM request succeeds with required CORS/CSP headers
    const esmRes = await fetch(`${baseUrl}/plugin-assets/acme.asset-test/local/ui/app.mjs`, {
      headers: { Origin: 'null', 'Sec-Fetch-Site': 'cross-site' },
    });
    assert.equal(esmRes.status, 200);
    assert.equal(esmRes.headers.get('access-control-allow-origin'), '*');
    assert.equal(esmRes.headers.get('cross-origin-resource-policy'), 'cross-origin');
    assert.equal(esmRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(esmRes.headers.get('access-control-allow-credentials'), null);
    assert.equal(esmRes.headers.get('x-frame-options'), null);
    const csp = esmRes.headers.get('content-security-policy') ?? '';
    assert.ok(csp.includes("connect-src 'none'"));
    assert.ok(csp.includes("frame-ancestors 'self'"));
    assert.match(await esmRes.text(), /export const ok = true/);

    // 2. Symlink escape blocked with 403
    const escapeRes = await fetch(`${baseUrl}/plugin-assets/acme.asset-test/local/ui/escape.txt`, {
      headers: { Origin: 'null' },
    });
    assert.equal(escapeRes.status, 403);

    // 3. Wrong versionKey blocked with 404
    const mismatchRes = await fetch(
      `${baseUrl}/plugin-assets/acme.asset-test/wrong-sha/ui/app.mjs`,
    );
    assert.equal(mismatchRes.status, 404);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    store.close();
    await rm(dataDir, { recursive: true, force: true });
    await rm(srcDir, { recursive: true, force: true });
  }
});

test('T10: declarative storageTools map to controlled MCP tools with SSE sync and runtime disable guard', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'atelier-t10-mcp-data-'));
  const srcDir = await mkdtemp(join(tmpdir(), 'atelier-t10-mcp-src-'));
  const events: Array<{ type: string; payload: Record<string, unknown> }> = [];
  const store = new Store(dataDir);
  try {
    await mkdir(join(srcDir, 'ui'), { recursive: true });
    await writeFile(
      join(srcDir, 'atelier-plugin.json'),
      JSON.stringify({
        id: 'acme.todo-kanban',
        name: 'Todo Kanban',
        description: 'Zero-process declarative storageTools test.',
        version: '1.0.0',
        apiVersion: 1,
        permissions: ['storage', 'mcp-tools'],
        uiEntry: 'ui/index.html',
        contributes: {
          rail: { group: 'workspace', order: 50 },
          storageTools: [
            {
              name: 'todo_list',
              description: 'List all todo cards in the current project kanban board.',
              collection: 'todos',
              operations: ['list'],
            },
            {
              name: 'todo_upsert',
              description: 'Create or update a todo card by id in the current project board.',
              collection: 'todos',
              operations: ['upsert'],
            },
            {
              name: 'todo_delete',
              description: 'Delete a todo card by id from the current project board.',
              collection: 'todos',
              operations: ['delete'],
            },
          ],
        },
      }),
    );
    await writeFile(join(srcDir, 'ui', 'index.html'), '<h1>Todo</h1>');

    const lifecycle = createPluginLifecycleService({
      repo: store.plugins,
      transaction: (work) => store.transaction(work),
      emitEvent: (_r, _s, type, payload) => events.push({ type, payload }),
    });
    const storage = createPluginStorageService({
      repo: store.plugins,
      lifecycle,
      transaction: (work) => store.transaction(work),
      emitEvent: (_r, _s, type, payload) => events.push({ type, payload }),
    });
    const installer = createExternalPluginInstallerService({
      dataDir,
      repo: store.plugins,
      lifecycle,
      transaction: (work) => store.transaction(work),
      emitEvent: (_r, _s, type, payload) => events.push({ type, payload }),
      localAuth: { isEnvEnabled: () => true },
    });

    const preview = await installer.preview(`local:${srcDir}`);
    await installer.install({
      source: `local:${srcDir}`,
      expectedDigest: preview.packageDigest,
      grantedPermissions: ['storage', 'mcp-tools'],
      confirmPermissions: true,
    });

    const handlers = new Map<string, (args: Record<string, unknown>) => Promise<unknown>>();
    const mcpTools: unknown[] = [];
    const projectId = '11111111-1111-1111-1111-111111111111';

    const testSignal = new AbortController().signal;
    registerExternalPluginStorageTools(
      {
        run: { mode: 'edit' },
        projectId,
        pluginLifecycle: lifecycle,
        pluginStorage: storage,
        verifyCurrent: () => undefined,
        verifyDispatch: async () => undefined,
        toolSignal: () => testSignal,
        approve: async () => undefined,
        event: () => undefined,
      },
      {
        custom: (name, _desc, _schema, handler) => {
          handlers.set(name, (args) =>
            (handler as (a: Record<string, unknown>, id: string) => Promise<unknown>)(
              args,
              `call-${name}`,
            ),
          );
          return { name };
        },
        mcpTools,
      },
    );

    assert.deepEqual([...handlers.keys()].sort(), ['todo_delete', 'todo_list', 'todo_upsert']);

    // Upsert via MCP tool -> persists & broadcasts plugins.storage.updated
    await handlers.get('todo_upsert')?.({
      id: 'task-1',
      value: { title: 'Write T10 tests', column: 'doing' },
    });
    assert.ok(
      events.some(
        (e) =>
          e.type === 'plugins.storage.updated' &&
          e.payload.pluginId === 'acme.todo-kanban' &&
          e.payload.key === 'todos:task-1',
      ),
    );

    const listed = (await handlers.get('todo_list')?.({})) as {
      items: Array<{ id: string; value: { title: string } }>;
    };
    assert.equal(listed.items.length, 1);
    assert.equal(listed.items[0]?.id, 'task-1');
    assert.equal(listed.items[0]?.value.title, 'Write T10 tests');

    // Disable plugin mid-run -> execution-time guard rejects with 403 PLUGIN_DISABLED
    await lifecycle.updatePreference({
      pluginId: 'acme.todo-kanban',
      projectId,
      enabled: false,
    });
    await assert.rejects(
      () => {
        const fn = handlers.get('todo_list');
        assert.ok(fn);
        return fn({});
      },
      (err: unknown) =>
        err instanceof AppError && err.code === 'PLUGIN_DISABLED' && err.status === 403,
    );
  } finally {
    store.close();
    await rm(dataDir, { recursive: true, force: true });
    await rm(srcDir, { recursive: true, force: true });
  }
});

test('T10: Node.js fork Worker isolates env secrets and SIGKILLs on timeout or plugin disable', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'atelier-t10-worker-data-'));
  const srcDir = await mkdtemp(join(tmpdir(), 'atelier-t10-worker-src-'));
  const store = new Store(dataDir);
  const prevSecret = process.env.ATELIER_TEST_SECRET;
  process.env.ATELIER_TEST_SECRET = 'top-secret-value';

  const lifecycle = createPluginLifecycleService({
    repo: store.plugins,
    transaction: (work) => store.transaction(work),
    emitEvent: () => undefined,
  });
  const workerHost = createExternalPluginWorkerHost({
    lifecycle,
    defaultTimeoutMs: 500,
  });

  try {
    await mkdir(join(srcDir, 'ui'), { recursive: true });
    await mkdir(join(srcDir, 'server'), { recursive: true });
    await writeFile(
      join(srcDir, 'atelier-plugin.json'),
      JSON.stringify({
        id: 'acme.worker-demo',
        name: 'Worker Demo',
        description: 'Isolated Node worker test.',
        version: '1.0.0',
        apiVersion: 1,
        permissions: ['backend-worker'],
        uiEntry: 'ui/index.html',
        serverEntry: 'server/index.mjs',
      }),
    );
    await writeFile(join(srcDir, 'ui', 'index.html'), '<h1>Worker</h1>');
    await writeFile(
      join(srcDir, 'server', 'index.mjs'),
      `process.on('message', (msg) => {
        if (!msg || typeof msg.id !== 'string') return;
        if (msg.method === 'inspectEnv') {
          process.send({
            id: msg.id,
            ok: true,
            result: {
              pluginId: process.env.ATELIER_PLUGIN_ID,
              hasSecret: 'ATELIER_TEST_SECRET' in process.env,
            },
          });
          return;
        }
        if (msg.method === 'hang') {
          // Never respond to trigger timeout SIGKILL
          return;
        }
        process.send({ id: msg.id, ok: false, error: { code: 'UNKNOWN', message: 'Unknown method' } });
      });`,
    );

    const installer = createExternalPluginInstallerService({
      dataDir,
      repo: store.plugins,
      lifecycle,
      transaction: (work) => store.transaction(work),
      emitEvent: () => undefined,
      localAuth: { isEnvEnabled: () => true },
    });
    const preview = await installer.preview(`local:${srcDir}`);
    await installer.install({
      source: `local:${srcDir}`,
      expectedDigest: preview.packageDigest,
      grantedPermissions: ['backend-worker'],
      confirmPermissions: true,
    });

    // 1. Call worker -> verifies env sanitization
    const envInfo = (await workerHost.call('acme.worker-demo', 'inspectEnv')) as {
      pluginId: string;
      hasSecret: boolean;
    };
    assert.equal(envInfo.pluginId, 'acme.worker-demo');
    assert.equal(envInfo.hasSecret, false);
    assert.equal(workerHost.isRunning('acme.worker-demo'), true);

    // 2. Timeout -> SIGKILL immediately
    await assert.rejects(
      () => workerHost.call('acme.worker-demo', 'hang', null, { timeoutMs: 250 }),
      (err: unknown) =>
        err instanceof AppError && err.code === 'PLUGIN_WORKER_TIMEOUT' && err.status === 504,
    );
    assert.equal(workerHost.isRunning('acme.worker-demo'), false);

    // 3. Respawn and then disable plugin -> SIGKILL via lifecycle hook
    await workerHost.call('acme.worker-demo', 'inspectEnv');
    assert.equal(workerHost.isRunning('acme.worker-demo'), true);
    await lifecycle.updatePreference({ pluginId: 'acme.worker-demo', enabled: false });
    assert.equal(workerHost.isRunning('acme.worker-demo'), false);
  } finally {
    workerHost.terminateAll();
    if (prevSecret === undefined) delete process.env.ATELIER_TEST_SECRET;
    else process.env.ATELIER_TEST_SECRET = prevSecret;
    store.close();
    await rm(dataDir, { recursive: true, force: true });
    await rm(srcDir, { recursive: true, force: true });
  }
});

test('T10 regression: workerHost deduplicates concurrent spawns, enforces backend-worker permission, and storageTools never overwrite built-in MCP tools', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'atelier-t10-reg-data-'));
  const srcDir = await mkdtemp(join(tmpdir(), 'atelier-t10-reg-src-'));
  const noWorkerDir = await mkdtemp(join(tmpdir(), 'atelier-t10-reg-noworker-'));
  const store = new Store(dataDir);
  const lifecycle = createPluginLifecycleService({
    repo: store.plugins,
    transaction: (work) => store.transaction(work),
    emitEvent: () => undefined,
  });
  const storage = createPluginStorageService({
    repo: store.plugins,
    lifecycle,
    transaction: (work) => store.transaction(work),
    emitEvent: () => undefined,
  });
  const workerHost = createExternalPluginWorkerHost({ lifecycle, defaultTimeoutMs: 3000 });

  try {
    await mkdir(join(srcDir, 'ui'), { recursive: true });
    await mkdir(join(srcDir, 'server'), { recursive: true });
    await writeFile(join(srcDir, 'ui', 'index.html'), '<h1>W</h1>');
    await writeFile(
      join(srcDir, 'atelier-plugin.json'),
      JSON.stringify({
        id: 'acme.concurrent-worker',
        name: 'Concurrent Worker',
        description: 'Tests single-flight spawn and MCP collision.',
        version: '1.0.0',
        apiVersion: 1,
        permissions: ['backend-worker', 'storage', 'mcp-tools'],
        uiEntry: 'ui/index.html',
        serverEntry: 'server/index.mjs',
        contributes: {
          storageTools: [
            {
              name: 'ticket_create',
              description: 'Collides with built-in tool name',
              collection: 'items',
              operations: ['list'],
            },
            {
              name: 'acme_safe_list',
              description: 'Non-colliding tool',
              collection: 'items',
              operations: ['list'],
            },
          ],
        },
      }),
    );
    await writeFile(
      join(srcDir, 'server', 'index.mjs'),
      `process.on('message', (msg) => {
        if (!msg || typeof msg.id !== 'string') return;
        process.send({ id: msg.id, ok: true, result: { pid: process.pid } });
      });`,
    );

    await mkdir(join(noWorkerDir, 'ui'), { recursive: true });
    await writeFile(join(noWorkerDir, 'ui', 'index.html'), '<h1>NoWorker</h1>');
    await writeFile(
      join(noWorkerDir, 'atelier-plugin.json'),
      JSON.stringify({
        id: 'acme.no-worker',
        name: 'No Worker',
        description: 'Plugin without backend-worker permission.',
        version: '1.0.0',
        apiVersion: 1,
        permissions: ['storage'],
        uiEntry: 'ui/index.html',
      }),
    );

    const installer = createExternalPluginInstallerService({
      dataDir,
      repo: store.plugins,
      lifecycle,
      transaction: (work) => store.transaction(work),
      emitEvent: () => undefined,
      localAuth: { isEnvEnabled: () => true },
    });
    const p1 = await installer.preview(`local:${srcDir}`);
    await installer.install({
      source: `local:${srcDir}`,
      expectedDigest: p1.packageDigest,
      grantedPermissions: ['backend-worker', 'storage', 'mcp-tools'],
      confirmPermissions: true,
    });
    const p2 = await installer.preview(`local:${noWorkerDir}`);
    await installer.install({
      source: `local:${noWorkerDir}`,
      expectedDigest: p2.packageDigest,
      grantedPermissions: ['storage'],
      confirmPermissions: true,
    });

    // 1. Concurrent calls spawn only ONE worker PID (no orphaned child process)
    const [r1, r2] = (await Promise.all([
      workerHost.call('acme.concurrent-worker', 'pid'),
      workerHost.call('acme.concurrent-worker', 'pid'),
    ])) as Array<{ pid: number }>;
    assert.ok(r1?.pid);
    assert.equal(r1.pid, r2?.pid);

    // 1b. Globally disabled + project-enabled override still allows project-scoped worker call
    await lifecycle.updatePreference({ pluginId: 'acme.concurrent-worker', enabled: false });
    await lifecycle.updatePreference({
      pluginId: 'acme.concurrent-worker',
      projectId: 'proj-override',
      enabled: true,
    });
    const overrideRes = (await workerHost.call('acme.concurrent-worker', 'pid', null, {
      projectId: 'proj-override',
    })) as { pid: number };
    assert.ok(overrideRes.pid > 0);
    await assert.rejects(
      () => workerHost.call('acme.concurrent-worker', 'pid', null, { projectId: 'proj-other' }),
      (err: unknown) =>
        err instanceof AppError && err.code === 'PLUGIN_DISABLED' && err.status === 403,
    );
    await lifecycle.updatePreference({ pluginId: 'acme.concurrent-worker', enabled: true });

    // 1c. Project-scoped disable of proj-b does NOT kill proj-a's isolated worker
    const projABefore = (await workerHost.call('acme.concurrent-worker', 'pid', null, {
      projectId: 'proj-a',
    })) as { pid: number };
    const projBBefore = (await workerHost.call('acme.concurrent-worker', 'pid', null, {
      projectId: 'proj-b',
    })) as { pid: number };
    assert.notEqual(projABefore.pid, projBBefore.pid);
    await lifecycle.updatePreference({
      pluginId: 'acme.concurrent-worker',
      projectId: 'proj-b',
      enabled: false,
    });
    const projAAfter = (await workerHost.call('acme.concurrent-worker', 'pid', null, {
      projectId: 'proj-a',
    })) as { pid: number };
    assert.equal(projAAfter.pid, projABefore.pid);
    await assert.rejects(
      () => workerHost.call('acme.concurrent-worker', 'pid', null, { projectId: 'proj-b' }),
      (err: unknown) =>
        err instanceof AppError && err.code === 'PLUGIN_DISABLED' && err.status === 403,
    );

    // 1d. terminateAll() aborts an in-flight spawn with 503 PLUGIN_WORKER_TERMINATED
    const inflightCall = workerHost.call('acme.concurrent-worker', 'pid', null, {
      projectId: 'proj-shutdown',
    });
    workerHost.terminateAll();
    await assert.rejects(
      () => inflightCall,
      (err: unknown) =>
        err instanceof AppError && err.code === 'PLUGIN_WORKER_TERMINATED' && err.status === 503,
    );

    // 2. Plugin without backend-worker permission is rejected with 403 PLUGIN_PERMISSION_DENIED
    await assert.rejects(
      () => workerHost.call('acme.no-worker', 'ping'),
      (err: unknown) =>
        err instanceof AppError && err.code === 'PLUGIN_PERMISSION_DENIED' && err.status === 403,
    );

    // 3. Built-in tool name 'ticket_create' already in registration.mcpTools is NOT overwritten
    const registeredNames: string[] = [];
    const preExistingBuiltin = { name: 'ticket_create' };
    const mcpTools: unknown[] = [preExistingBuiltin];
    const collisionSignal = new AbortController().signal;
    registerExternalPluginStorageTools(
      {
        run: { mode: 'edit' },
        projectId: 'proj-1',
        pluginLifecycle: lifecycle,
        pluginStorage: storage,
        verifyCurrent: () => undefined,
        verifyDispatch: async () => undefined,
        toolSignal: () => collisionSignal,
        approve: async () => undefined,
        event: () => undefined,
      },
      {
        custom: (name) => {
          registeredNames.push(name);
          return { name };
        },
        mcpTools,
      },
    );
    assert.deepEqual(registeredNames, ['acme_safe_list']);
    assert.equal(mcpTools.length, 2);
  } finally {
    workerHost.terminateAll();
    store.close();
    await rm(dataDir, { recursive: true, force: true });
    await rm(srcDir, { recursive: true, force: true });
    await rm(noWorkerDir, { recursive: true, force: true });
  }
});

test('T10 workerTools: validates manifest/permissions/reserved params, enforces Zod schema, normalizes undefined, and guards runtime disable & permission revocation', async () => {
  // 1a. Schema rejects workerTools when serverEntry is missing
  const invalid = externalPluginManifestSchema.safeParse({
    id: 'acme.missing-server',
    name: 'Missing Server',
    description: 'Declares workerTools without serverEntry.',
    version: '1.0.0',
    apiVersion: 1,
    permissions: ['backend-worker', 'mcp-tools'],
    contributes: {
      workerTools: [
        {
          name: 'acme_calc',
          description: 'Runs a custom calculation in the worker.',
          method: 'calc',
        },
      ],
    },
  });
  assert.equal(invalid.success, false);

  // 1b. Schema rejects reserved parameter names (__proto__, constructor, prototype, atelierTicket)
  for (const reservedKey of ['__proto__', 'constructor', 'prototype', 'atelierTicket']) {
    const rawManifest = JSON.parse(
      `{
        "id": "acme.reserved-param",
        "name": "Reserved Param",
        "description": "Tests reserved workerTool parameter key rejection.",
        "version": "1.0.0",
        "apiVersion": 1,
        "permissions": ["backend-worker", "mcp-tools"],
        "serverEntry": "server/index.mjs",
        "contributes": {
          "workerTools": [
            {
              "name": "acme_bad_param",
              "description": "Declares a forbidden parameter key.",
              "method": "bad",
              "parameters": {
                "${reservedKey}": { "type": "string", "required": true }
              }
            }
          ]
        }
      }`,
    );
    const parsed = externalPluginManifestSchema.safeParse(rawManifest);
    assert.equal(parsed.success, false, `Expected reserved key ${reservedKey} to be rejected`);
  }

  const dataDir = await mkdtemp(join(tmpdir(), 'atelier-t10-wtools-data-'));
  const srcDir = await mkdtemp(join(tmpdir(), 'atelier-t10-wtools-src-'));
  const badPermDir = await mkdtemp(join(tmpdir(), 'atelier-t10-wtools-badperm-'));
  const store = new Store(dataDir);
  const lifecycle = createPluginLifecycleService({
    repo: store.plugins,
    transaction: (work) => store.transaction(work),
    emitEvent: () => undefined,
  });
  const workerHost = createExternalPluginWorkerHost({ lifecycle, defaultTimeoutMs: 3000 });

  try {
    const installer = createExternalPluginInstallerService({
      dataDir,
      repo: store.plugins,
      lifecycle,
      transaction: (work) => store.transaction(work),
      emitEvent: () => undefined,
      localAuth: { isEnvEnabled: () => true },
    });

    // 2. Package validator rejects workerTools when mcp-tools permission is missing
    await mkdir(join(badPermDir, 'ui'), { recursive: true });
    await mkdir(join(badPermDir, 'server'), { recursive: true });
    await writeFile(join(badPermDir, 'ui', 'index.html'), '<h1>Bad Perm</h1>');
    await writeFile(join(badPermDir, 'server', 'index.mjs'), 'process.on("message", () => {});');
    await writeFile(
      join(badPermDir, 'atelier-plugin.json'),
      JSON.stringify({
        id: 'acme.missing-mcp-perm',
        name: 'Missing MCP Perm',
        description: 'Declares workerTools without mcp-tools permission.',
        version: '1.0.0',
        apiVersion: 1,
        permissions: ['backend-worker'],
        uiEntry: 'ui/index.html',
        serverEntry: 'server/index.mjs',
        contributes: {
          workerTools: [
            {
              name: 'acme_no_perm',
              description: 'Should fail package validation for missing mcp-tools.',
              method: 'noop',
            },
          ],
        },
      }),
    );
    await assert.rejects(
      () => installer.preview(`local:${badPermDir}`),
      (err: unknown) =>
        err instanceof AppError && err.code === 'PLUGIN_MANIFEST_INVALID' && err.status === 422,
    );

    // 3. Valid plugin with typed params + void-returning worker method
    await mkdir(join(srcDir, 'ui'), { recursive: true });
    await mkdir(join(srcDir, 'server'), { recursive: true });
    await writeFile(join(srcDir, 'ui', 'index.html'), '<h1>Worker Tools</h1>');
    await writeFile(
      join(srcDir, 'atelier-plugin.json'),
      JSON.stringify({
        id: 'acme.worker-tools',
        name: 'Worker Tools Demo',
        description: 'Exposes custom worker-backed MCP tools.',
        version: '1.0.0',
        apiVersion: 1,
        permissions: ['backend-worker', 'mcp-tools'],
        uiEntry: 'ui/index.html',
        serverEntry: 'server/index.mjs',
        contributes: {
          rail: { group: 'tools', order: 70, label: 'Worker Tools' },
          panel: { scope: 'workspace' },
          workerTools: [
            {
              name: 'ticket_create',
              description: 'Attempts to collide with an existing built-in tool.',
              method: 'noop',
            },
            {
              name: 'acme_compute_score',
              description: 'Computes a weighted score in the isolated plugin worker.',
              method: 'computeScore',
              parameters: {
                mode: { type: 'string', enum: ['fast', 'strict'], required: true },
                weight: { type: 'number', description: 'Multiplier', required: true },
                includeNotes: { type: 'boolean', required: false },
              },
            },
            {
              name: 'acme_notify_only',
              description: 'Runs a side-effect method that returns no payload.',
              method: 'notifyOnly',
            },
          ],
        },
      }),
    );
    await writeFile(
      join(srcDir, 'server', 'index.mjs'),
      `process.on('message', (msg) => {
        if (!msg || typeof msg.id !== 'string') return;
        if (msg.method === 'computeScore') {
          const { mode, weight, includeNotes } = msg.params || {};
          process.send({
            id: msg.id,
            ok: true,
            result: { score: (mode === 'strict' ? 2 : 1) * Number(weight), includeNotes: Boolean(includeNotes) },
          });
          return;
        }
        if (msg.method === 'notifyOnly') {
          process.send({ id: msg.id, ok: true });
          return;
        }
        process.send({ id: msg.id, ok: false, error: 'Unknown method' });
      });`,
    );

    const preview = await installer.preview(`local:${srcDir}`);
    await installer.install({
      source: `local:${srcDir}`,
      expectedDigest: preview.packageDigest,
      grantedPermissions: ['backend-worker', 'mcp-tools'],
      confirmPermissions: true,
    });

    const registered = new Map<string, (args: Record<string, unknown>) => Promise<unknown>>();
    const builtinMarker = { name: 'ticket_create', builtin: true };
    const mcpTools: unknown[] = [builtinMarker];
    const workerSignal = new AbortController().signal;
    registerExternalPluginWorkerTools(
      {
        run: { mode: 'edit' },
        projectId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        pluginLifecycle: lifecycle,
        pluginWorkerHost: workerHost,
        verifyCurrent: () => undefined,
        verifyDispatch: async () => undefined,
        toolSignal: () => workerSignal,
        approve: async () => undefined,
        event: () => undefined,
      },
      {
        mcpTools,
        custom(name, _description, schema, handler) {
          const strictSchema = z.strictObject(schema);
          registered.set(name, async (rawArgs) => {
            const parsedArgs = strictSchema.parse(rawArgs);
            return handler(parsedArgs, `call-${name}`);
          });
          return { name };
        },
      },
    );

    // Built-in collision is skipped; custom tools are registered
    assert.equal(mcpTools[0], builtinMarker);
    assert.equal(registered.has('ticket_create'), false);
    assert.equal(registered.has('acme_compute_score'), true);
    assert.equal(registered.has('acme_notify_only'), true);

    const handler = registered.get('acme_compute_score');
    assert.ok(handler);

    // Zod schema rejects invalid enum and missing required number
    await assert.rejects(() => handler({ mode: 'invalid', weight: 10 }), z.ZodError);
    await assert.rejects(() => handler({ mode: 'fast' }), z.ZodError);

    const result = (await handler({ mode: 'strict', weight: 21, includeNotes: true })) as {
      score: number;
      includeNotes: boolean;
    };
    assert.deepEqual(result, { score: 42, includeNotes: true });

    // Worker returning undefined normalizes to null so JSON.stringify never yields undefined
    const notifyHandler = registered.get('acme_notify_only');
    assert.ok(notifyHandler);
    const notifyResult = await notifyHandler({});
    assert.equal(notifyResult, null);
    assert.equal(JSON.stringify(notifyResult), 'null');

    // Revoking mcp-tools permission mid-run rejects with 403 PLUGIN_PERMISSION_DENIED
    const record = store.plugins.getInstalledRecord('acme.worker-tools');
    assert.ok(record);
    store.plugins.upsertInstalled({ ...record, grantedPermissions: ['backend-worker'] });
    await assert.rejects(
      () => handler({ mode: 'fast', weight: 10 }),
      (err: unknown) =>
        err instanceof AppError && err.code === 'PLUGIN_PERMISSION_DENIED' && err.status === 403,
    );
    // Restore permission then test runtime disable
    store.plugins.upsertInstalled(record);

    // Disabling mid-run rejects subsequent tool invocations with 403 PLUGIN_DISABLED
    await lifecycle.updatePreference({
      pluginId: 'acme.worker-tools',
      projectId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      enabled: false,
    });
    await assert.rejects(
      () => handler({ mode: 'fast', weight: 10 }),
      (err: unknown) =>
        err instanceof AppError && err.code === 'PLUGIN_DISABLED' && err.status === 403,
    );
  } finally {
    workerHost.terminateAll();
    store.close();
    await rm(dataDir, { recursive: true, force: true });
    await rm(srcDir, { recursive: true, force: true });
    await rm(badPermDir, { recursive: true, force: true });
  }
});
