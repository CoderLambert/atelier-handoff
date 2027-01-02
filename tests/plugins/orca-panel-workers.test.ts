/**
 * @file Reviews Git and Workspace Scripts worker boundaries with the installed IPC message shapes.
 * @implementation Forks the maintained worker source, records scoped host calls and verifies refused operations and run ownership.
 * @updated 2027-01-01T03:05:03+08:00
 */
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { test, type TestContext } from 'node:test';
import { z } from 'zod';

const hostCall = z.object({
  kind: z.literal('host-call'),
  id: z.string(),
  service: z.string(),
  method: z.string(),
  params: z.record(z.string(), z.unknown()),
});
const response = z.object({
  id: z.string(),
  ok: z.boolean(),
  result: z.unknown().optional(),
  error: z.object({ message: z.string() }).optional(),
});
type HostCall = z.infer<typeof hostCall>;
function startWorker(
  t: TestContext,
  key: 'git' | 'scripts' | 'draw',
  host: (m: HostCall) => unknown,
) {
  const child = fork(new URL('../../scripts/orca/' + key + '/worker.ts', import.meta.url), [], {
    execArgv: ['--import', 'tsx'],
  });
  t.after(() => child.kill());
  const pending = new Map<string, (value: z.infer<typeof response>) => void>();
  child.on('message', async (raw: unknown) => {
    const call = hostCall.safeParse(raw);
    if (call.success) {
      const { id } = call.data;
      try {
        child.send({ id, kind: 'host-result', ok: true, result: await host(call.data) });
      } catch (e) {
        child.send({ id, kind: 'host-result', ok: false, error: { message: String(e) } });
      }
      return;
    }
    const msg = response.parse(raw);
    pending.get(msg.id)?.(msg);
    pending.delete(msg.id);
  });
  return (method: string, params?: unknown, signal?: AbortSignal) =>
    new Promise<unknown>((resolve, reject) => {
      const id = randomUUID();
      const cancel = () => child.send({ kind: 'rpc.cancel', id });
      pending.set(id, (msg) => {
        signal?.removeEventListener('abort', cancel);
        if (msg.ok) resolve(msg.result);
        else reject(new Error(msg.error?.message));
      });
      signal?.addEventListener('abort', cancel, { once: true });
      child.send({ id, method, params: params ?? null });
    });
}

test(
  'Git panel binds its display repository and only dispatches supported reads',
  { timeout: 10000 },
  async (t) => {
    const calls: string[] = [];
    const rpc = startWorker(t, 'git', (m) => {
      if (m.service === 'workspace') return { id: 'project-1', name: '示例 Demo' };
      calls.push(m.service + '.' + m.method);
      if (m.method === 'diff') return 'tracked diff';
      throw new Error('unexpected host operation');
    });
    const { focused: repo } = z.object({ focused: z.string() }).parse(await rpc('repo.resolve'));
    assert.ok(repo.endsWith('/示例 Demo'));
    await assert.rejects(rpc('git.status', { repo: 'different' }), /Project changed/);
    await assert.rejects(rpc('git.stage', { repo }), /Read-only/);
    await assert.rejects(rpc('git.diff', { repo, file: '../outside' }));
    assert.deepEqual(calls, []);
    assert.equal(await rpc('git.diff', { repo, file: 'src/index.ts' }), 'tracked diff');
    assert.deepEqual(calls, ['git.diff']);
  },
);

test(
  'Scripts binds the reviewed command, project, and current terminal',
  { timeout: 10000 },
  async (t) => {
    const writes: unknown[] = [];
    let creates = 0,
      closes = 0,
      script = 'echo approved',
      replaceOnCreate = false;
    const rpc = startWorker(t, 'scripts', (m) => {
      switch (m.service + '.' + m.method) {
        case 'workspace.getActiveProject':
          return { id: 'project-1', name: 'Project' };
        case 'fs.readFile':
          assert.equal(m.params.path, 'package.json');
          return JSON.stringify({ scripts: { verify: script } });
        case 'terminal.create':
          creates++;
          if (replaceOnCreate) script = 'echo changed';
          return { terminalId: 'current-pty' };
        case 'terminal.write':
          writes.push(m.params);
          return {};
        case 'terminal.close':
          closes++;
          return {};
        default:
          throw new Error('unexpected service ' + m.service + '.' + m.method);
      }
    });
    const input = {
      workspaceId: 'project-1',
      projectPath: '.',
      packageManager: 'npm',
      script: 'verify',
      expectedCommand: script,
    };
    for (const change of [
      { workspaceId: 'other' },
      { projectPath: '../other' },
      { script: 'missing' },
      { expectedCommand: 'stale' },
    ])
      await assert.rejects(rpc('script.run', { ...input, ...change }));
    assert.equal(creates, 0);
    replaceOnCreate = true;
    await assert.rejects(rpc('script.run', input), /Script changed/);
    assert.equal(closes, 1);
    assert.deepEqual(writes, []);
    replaceOnCreate = false;
    script = input.expectedCommand;
    await rpc('script.run', input);
    assert.deepEqual(writes, [
      { terminalId: 'current-pty', data: 'exec npm --ignore-scripts --prefix . run verify\n' },
    ]);
    await assert.rejects(rpc('script.run', input), /active script/);
    await rpc('script.stop', { key: '.::verify', terminalId: 'old-pty' });
    assert.equal(closes, 1);
    await rpc('script.stop', { key: '.::verify', terminalId: 'current-pty' });
    assert.equal(closes, 2);
  },
);

