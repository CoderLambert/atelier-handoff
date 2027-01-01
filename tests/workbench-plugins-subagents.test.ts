/**
 * @file 定向验证插件业务操作门面与宿主授权边界。
 * @implementation 使用内存生命周期仓库和宿主替身，拒绝无用户动作、跨项目、重入、失效和未核对的回填；不访问模型。
 * @updated 2026-12-31T22:56:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { AtelierHostWorkbenchApi } from '#shared/plugins/host-sdk/index.js';
import { installedExternalPluginSchema, type PluginPreferences } from '#shared/plugins/index.js';
import type { SubagentOperationInput } from '#shared/subagents/operations.js';
import { createPluginLifecycleService } from '#server/modules/plugins/lifecycle-service.js';
import { createHostServiceContainer } from '#server/modules/plugins/host-services/container.js';
import { createPluginHostFsAdapter } from '#server/modules/plugins/host-services/fs-adapter.js';
import { createPluginHostWorkspaceAdapter } from '#server/modules/plugins/host-services/workspace-adapter.js';
import type { PluginHostServiceBindings } from '#server/modules/plugins/host-services/types.js';
import { createWorkerHostCallSession } from '#server/modules/plugins/external/worker-host-calls.js';

const pluginId = 'community.review';
const projectId = 'p1';
const packageDigest = 'a'.repeat(64);
const review = {
  operationId: 'review-diff',
  objectVersion: 'v1',
  input: { diff: '+hello' },
} as const;
const snippet = {
  operationId: 'generate-snippet',
  objectVersion: 'v2',
  input: { language: 'ts', requirement: 'hello' },
} as const;
const result = {
  operationId: review.operationId,
  objectVersion: review.objectVersion,
  output: { summary: 'ok', findings: [] },
};
type Port = NonNullable<PluginHostServiceBindings['subagents']>;

function deferred<T>() {
  let resolve: (value: T) => void = () => assert.fail();
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function fixture(enabled = true) {
  const record = {
    ...installedExternalPluginSchema.parse({
      id: pluginId,
      trustLevel: 'trusted-host',
      packageDigest,
      trustedApprovedDigest: packageDigest,
      installedAt: 'now',
      updatedAt: 'now',
      source: { kind: 'local', path: '/unused' },
      grantedPermissions: ['git:read', 'workspace-fs:read'],
      manifest: {
        id: pluginId,
        version: '1.0.0',
        apiVersion: 1,
        name: 'Review',
        description: 'Test',
        trustLevel: 'trusted-host',
        defaultEnabled: true,
        permissions: ['git:read', 'workspace-fs:read'],
        uiBundle: 'client.mjs',
        contributes: {},
      },
    }),
    installDir: '/unused',
  };
  let prefs: PluginPreferences = {
    version: 1,
    allowTrustedHostPlugins: true,
    global: {},
    byProject: {},
  };
  const lifecycle = createPluginLifecycleService({
    repo: {
      listInstalled: () => [record],
      getInstalled: () => record,
      getInstalledRecord: () => record,
      readPreferences: () => prefs,
      savePreferences: (p) => (prefs = p),
    },
    transaction: (work) => work(),
    emitEvent: () => undefined,
  });
  const projects = { getProject: () => undefined };
  const lifetime = new AbortController();
  const calls: SubagentOperationInput[] = [];
  let confirmations = 0;
  const port: Port = {
    isAllowed: () => true,
    consumeUserAction: ({ request }) => ({
      pluginId,
      projectId,
      packageDigest,
      operationId: request.operationId,
      objectVersion: request.objectVersion,
      source: 'foreground-user',
      signal: lifetime.signal,
      isCurrent: () => true,
    }),
    async confirm() {
      confirmations++;
      return true;
    },
    async invoke({ request }) {
      calls.push(request);
      return request.operationId === 'review-diff'
        ? result
        : {
            operationId: snippet.operationId,
            objectVersion: snippet.objectVersion,
            output: { code: 'hello' },
          };
    },
  };
  const unused = (): never => {
    throw new Error('unexpected host call');
  };
  const container = createHostServiceContainer({
    lifecycle,
    bindings: {
      subagents: enabled ? port : undefined,
      fs: createPluginHostFsAdapter({ projects, dataDir: '/unused' }),
      workspace: createPluginHostWorkspaceAdapter({ projects }),
      git: {
        status: unused,
        diff: unused,
        log: unused,
        stage: unused,
        commit: unused,
        activeWriteCount: () => 0,
      },
      credentials: {
        get: unused,
        set: unused,
        delete: unused,
        listKeys: unused,
        clearPlugin: unused,
      },
    },
  });
  const api: AtelierHostWorkbenchApi['subagents'] = container.forPlugin(
    pluginId,
    projectId,
  ).subagents;
  function invoke(request: SubagentOperationInput = review) {
    assert.ok(api);
    return api.invoke(request);
  }
  return {
    api,
    invoke,
    port,
    lifecycle,
    container,
    record,
    calls,
    lifetime,
    confirmations: () => confirmations,
  };
}

test('no host authority: omit SDK capability; Worker never has a model route', async () => {
  assert.equal(fixture(false).api, undefined);
  const f = fixture();
  const sent: Record<string, unknown>[] = [];
  const session = createWorkerHostCallSession({
    pluginId,
    projectId,
    getHostServices: () => f.container,
    sendToWorker: (m) => sent.push(m),
    streamWindowBytes: 1024,
  });
  await session.handleCall({
    kind: 'host-call',
    id: 'one',
    service: 'subagents',
    method: 'invoke',
    params: review,
  });
  assert.equal(sent[0]?.ok, false);
  assert.equal(f.confirmations(), 0);
  session.dispose();
});

test('each approved request is an immutable, project-bound snapshot; no reusable consent', async () => {
  const f = fixture();
  const mutable = structuredClone({ ...review, input: { diff: '+original' } });
  const pending = f.invoke(mutable);
  mutable.input.diff = '+replacement';
  assert.deepEqual(await pending, { ok: true, data: result });
  assert.equal((await f.invoke(snippet)).ok, true);
  f.port.confirm = async () => false;
  assert.equal((await f.invoke()).ok, false);
  assert.equal(f.confirmations(), 2);
  assert.deepEqual(f.calls, [{ ...review, input: { diff: '+original' } }, snippet]);
});

test('deny unknown operation, injected fields, size violations, unapproved scope and missing permission before confirmation', async () => {
  const f = fixture();
  for (const extra of [
    { projectId: 'p2' },
    { confirmed: true },
    { background: true },
    { system: 'secret' },
    { operationId: 'run' },
    { input: { diff: 'x'.repeat(48001) } },
  ]) {
    const request = Object.assign({}, review, extra);
    assert.equal((await f.invoke(request)).ok, false);
  }
  f.port.isAllowed = () => false;
  assert.equal((await f.invoke()).ok, false);
  f.port.isAllowed = () => true;
  f.record.grantedPermissions = ['workspace-fs:read'];
  assert.equal((await f.invoke()).ok, false);
  f.record.grantedPermissions = ['git:read'];
  assert.equal((await f.invoke(snippet)).ok, false);
  assert.equal(f.confirmations(), 0);
});

test('no action, wrong active project, stale version, background or replay cannot authorize a request', async () => {
  const f = fixture();
  const consume = f.port.consumeUserAction;
  f.port.consumeUserAction = () => null;
  assert.equal((await f.invoke()).ok, false);
  for (const extra of [
    { projectId: 'p2' },
    { pluginId: 'another.plugin' },
    { objectVersion: 'before' },
    { packageDigest: 'b'.repeat(64) },
    { source: 'automatic' },
    { source: 'background' },
    { isCurrent: () => false },
  ]) {
    f.port.consumeUserAction = (scope) => Object.assign(consume(scope) ?? assert.fail(), extra);
    assert.equal((await f.invoke()).ok, false);
  }
  assert.equal(f.confirmations(), 0);
  let action: ReturnType<typeof consume> = null;
  f.port.consumeUserAction = (scope) => (action ??= consume(scope));
  assert.equal((await f.invoke()).ok, true);
  assert.equal((await f.invoke()).ok, false);
  assert.equal(f.confirmations(), 1);
});

test('recheck grant and package identity after approval; suppress stale or malformed output and host errors', async () => {
  const f = fixture();
  f.port.confirm = async () => {
    f.record.grantedPermissions = [];
    return true;
  };
  assert.equal((await f.invoke()).ok, false);
  assert.equal(f.calls.length, 0);
  f.record.grantedPermissions = ['git:read'];
  f.port.confirm = async () => {
    f.record.packageDigest = f.record.trustedApprovedDigest = 'b'.repeat(64);
    return true;
  };
  assert.equal((await f.invoke()).ok, false);
  assert.equal(f.calls.length, 0);
  const g = fixture();
  for (const data of [
    { ...result, objectVersion: 'v0' },
    { ...result, config: 'secret' },
    { operationId: snippet.operationId, objectVersion: 'v1', output: { code: 'wrong' } },
  ]) {
    g.port.invoke = async () => data;
    assert.equal((await g.invoke()).ok, false);
  }
  g.port.invoke = async () => {
    throw new Error('secret');
  };
  assert.deepEqual(await g.invoke(), { ok: false, reason: 'module-unavailable' });
});

test('reject recursive confirmation, invocation callbacks and parallel entry', async () => {
  const f = fixture();
  f.port.confirm = async () => {
    assert.equal((await f.invoke()).ok, false);
    return true;
  };
  f.port.invoke = async () => {
    assert.equal((await f.invoke(snippet)).ok, false);
    return result;
  };
  const first = f.invoke();
  assert.equal((await f.invoke()).ok, false);
  assert.equal((await first).ok, true);
});

test('timeout aborts confirmation without running the operation', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const f = fixture();
  const approval = deferred<boolean>();
  f.port.confirm = () => approval.promise;
  const pending = f.invoke();
  t.mock.timers.tick(180_000);
  assert.deepEqual(await pending, { ok: false, reason: 'timeout' });
  approval.resolve(true);
  assert.equal(f.calls.length, 0);
});

test('recheck live host target and operation grant at delivery', async () => {
  const f = fixture();
  let current = true;
  const consume = f.port.consumeUserAction;
  f.port.consumeUserAction = (scope) => ({
    ...(consume(scope) ?? assert.fail()),
    isCurrent: () => current,
  });
  f.port.invoke = async () => {
    current = false;
    return result;
  };
  assert.equal((await f.invoke()).ok, false);
  current = true;
  f.port.invoke = async () => {
    f.port.isAllowed = () => false;
    return result;
  };
  assert.equal((await f.invoke()).ok, false);
});

test('disable during confirmation prevents dispatch even after re-enable', async () => {
  const f = fixture();
  const approval = deferred<boolean>();
  f.port.confirm = () => approval.promise;
  const pending = f.invoke();
  await f.lifecycle.notifyPluginDisabled(pluginId, projectId);
  approval.resolve(true);
  assert.equal((await pending).ok, false);
  assert.equal((await f.invoke()).ok, false);
  assert.equal(f.calls.length, 0);
});

test('target close, scope disposal, kill switch or shutdown abort in-flight work and drop late results', async () => {
  for (const stop of ['target', 'scope', 'kill', 'shutdown']) {
    const f = fixture();
    const started = deferred<AbortSignal>();
    const late = deferred<unknown>();
    f.port.invoke = (_, signal) => {
      started.resolve(signal);
      return late.promise;
    };
    const pending = f.invoke();
    const signal = await started.promise;
    f.container.disposePluginResources(pluginId, 'p2');
    assert.equal(signal.aborted, false);
    if (stop === 'target') f.lifetime.abort();
    if (stop === 'scope') f.container.disposePluginResources(pluginId, projectId);
    if (stop === 'kill') await f.lifecycle.updateTrustPolicy({ allowTrustedHostPlugins: false });
    if (stop === 'shutdown') f.container.disposeAll();
    assert.equal(signal.aborted, true);
    assert.equal((await pending).ok, false);
    late.resolve(result);
    assert.equal((await f.invoke()).ok, false);
  }
});
