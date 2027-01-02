/**
 * @file 验证已复验项目经验的真实存储和适用范围。
 * @implementation 使用临时项目与隔离 Store，注入模拟工具终态，核对授权、去重、环境变化、删除及撤销。
 * @updated 2027-01-02T11:25:00+08:00
 */
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, symlinkSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { Store } from '#server/store.js';
import { emptyDraft, type Run } from '#shared/types.js';
import { createExperienceService } from '#server/modules/memory/experience/service.js';

function fixture(t: TestContext) {
  const base = mkdtempSync(join(tmpdir(), 'atelier-proof-'));
  const root = join(base, 'project');
  mkdirSync(root);
  writeFileSync(join(root, 'package.json'), '{"name":"demo"}');
  const lock = join(root, 'package-lock.json');
  writeFileSync(lock, '{"lockfileVersion":3}');
  const store = new Store(join(base, 'data'));
  let time = Date.now();
  const iso = (ms = 0) => new Date(time + ms).toISOString();
  const projectId = 'p',
    sessionId = 's';
  for (const id of ['p', 'other'])
    store.put('projects', {
      id,
      path: id === 'p' ? root : base,
      name: id,
      branch: '',
      available: true,
      createdAt: iso(),
    });
  store.put('sessions', {
    id: sessionId,
    projectId,
    status: 'active',
    title: 'fixture',
    draft: emptyDraft(),
    sdkSessionId: null,
    createdAt: iso(),
    updatedAt: iso(),
  });
  let allowed = true;
  const service = createExperienceService(
    store,
    async () => {
      if (!allowed) throw Error('changed');
    },
    () => time,
  );
  t.after(() => {
    service.close();
    store.close();
    rmSync(base, { recursive: true, force: true });
  });
  const run: Run = {
    id: 'r',
    sessionId,
    projectId,
    prompt: 'Review build',
    workspacePath: root,
    mode: 'edit',
    status: 'completed',
    createdAt: iso(),
    startedAt: iso(),
    endedAt: iso(900),
    reason: null,
    error: null,
    retryOf: null,
    contextPaths: [],
    attachmentIds: [],
    plan: [],
    usage: null,
    config: store.config(),
  };
  store.put('runs', run);
  for (const [i, command] of ['npm run build', 'npm ci', 'npm run build'].entries()) {
    const output =
      i === 0
        ? "Exit code 1\nError: Cannot find module 'vite'"
        : i === 1
          ? 'added 4 packages'
          : 'built in 30ms';
    store.put('tools', {
      id: 'tool' + i,
      runId: 'r',
      sessionId,
      name: 'Bash',
      inputSummary: JSON.stringify({ command }),
      status: i === 0 ? 'failed' : 'succeeded',
      output,
      outputLength: output.length,
      startedAt: iso(i * 200),
      endedAt: iso(i * 200 + 100),
      bashExecution: {
        phase: 'foreground',
        controllable: false,
        lastObservedAt: iso(i * 200 + 100),
      },
    });
  }
  const enable = async () => {
    await service.apply('p', { action: 'enable', confirmed: true, revision: 0 });
    time += 1000;
  };
  const capture = async () => {
    await service.capture('r');
    return service.read('p');
  };
  const accept = async () => {
    const view = await capture();
    const item = view.entries[0];
    assert.ok(item);
    const action = {
      action: 'accept',
      confirmed: true,
      revision: view.revision,
      id: item.id,
    } as const;
    return service.apply('p', action);
  };
  const recall = async (prompt = 'worktree build failed with missing dependencies') =>
    service.recall({ ...run, id: 'new', prompt, status: 'running', endedAt: null });
  return {
    base,
    root,
    lock,
    service,
    store,
    run,
    enable,
    capture,
    accept,
    recall,
    deny: () => {
      allowed = false;
    },
    advance: (ms: number) => {
      time += ms;
    },
  };
}