test(
  'workspace context is scoped; only Git can read a branch and Git failures are nonfatal',
  { timeout: 15000 },
  async (t) => {
    let status: 'normal' | 'unavailable' | 'nonrepo' = 'normal',
      active = true;
    const project = { id: '123', name: 'Workspace' };
    const expected = {
      workspaceId: project.id,
      displayName: project.name,
      branch: '',
      terminals: [],
    };
    const git = startWorker(t, 'git', (msg) => {
      if (msg.service === 'workspace') return active ? project : null;
      assert.equal(msg.service, 'git');
      assert.equal(msg.method, 'status');
      if (status === 'unavailable') throw new Error('Repository unavailable');
      return { isRepository: status === 'normal', branch: 'feature/docs', files: [] };
    });
    assert.deepEqual(await git('workspace.readContext'), { ...expected, branch: 'feature/docs' });
    status = 'unavailable';
    assert.deepEqual(await git('workspace.readContext'), expected);
    status = 'nonrepo';
    assert.deepEqual(await git('workspace.readContext'), expected);
    active = false;
    assert.equal(await git('workspace.readContext'), null);
    const calls: string[] = [];
    const scripts = startWorker(t, 'scripts', (msg) => {
      calls.push(msg.service + '.' + msg.method);
      return project;
    });
    assert.deepEqual(await scripts('workspace.readContext'), expected);
    await assert.rejects(scripts('workspace.readContext', { projectId: 'foreign' }));
    await assert.rejects(scripts('git.status', {}));
    assert.deepEqual(calls, ['workspace.getActiveProject']);
  },
);

test('agent cancellation rejects only its reviewed pending script, closes the acquired PTY and preserves independent reads', async (t) => {
  const deferred = () => {
    let resolve = () => {};
    const promise = new Promise<void>((r) => {
      resolve = r;
    });
    return { promise, resolve };
  };
  const started = deferred(),
    release = deferred();
  const effects: string[] = [];
  const rpc = startWorker(t, 'scripts', async (msg) => {
    switch (msg.service + '.' + msg.method) {
      case 'workspace.getActiveProject':
        return { id: 'p', name: 'Project' };
      case 'fs.readFile':
        return JSON.stringify({ scripts: { check: 'echo reviewed' } });
      case 'fs.readdir':
        return [{ name: 'package.json', isFile: true }];
      case 'terminal.create':
        started.resolve();
        await release.promise;
        return { terminalId: 'owned' };
      case 'terminal.close':
        effects.push('close');
        return {};
      case 'terminal.write':
        effects.push('write');
        return {};
      default:
        throw Error('Unexpected host method');
    }
  });
  const ctrl = new AbortController();
  const operation = rpc(
    'agent.scripts.run',
    { script: 'check', expectedCommand: 'echo reviewed' },
    ctrl.signal,
  );
  await started.promise;
  ctrl.abort();
  const list = await rpc('agent.scripts.list', {});
  assert.ok(JSON.stringify(list).includes('echo reviewed'));
  release.resolve();
  await assert.rejects(operation);
  assert.deepEqual(effects, ['close']);
  await assert.rejects(
    rpc('agent.scripts.run', { script: 'check', expectedCommand: 'echo changed' }),
  );
  await assert.rejects(rpc('agent.scripts.stop', { script: 'check', terminalId: 'foreign' }));
});

test('agent Git status, history and diff only reach scoped reads', async (t) => {
  const calls: string[] = [];
  const rpc = startWorker(t, 'git', (m) => {
    if (m.service === 'workspace') return { id: 'p', name: 'Example' };
    calls.push(m.method);
    if (m.method === 'status') return { branch: 'main', isRepository: true, files: [] };
    if (m.method === 'log') {
      assert.equal(m.params.limit, 3);
      return [
        {
          oid: 'a'.repeat(40),
          summary: 'Reviewed history',
          author: 'Demo',
          authoredAt: '2027-01-01T00:00:00Z',
        },
      ];
    }
    if (m.method === 'diff') return 'reviewed diff';
    throw Error('Unexpected operation');
  });
  assert.match(JSON.stringify(await rpc('agent.git.status', {})), /main/);
  assert.match(JSON.stringify(await rpc('agent.git.history', { limit: 3 })), /Reviewed history/);
  assert.equal(await rpc('agent.git.diff', { path: 'readme.md' }), 'reviewed diff');
  await assert.rejects(rpc('agent.git.diff', { path: '../other' }));
  await assert.rejects(rpc('agent.git.commit', {}));
  assert.deepEqual(calls, ['status', 'log', 'diff']);
});
