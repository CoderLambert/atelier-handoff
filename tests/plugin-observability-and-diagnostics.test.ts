/**
 * @file 验证外部插件 Worker 运行态观测指标（RPC 调用数/错误数/P95 延迟/环形缓冲区/崩溃统计）与只读诊断 HTTP 路由。
 * @implementation 使用真实子进程 Worker 与可控时钟覆盖正常调用、错误计数、有界样本窗口、意外崩溃及 GET /api/plugins/diagnostics 响应契约。
 * @updated 2026-12-20T02:10:00-08:00
 */
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  computeLatencyPercentile,
  pluginDiagnosticsResponseSchema,
  type InstalledExternalPlugin,
} from '../shared/plugins/index.js';
import { createExternalPluginWorkerHost } from '../server/modules/plugins/external/worker-host.js';
import type { PluginLifecycleService } from '../server/modules/plugins/types.js';
import { createPluginRoutes } from '../server/http/plugins/routes.js';
import type { ServerResponse } from 'node:http';

function makeLifecycleStub(records: Map<string, InstalledExternalPlugin>): PluginLifecycleService {
  return {
    isEnabled: (pluginId: string) => records.has(pluginId),
    getInstalledRecord: (pluginId: string) => records.get(pluginId),
    listInstalled: () => [...records.values()],
    readPreferences: () => ({
      global: {},
      byProject: {},
      allowTrustedHostPlugins: true,
    }),
    registerHooks: () => () => {},
    registerTrustedHostKillSwitch: () => () => {},
    isTrustedHostAllowed: () => true,
  } as unknown as PluginLifecycleService;
}

function makeInstalledPlugin(
  id: string,
  installDir: string,
  workerEntry: string,
  trustLevel: 'sandboxed' | 'trusted-host' = 'trusted-host',
): InstalledExternalPlugin {
  return {
    id,
    trustLevel,
    grantedPermissions: ['backend-worker'],
    installDir,
    packageDigest: 'a'.repeat(64),
    trustedApprovedDigest: 'a'.repeat(64),
    installedAt: '2026-12-20T00:00:00.000Z',
    source: { kind: 'local', path: installDir },
    manifest: {
      id,
      name: id,
      description: 'Worker diagnostics test plugin',
      version: '1.0.0',
      icon: 'puzzle',
      defaultEnabled: true,
      apiVersion: 1,
      trustLevel,
      uiEntry: 'ui/index.html',
      uiBundle: trustLevel === 'trusted-host' ? 'dist/index.mjs' : undefined,
      serverEntry: workerEntry,
      permissions: ['backend-worker'],
      contributes: {},
    },
  };
}

test('computeLatencyPercentile handles empty, unsorted, invalid, and P95 samples', () => {
  assert.equal(computeLatencyPercentile([], 95), null);
  assert.equal(computeLatencyPercentile([Number.NaN, -5, Number.POSITIVE_INFINITY], 95), null);
  assert.equal(computeLatencyPercentile([12.34], 95), 12.3);
  const twenty = Array.from({ length: 20 }, (_, i) => (i + 1) * 10);
  // 95% of 20 = 19th smallest => 190
  assert.equal(computeLatencyPercentile([...twenty].reverse(), 95), 190);
  assert.equal(computeLatencyPercentile([5, 10, 15], 0), 5);
  assert.equal(computeLatencyPercentile([5, 10, 15], 100), 15);
});

