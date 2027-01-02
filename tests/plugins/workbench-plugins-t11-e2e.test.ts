/**
 * @file 覆盖 Phase 3 T11：todo-kanban 真实样板插件的 HTTP 端到端安装、沙箱资源服务、AI 工具与看板双向同步及卸载清理验收。
 * @implementation 使用隔离临时数据目录与真实 HTTP 运行时路由，直接安装 examples/plugins/todo-kanban 并验证完整生命周期无残留。
 * @updated 2026-12-20T05:30:00-08:00
 */
import assert from 'node:assert/strict';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { Store } from '../../server/store.js';
import {
  createExternalPluginInstallerService,
  createExternalPluginWorkerHost,
  createPluginLifecycleService,
  createPluginStorageService,
  registerExternalPluginStorageTools,
} from '../../server/modules/plugins/index.js';
import { createExternalPluginAssetRoute } from '../../server/http/plugins/asset-route.js';
import { createPluginRoutes } from '../../server/http/plugins/routes.js';
import { createRequestHandler } from '../../server/http/request-handler.js';

const TODO_KANBAN_DIR = resolve('examples/plugins/todo-kanban');

test('T11 E2E: install todo-kanban sample, sync AI storageTools <-> PluginStorage HTTP, serve ESM assets, and uninstall cleanly', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'atelier-t11-e2e-'));
  const events: Array<{ type: string; payload: Record<string, unknown> }> = [];
  const store = new Store(dataDir);
  const server = createServer();
  const csrfToken = 't11-e2e-csrf';

  try {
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
    const workerHost = createExternalPluginWorkerHost({ lifecycle });

    const handler = createRequestHandler({
      root: dataDir,
      csrfToken,
      isShuttingDown: () => false,
      routes: [
        createExternalPluginAssetRoute(lifecycle),
        createPluginRoutes({
          lifecycle,
          storage,
          installer,
          workerHost,
          isShuttingDown: () => false,
        }),
      ],
    });
    server.on('request', (req, res) => void handler(req, res));
    await new Promise<void>((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    const baseUrl = `http://127.0.0.1:${addr.port}`;
    const postHeaders = {
      'Content-Type': 'application/json',
      'x-atelier-token': csrfToken,
    };

    // 1. Preview real examples/plugins/todo-kanban via HTTP
    const previewRes = await fetch(`${baseUrl}/api/plugins/external/preview`, {
      method: 'POST',
      headers: postHeaders,
      body: JSON.stringify({ source: `local:${TODO_KANBAN_DIR}` }),
    });
    assert.equal(previewRes.status, 200);
    const preview = (await previewRes.json()) as {
      manifest: { id: string; permissions: string[] };
      packageDigest: string;
    };
    assert.equal(preview.manifest.id, 'community.todo-kanban');
    assert.deepEqual(preview.manifest.permissions, ['storage', 'mcp-tools']);

    // 2. Install via HTTP
    const installRes = await fetch(`${baseUrl}/api/plugins/external/install`, {
      method: 'POST',
      headers: postHeaders,
      body: JSON.stringify({
        source: `local:${TODO_KANBAN_DIR}`,
        expectedDigest: preview.packageDigest,
        grantedPermissions: ['storage', 'mcp-tools'],
        confirmPermissions: true,
      }),
    });
    assert.equal(installRes.status, 200);
    assert.ok(
      events.some(
        (e) =>
          e.type === 'plugins.catalog.updated' && e.payload.pluginId === 'community.todo-kanban',
      ),
    );

    // 3. Verify sandbox HTML & ESM module assets load under Origin: null
    const htmlRes = await fetch(
      `${baseUrl}/plugin-assets/community.todo-kanban/local/ui/index.html`,
      { headers: { Origin: 'null', 'Sec-Fetch-Site': 'cross-site' } },
    );
    assert.equal(htmlRes.status, 200);
    assert.equal(htmlRes.headers.get('access-control-allow-origin'), '*');
    assert.match(await htmlRes.text(), /app\.mjs/);

    const jsRes = await fetch(`${baseUrl}/plugin-assets/community.todo-kanban/local/ui/app.mjs`, {
      headers: { Origin: 'null', 'Sec-Fetch-Site': 'cross-site' },
    });
    assert.equal(jsRes.status, 200);
    assert.match(await jsRes.text(), /atelier:plugin-init/);

    // 4. Register declarative storageTools & simulate AI adding a Todo card
    const projectId = '33333333-3333-3333-3333-333333333333';
    const scope = `project:${projectId}`;
    const aiTools = new Map<string, (args: Record<string, unknown>) => Promise<unknown>>();
    const e2eSignal = new AbortController().signal;
    registerExternalPluginStorageTools(
      {
        run: { mode: 'edit' },
        projectId,
        pluginLifecycle: lifecycle,
        pluginStorage: storage,
        verifyCurrent: () => undefined,
        verifyDispatch: async () => undefined,
        toolSignal: () => e2eSignal,
        approve: async () => undefined,
        event: () => undefined,
      },
      {
        custom: (name, _desc, _schema, fn) => {
          aiTools.set(name, (args) =>
            (fn as (a: Record<string, unknown>, id: string) => Promise<unknown>)(
              args,
              `call-${name}`,
            ),
          );
          return { name };
        },
        mcpTools: [],
      },
    );
    assert.deepEqual([...aiTools.keys()].sort(), [
      'todo_delete',
      'todo_list',
      'todo_move',
      'todo_upsert',
    ]);

    await aiTools.get('todo_upsert')?.({
      id: 'card-ai-1',
      value: { title: 'Draft release notes', column: 'backlog' },
    });

    // 5. Board UI reads via GET /api/plugins/:pluginId/storage -> sees AI card immediately
    const listRes = await fetch(
      `${baseUrl}/api/plugins/community.todo-kanban/storage?scope=${encodeURIComponent(scope)}&prefix=todos:`,
    );
    assert.equal(listRes.status, 200);
    const listBody = (await listRes.json()) as {
      items: Array<{ key: string; value: { title: string; column: string } }>;
    };
    assert.equal(listBody.items.length, 1);
    assert.equal(listBody.items[0]?.key, 'todos:card-ai-1');
    assert.equal(listBody.items[0]?.value.column, 'backlog');

    // 6. Board UI drags card to 'doing' via PUT /api/plugins/:pluginId/storage/:key
    const putRes = await fetch(
      `${baseUrl}/api/plugins/community.todo-kanban/storage/${encodeURIComponent('todos:card-ai-1')}`,
      {
        method: 'PUT',
        headers: postHeaders,
        body: JSON.stringify({
          scope,
          value: { title: 'Draft release notes', column: 'doing' },
        }),
      },
    );
    assert.equal(putRes.status, 200);

    // 7. AI calls todo_list -> observes UI drag update
    const aiList = (await aiTools.get('todo_list')?.({})) as {
      items: Array<{ id: string; value: { column: string } }>;
    };
    assert.equal(aiList.items[0]?.value.column, 'doing');

    // 8. Uninstall with clearData=true -> zero files and zero storage rows remain
    const delRes = await fetch(
      `${baseUrl}/api/plugins/external/community.todo-kanban?clearData=true`,
      {
        method: 'DELETE',
        headers: { 'x-atelier-token': csrfToken },
      },
    );
    assert.equal(delRes.status, 200);
    const delBody = (await delRes.json()) as { uninstalled: boolean; clearedStorageItems: number };
    assert.equal(delBody.uninstalled, true);
    assert.equal(delBody.clearedStorageItems, 1);
    await assert.rejects(() => stat(join(dataDir, 'plugins', 'community.todo-kanban')));
  } finally {
    await new Promise<void>((resolveClose) => server.close(() => resolveClose()));
    store.close();
    await rm(dataDir, { recursive: true, force: true });
  }
});
