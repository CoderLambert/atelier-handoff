/**
 * @file Verifies registration, permissions and teardown of the common Orca frame SDK.
 * @implementation Exercises all three catalog handshakes, host dispatch, disposable subscriptions, timeout and cancellation.
 * @updated 2027-01-01T02:34:55+08:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createFrameApi } from '../sdk/frame-api.js';
import { handshakeFor } from '../sdk/frame-handshake.js';
import { createFrameStorage } from '../sdk/frame-storage.js';

const appearance = { locale: 'en', theme: 'light' as const, colors: {} };
const context = { workspaceId: 'a', branch: 'main', displayName: 'Demo', terminals: [] };
test('all three pinned packages publish valid environments and only their granted host methods', async () => {
  for (const [id, names] of [
    ['orca.excalidraw', ['storage.get', 'storage.set']],
    ['orca.workspace-scripts', ['workspace.readContext', 'settings.get']],
    ['orca.git-control', ['workspace.readContext', 'settings.get']],
  ] as const) {
    const calls: unknown[] = [];
    const runtime = createFrameApi({}, async (...args) => {
      calls.push(args.slice(0, 2));
      return 'OK';
    });
    runtime.update(handshakeFor(id, appearance));
    for (const method of names) {
      assert.equal(runtime.api.host.has(method), true);
      assert.equal(await runtime.api.host.call(method, { key: 'x' }), 'OK');
    }
    assert.equal(runtime.api.host.has('terminal.create'), false);
    await assert.rejects(runtime.api.host.call('terminal.create'), { code: 'not_permitted' });
    assert.deepEqual(
      calls,
      names.map((method) => ['host.call', { method, input: { key: 'x' } }]),
    );
    if (id === 'orca.excalidraw')
      assert.throws(() => runtime.api.on('workspace.changed', () => {}), { code: 'not_permitted' });
    runtime.dispose();
  }
});
test('subscribers receive initial context, real changes and no events after release', async () => {
  const delivered: unknown[] = [];
  let cleanups = 0;
  const runtime = createFrameApi(
    {
      request: async () => 7,
      dispose() {
        cleanups++;
      },
    },
    async () => null,
  );
  const initial = handshakeFor('orca.workspace-scripts', { ...appearance, context });
  runtime.update(initial);
  const capture = (v: unknown) => delivered.push(v);
  const project = runtime.api.on('workspace.changed', capture);
  runtime.api.on('theme', capture);
  runtime.api.on('locale', capture);
  runtime.api.settings.onDidChange(capture);
  runtime.api.plugin?.on('runner.changed', capture);
  const cancelled = runtime.api.on('workspace.changed', () =>
    assert.fail('disposed before initial event'),
  );
  cancelled.dispose();
  await Promise.resolve();
  assert.deepEqual(delivered, [{ context }]);
  runtime.emitPlugin('runner.changed', 7);
  const next = {
    ...initial,
    locale: 'zh-CN',
    theme: 'dark' as const,
    context: null,
    settings: { ...initial.settings, frequentlyRunCount: 6 },
  };
  runtime.update(next);
  runtime.update(next);
  assert.deepEqual(delivered.slice(1), [
    7,
    { locale: 'zh-CN' },
    { colorScheme: 'dark', variables: {} },
    { context: null },
    { key: 'frequentlyRunCount', value: 6 },
  ]);
  assert.equal(runtime.api.locale, 'zh-CN');
  project.dispose();
  runtime.update({ ...next, context });
  runtime.dispose();
  runtime.dispose();
  runtime.emitPlugin('runner.changed', 8);
  assert.equal(delivered.length, 6);
  assert.equal(cleanups, 1);
});
test('adapter errors, deadlines and caller cancellation never become successful replies', async () => {
  const signals: AbortSignal[] = [];
  const runtime = createFrameApi(
    {
      request: async (name, _input, signal) => {
        if (name === 'fail') throw new Error('adapter denied');
        signals.push(signal);
        return new Promise(() => {});
      },
    },
    async () => {
      throw new Error('unexpected host call');
    },
  );
  const plugin = runtime.api.plugin;
  assert.ok(plugin);
  await assert.rejects(plugin.request('fail'), /adapter denied/u);
  await assert.rejects(plugin.request('wait', {}, { timeoutMs: 5 }), { code: 'timeout' });
  const abort = new AbortController();
  const cancelled = plugin.request('wait', {}, { signal: abort.signal });
  abort.abort();
  await assert.rejects(cancelled, { code: 'cancelled' });
  const pending = plugin.request('wait');
  runtime.dispose();
  await assert.rejects(pending, { code: 'cancelled' });
  assert.ok(signals.every((s) => s.aborted));
});
test('opaque origins have per-frame preference storage', () => {
  const a = createFrameStorage('gitx.', { 'gitx.lang': 'zh-CN' });
  const b = createFrameStorage();
  a.setItem('other', 'hidden');
  assert.equal(a.getItem('other'), null);
  assert.equal(a.getItem('gitx.lang'), 'zh-CN');
  assert.equal(b.getItem('gitx.lang'), null);
  a.removeItem('gitx.lang');
  assert.equal(a.length, 0);
});