test('workerHost records RPC counts, errors, bounded P95 latency, crashes, and exposes GET /api/plugins/diagnostics', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-worker-diag-'));
  try {
    const workerScript = join(dir, 'worker.mjs');
    await writeFile(
      workerScript,
      `
process.on('message', (msg) => {
  if (!msg || typeof msg !== 'object') return;
  if (msg.kind === 'ping') {
    process.send?.({ kind: 'pong', ts: msg.ts });
    return;
  }
  if (msg.method === 'ok') {
    process.send?.({ id: msg.id, ok: true, result: { echo: msg.params } });
    return;
  }
  if (msg.method === 'fail') {
    process.send?.({
      id: msg.id,
      ok: false,
      error: { code: 'BOOM', message: 'simulated worker failure' },
    });
    return;
  }
  if (msg.method === 'crash') {
    process.exit(1);
  }
});
`,
      'utf8',
    );

    const pluginId = 'community.diag-worker';
    const records = new Map<string, InstalledExternalPlugin>([
      [pluginId, makeInstalledPlugin(pluginId, dir, 'worker.mjs', 'trusted-host')],
    ]);

    let fakeNow = 1000;
    const host = createExternalPluginWorkerHost({
      lifecycle: makeLifecycleStub(records),
      now: () => {
        fakeNow += 10;
        return fakeNow;
      },
    });

    try {
      // Initial empty diagnostics
      assert.deepEqual(host.getDiagnostics(), []);

      // 3 successful calls + 1 failed call
      await host.call(pluginId, 'ok', { n: 1 });
      await host.call(pluginId, 'ok', { n: 2 });
      await host.call(pluginId, 'ok', { n: 3 });
      await assert.rejects(() => host.call(pluginId, 'fail'), /simulated worker failure/);

      const afterCalls = host.getDiagnostics();
      assert.equal(afterCalls.length, 1);
      const diag = afterCalls[0]!;
      assert.equal(diag.pluginId, pluginId);
      assert.equal(diag.running, true);
      assert.equal(diag.activeWorkerCount, 1);
      assert.equal(diag.callCount, 4);
      assert.equal(diag.errorCount, 1);
      assert.equal(diag.crashCount, 0);
      assert.equal(diag.lastError, 'simulated worker failure');
      assert.ok(diag.p95LatencyMs !== null && diag.p95LatencyMs >= 0);
      assert.ok(diag.lastCallAt !== null && diag.lastCallAt > 1000);

      // Ring buffer bounding: issue 70 more fast calls so > 64 samples rotate cleanly
      for (let i = 0; i < 70; i += 1) {
        await host.call(pluginId, 'ok', { i });
      }
      const afterBurst = host.getDiagnostics()[0]!;
      assert.equal(afterBurst.callCount, 74);
      assert.equal(afterBurst.errorCount, 1);
      assert.ok(afterBurst.p95LatencyMs !== null && afterBurst.p95LatencyMs >= 0);

      // Trigger unexpected worker crash
      await assert.rejects(() => host.call(pluginId, 'crash'), /意外退出/);
      const afterCrash = host.getDiagnostics()[0]!;
      assert.equal(afterCrash.running, false);
      assert.equal(afterCrash.activeWorkerCount, 0);
      assert.equal(afterCrash.crashCount, 1);
      assert.equal(afterCrash.consecutiveCrashes, 1);
      assert.equal(afterCrash.errorCount, 2);

      // Verify GET /api/plugins/diagnostics route
      const route = createPluginRoutes({
        lifecycle: makeLifecycleStub(records),
        storage: {} as never,
        installer: {} as never,
        workerHost: host,
        isShuttingDown: () => false,
      });

      let statusCode = 0;
      let responseBody = '';
      const fakeRes = {
        writeHead(code: number) {
          statusCode = code;
        },
        end(chunk?: string) {
          if (chunk) responseBody += chunk;
        },
      } as unknown as ServerResponse;

      const handled = await route({
        req: {} as never,
        res: fakeRes,
        url: new URL('http://127.0.0.1/api/plugins/diagnostics'),
        parts: ['api', 'plugins', 'diagnostics'],
        method: 'GET',
      });
      assert.equal(handled, true);
      assert.equal(statusCode, 200);
      const parsed = pluginDiagnosticsResponseSchema.parse(JSON.parse(responseBody));
      assert.equal(parsed.workers.length, 1);
      assert.equal(parsed.workers[0]!.pluginId, pluginId);
      assert.equal(parsed.workers[0]!.callCount, 75);
      assert.equal(parsed.workers[0]!.crashCount, 1);
    } finally {
      host.terminateAll();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
