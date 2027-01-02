/**
 * @file 验证外部插件 Worker 运行态观测指标（RPC 调用数/错误数/P95 延迟/环形缓冲区/崩溃与熔断/卸载裁剪）与只读诊断 HTTP 路由。
 * @implementation 使用真实子进程 Worker 与可控时钟覆盖正常调用、超长错误截断、有界样本窗口、意外崩溃原因保留、熔断倒计时、卸载清理与 GET /api/plugins/diagnostics 响应契约。
 * @updated 2026-12-20T02:36:00-08:00
 */
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import type { ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  computeLatencyPercentile,
  pluginDiagnosticsResponseSchema,
  type InstalledExternalPlugin,
} from '../../shared/plugins/index.js';
import { createPluginRoutes } from '../../server/http/plugins/routes.js';
import { createExternalPluginWorkerHost } from '../../server/modules/plugins/external/worker-host.js';
import type { PluginLifecycleService } from '../../server/modules/plugins/types.js';

type TestInstalledRecord = InstalledExternalPlugin & { readonly installDir: string };

function makeLifecycleStub(records: Map<string, TestInstalledRecord>): PluginLifecycleService {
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
): TestInstalledRecord {
  return {
    id,
    trustLevel,
    grantedPermissions: ['backend-worker'],
    installDir,
    packageDigest: 'a'.repeat(64),
    trustedApprovedDigest: 'a'.repeat(64),
    installedAt: '2026-12-20T00:00:00.000Z',
    updatedAt: '2026-12-20T00:00:00.000Z',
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

test('workerHost records RPC metrics, preserves crash reason, tracks circuitOpenUntil, prunes uninstalled plugins, and serves GET /api/plugins/diagnostics', async () => {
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
  if (msg.method === 'long-fail') {
    process.send?.({
      id: msg.id,
      ok: false,
      error: { code: 'LONG', message: 'X'.repeat(300) },
    });
    return;
  }
  if (msg.method === 'slow') {
    // Remain pending so concurrent crash rejection can be verified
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
    const records = new Map<string, TestInstalledRecord>([
      [pluginId, makeInstalledPlugin(pluginId, dir, 'worker.mjs', 'trusted-host')],
    ]);

    let fakeNow = 1000;
    const host = createExternalPluginWorkerHost({
      lifecycle: makeLifecycleStub(records),
      maxConsecutiveCrashes: 2,
      baseBackoffMs: 5_000,
      now: () => {
        fakeNow += 10;
        return fakeNow;
      },
    });

    try {
      assert.deepEqual(host.getDiagnostics(), []);

      // 3 successful calls + 1 failed call + 1 >200 char error truncation
      await host.call(pluginId, 'ok', { n: 1 });
      await host.call(pluginId, 'ok', { n: 2 });
      await host.call(pluginId, 'ok', { n: 3 });
      await assert.rejects(() => host.call(pluginId, 'fail'), /simulated worker failure/);
      await assert.rejects(() => host.call(pluginId, 'long-fail'), /XXX/);

      const afterCalls = host.getDiagnostics();
      assert.equal(afterCalls.length, 1);
      const diag = afterCalls[0]!;
      assert.equal(diag.pluginId, pluginId);
      assert.equal(diag.running, true);
      assert.equal(diag.activeWorkerCount, 1);
      assert.equal(diag.callCount, 5);
      assert.equal(diag.errorCount, 2);
      assert.equal(diag.crashCount, 0);
      assert.ok(diag.lastError && diag.lastError.length === 200 && diag.lastError.endsWith('…'));
      assert.ok(diag.p95LatencyMs !== null && diag.p95LatencyMs >= 0);
      assert.ok(diag.lastCallAt !== null && diag.lastCallAt > 1000);

      // Ring buffer bounding: issue 70 more fast calls so > 64 samples rotate cleanly
      for (let i = 0; i < 70; i += 1) {
        await host.call(pluginId, 'ok', { i });
      }
      const afterBurst = host.getDiagnostics()[0]!;
      assert.equal(afterBurst.callCount, 75);
      assert.equal(afterBurst.errorCount, 2);

      // Crash #1 with 2 concurrent pending RPCs: unexpected-exit reason must be preserved across all rejections
      const crash1Results = await Promise.allSettled([
        host.call(pluginId, 'slow'),
        host.call(pluginId, 'crash'),
      ]);
      assert.equal(crash1Results[0]!.status, 'rejected');
      assert.equal(crash1Results[1]!.status, 'rejected');
      assert.match(String(crash1Results[0]!.reason), /意外退出/);
      assert.match(String(crash1Results[1]!.reason), /意外退出/);
      const afterCrash1 = host.getDiagnostics()[0]!;
      assert.equal(afterCrash1.running, false);
      assert.equal(afterCrash1.activeWorkerCount, 0);
      assert.equal(afterCrash1.crashCount, 1);
      assert.equal(afterCrash1.consecutiveCrashes, 1);
      assert.equal(afterCrash1.lastError, 'unexpected-exit');
      assert.equal(afterCrash1.circuitOpenUntil, null);

      // Crash #2: trips circuit breaker (maxConsecutiveCrashes = 2) -> circuitOpenUntil set
      await assert.rejects(() => host.call(pluginId, 'crash'), /意外退出/);
      const afterCrash2 = host.getDiagnostics()[0]!;
      assert.equal(afterCrash2.crashCount, 2);
      assert.equal(afterCrash2.consecutiveCrashes, 2);
      assert.ok(afterCrash2.circuitOpenUntil !== null && afterCrash2.circuitOpenUntil > fakeNow);

      // Pre-IPC circuit-open rejection must NOT increment RPC callCount
      await assert.rejects(() => host.call(pluginId, 'ok'), /熔断/);
      const afterBlocked = host.getDiagnostics()[0]!;
      assert.equal(afterBlocked.callCount, afterCrash2.callCount);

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
      assert.equal(parsed.workers[0]!.crashCount, 2);

      // Uninstall plugin while circuit is expired (advance clock past cooldown) -> expired crashStates & diagnostics pruned automatically
      records.delete(pluginId);
      fakeNow += 20_000;
      assert.deepEqual(host.getDiagnostics(), []);

      // Tier 1 worker: prior RPC error must be replaced by unexpected-exit error on crash
      const tier1Id = 'community.diag-tier1';
      records.set(tier1Id, makeInstalledPlugin(tier1Id, dir, 'worker.mjs', 'sandboxed'));
      await assert.rejects(() => host.call(tier1Id, 'fail'), /simulated worker failure/);
      assert.equal(host.getDiagnostics()[0]!.lastError, 'simulated worker failure');
      await assert.rejects(() => host.call(tier1Id, 'crash'), /意外退出/);
      const tier1AfterCrash = host.getDiagnostics()[0]!;
      assert.match(tier1AfterCrash.lastError ?? '', /意外退出/);
    } finally {
      host.terminateAll();
      assert.deepEqual(host.getDiagnostics(), []);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