test('disabled, unconfirmed, unrelated and cross-project cases never provide a suggestion', async (t) => {
  const f = fixture(t);
  assert.deepEqual((await f.capture()).entries, []);
  await f.enable();
  const first = await f.capture();
  assert.equal(first.entries.length, 1);
  assert.equal(first.entries[0]?.status, 'current');
  assert.deepEqual(await f.capture(), first);
  assert.equal(await f.recall(), undefined);
  assert.deepEqual((await f.service.read('other')).entries, []);
  const view = await f.accept();
  assert.equal(view.entries[0]?.confirmed, true);
  assert.equal(await f.recall('介绍项目配色'), undefined);
  assert.equal(await f.service.recall({ ...f.run, memoryDisabled: true }), undefined);
  const advice = await f.recall();
  assert.match(advice?.body ?? '', /dependencies/i);
  assert.doesNotMatch(JSON.stringify(view), /vite|added 4|built in|package-lock|npm ci/);
  assert.doesNotMatch(advice?.body ?? '', /vite|added 4|npm ci/);
  const item = view.entries[0];
  assert.ok(item);
  await f.service.apply('p', {
    action: 'forget',
    revision: view.revision,
    id: item.id,
    confirmed: true,
  });
  assert.equal(await f.recall(), undefined);
  assert.deepEqual((await f.capture()).entries, []);
});
test('lockfile drift, symbolic links, expiration and unavailable worktrees prevent reuse', async (t) => {
  const f = fixture(t);
  await f.enable();
  await f.accept();
  writeFileSync(f.lock, '{"changed":true}');
  assert.equal((await f.service.read('p')).entries[0]?.status, 'changed');
  assert.equal(await f.recall(), undefined);
  unlinkSync(f.lock);
  symlinkSync(join(f.root, 'package.json'), f.lock);
  assert.equal(await f.recall(), undefined);
  unlinkSync(f.lock);
  writeFileSync(f.lock, '{"lockfileVersion":3}');
  assert.ok(await f.recall());
  f.deny();
  assert.equal(await f.recall(), undefined);
  f.advance(91 * 86400000);
  assert.equal((await f.service.read('p')).entries[0]?.status, 'expired');
});
test('no confirmations from canceled runs or changed evidence, no recovery after source deletion', async (t) => {
  const f = fixture(t);
  await f.enable();
  f.store.update('runs', 'r', { status: 'stopped' });
  assert.deepEqual((await f.capture()).entries, []);
  f.store.update('runs', 'r', { status: 'completed' });
  const view = await f.capture();
  const item = view.entries[0];
  assert.ok(item);
  f.store.update('tools', 'tool1', { output: 'new result' });
  await assert.rejects(
    f.service.apply('p', {
      action: 'accept',
      revision: view.revision,
      id: item.id,
      confirmed: true,
    }),
  );
  f.store.delete('tools', 'tool1');
  assert.equal((await f.service.read('p')).entries[0]?.status, 'missing');
});

test('completed event records the candidate once; spoofed destination and revoked scope cannot use it', async (t) => {
  const f = fixture(t);
  await f.enable();
  f.store.event('r', 's', 'run.finished', { status: 'completed' });
  await t.waitFor(() => assert.equal(f.store.repos.memoryExperience.read('p')?.entries.length, 1), {
    timeout: 1500,
    interval: 10,
  });
  await f.accept();
  const run = { ...f.run, id: 'upcoming', prompt: '新工作树缺少依赖，构建失败' };
  assert.ok(await f.service.recall(run));
  assert.equal(await f.service.recall({ ...run, sessionId: 'non-existent' }), undefined);
  f.store.update('sessions', 's', { memoryDisabled: true });
  assert.equal(await f.service.recall(run), undefined);
});

test('runtime pin changes and removed dependency trees invalidate unchanged lockfiles', async (t) => {
  const f = fixture(t);
  const dep = join(f.root, 'node_modules');
  mkdirSync(dep);
  const version = join(f.root, '.node-version');
  writeFileSync(version, '24');
  await f.enable();
  await f.accept();
  assert.ok(await f.recall());
  writeFileSync(version, '26');
  assert.equal(await f.recall(), undefined);
  writeFileSync(version, '24');
  assert.ok(await f.recall());
  rmSync(dep, { recursive: true });
  assert.equal(await f.recall(), undefined);
});
