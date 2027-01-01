/**
 * @file Exercises Orca adapter lifecycle across project changes and delayed worker responses.
 * @implementation Holds the first write or run response open while a surface is replaced, then verifies the final persistence target and terminal identity.
 * @updated 2027-01-01T03:11:25+08:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createDispatcher } from '../host-rpc.js';

function deferred<T>() {
  let resolve: (value: T) => void = () => {
    throw new Error('Deferred not initialized');
  };
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const uncalled = () => {
  throw new Error('Unexpected call');
};
const grant = async () => true;
test('latest accepted drawing is written to its original scope after teardown', async () => {
  let active = 'original';
  const scope = 'project:original';
  const writes: string[] = [];
  const pause = deferred<void>();
  const first = deferred<void>();
  let saved: string | undefined;
  const storage = {
    async get() {
      return saved
        ? { pluginId: 'drawing', scope, key: 'drawing', value: saved, updatedAt: 'now' }
        : null;
    },
    async put(key: string, value: unknown, target?: string) {
      assert.equal(target, scope);
      assert.equal(typeof value, 'string');
      if (!writes.length) {
        first.resolve();
        await pause.promise;
      }
      saved = String(value);
      writes.push(saved);
      return { pluginId: 'drawing', scope, key, value, updatedAt: 'now' };
    },
  };
  const sdk = {
    pluginId: 'orca.excalidraw',
    context: { getActiveProjectId: () => active },
    storage,
    worker: { call: uncalled },
  };
  const panel = createDispatcher(sdk, active, grant);
  const content = (n: number) => ({
    kind: 'text',
    text: JSON.stringify({ type: 'excalidraw', elements: [{ id: n }] }),
  });
  await panel.dispatch('drawing.load', {});
  await panel.dispatch('drawing.save', content(1));
  await first.promise;
  await panel.dispatch('drawing.save', content(2));
  await panel.dispatch('drawing.save', content(3));
  panel.dispose();
  active = 'second';
  pause.resolve();
  active = 'original';
  const reopened = createDispatcher(sdk, active, grant);
  assert.deepEqual(await reopened.dispatch('drawing.load', {}), content(3));
  assert.deepEqual(writes, [content(1).text, content(3).text]);
});

test('a run resolving after disposal stops the exact original terminal', async () => {
  const started = deferred<void>();
  const result = deferred<unknown>();
  const stops: unknown[] = [];
  const worker = {
    async call(method: string, params: unknown, options?: { projectId?: string | null }) {
      assert.equal(options?.projectId, 'project');
      if (method === 'script.run') {
        started.resolve();
        return result.promise;
      }
      assert.equal(method, 'script.stop');
      stops.push(params);
    },
  };
  const panel = createDispatcher(
    {
      pluginId: 'orca.workspace-scripts',
      context: { getActiveProjectId: () => 'project' },
      storage: { get: uncalled, put: uncalled },
      worker,
    },
    'project',
    grant,
  );
  const call = panel.dispatch('script.run', {
    script: 'build',
    expectedCommand: 'npm run compile',
  });
  await started.promise;
  panel.dispose();
  result.resolve({ lastRun: { key: '.::build', terminalId: 'first-pty', status: 'running' } });
  await call;
  assert.deepEqual(stops, [{ key: '.::build', terminalId: 'first-pty' }]);
});

test('observing a completed script releases its terminal before cleanup', async () => {
  const calls: string[] = [];
  const worker = {
    async call(method: string) {
      calls.push(method);
      return {
        lastRun: {
          key: '.::build',
          terminalId: 'pty-1',
          status: method === 'script.run' ? 'running' : 'exited',
        },
      };
    },
  };
  const panel = createDispatcher(
    {
      pluginId: 'orca.workspace-scripts',
      context: { getActiveProjectId: () => 'project' },
      storage: { get: uncalled, put: uncalled },
      worker,
    },
    'project',
    grant,
  );
  await panel.dispatch('script.run', { script: 'build', expectedCommand: 'npm run compile' });
  await panel.dispatch('runner.state', {});
  panel.dispose();
  assert.deepEqual(calls, ['script.run', 'runner.state']);
});

test('cancel, project switch or disposal while prompting prevents worker launch', async () => {
  for (const reason of ['cancel', 'switch', 'dispose', 'deny'] as const) {
    let active = 'first';
    const controller = new AbortController();
    const wait = deferred<boolean>();
    const entered = deferred<void>();
    const panel = createDispatcher(
      {
        pluginId: 'orca.workspace-scripts',
        context: { getActiveProjectId: () => active },
        storage: { get: uncalled, put: uncalled },
        worker: { call: uncalled },
      },
      'first',
      async (_name, _cmd, signal) => {
        assert.equal(signal, controller.signal);
        entered.resolve();
        return wait.promise;
      },
    );
    const result = panel.dispatch(
      'script.run',
      { script: 'verify', expectedCommand: 'echo ok' },
      controller.signal,
    );
    await entered.promise;
    if (reason === 'cancel') controller.abort();
    if (reason === 'switch') active = 'other';
    if (reason === 'dispose') panel.dispose();
    wait.resolve(reason !== 'deny');
    await assert.rejects(result, /abort|cancelled/iu);
  }
});

test('disabled scoped SDK operations propagate their error before exposing data', async () => {
  const panel = createDispatcher(
    {
      pluginId: 'orca.workspace-scripts',
      context: { getActiveProjectId: () => 'first' },
      storage: { get: uncalled, put: uncalled },
      worker: {
        async call() {
          throw new Error('PLUGIN_DISABLED');
        },
      },
    },
    'first',
    grant,
  );
  await assert.rejects(
    panel.dispatch('host.call', { method: 'workspace.readContext' }),
    /PLUGIN_DISABLED/,
  );
});

test('workspace data resolving after a project switch is discarded', async () => {
  let active = 'old';
  const value = deferred<unknown>();
  const dispatcher = createDispatcher(
    {
      pluginId: 'orca.git-control',
      context: { getActiveProjectId: () => active },
      storage: { get: uncalled, put: uncalled },
      worker: { call: () => value.promise },
    },
    'old',
    grant,
  );
  const context = dispatcher.dispatch('host.call', { method: 'workspace.readContext', input: {} });
  active = 'other';
  value.resolve({ workspaceId: 'old' });
  await assert.rejects(context, /Inactive project/);
});

test('file drawings edit only their bound buffer and reject inactive, invalid, or closed sessions', async () => {
  let project = 'one';
  const sdk = {
    pluginId: 'orca.excalidraw',
    context: { getActiveProjectId: () => project },
    storage: { get: uncalled, put: uncalled },
    worker: { call: uncalled },
  };
  const open = (initial: string, readOnly = false) => {
    let text = initial;
    const file = {
      read: () => text,
      readOnly,
      write: (next: string) => {
        text = next;
      },
    };
    return { ...createDispatcher(sdk, project, grant, file), file };
  };
  const update = {
    kind: 'text',
    text: '{"type":"excalidraw","elements":[{"type":"rectangle","id":"first"}]}',
  };
  const first = open('');
  const second = open('{"type":"excalidraw"}', true);
  await assert.rejects(first.dispatch('drawing.save', update));
  assert.deepEqual(await first.dispatch('drawing.load', {}), {
    kind: 'text',
    text: '',
    readOnly: false,
  });
  await first.dispatch('drawing.save', update);
  assert.equal(first.file.read(), update.text);
  await assert.rejects(
    first.dispatch('host.call', { method: 'storage.get', input: { key: 'drawing' } }),
  );
  await second.dispatch('drawing.load', {});
  await assert.rejects(second.dispatch('drawing.save', update));
  assert.equal(second.file.read(), '{"type":"excalidraw"}');
  const bad = open('unrelated source');
  await assert.rejects(bad.dispatch('drawing.load', {}));
  await assert.rejects(bad.dispatch('drawing.save', update));
  assert.equal(bad.file.read(), 'unrelated source');
  project = 'elsewhere';
  await assert.rejects(first.dispatch('drawing.save', update), /Inactive/);
  first.dispose();
  project = 'one';
  await assert.rejects(first.dispatch('drawing.save', update), /closed/);
});
