/**
 * @file 验证本项目的受管 Skill 使用记录。
 * @implementation 以隔离 Store 和真实全局库触发已提交事件，检查手动选择、成功调用、版本漂移、乱序、引用撤销、停用和关闭边界。
 * @updated 2027-01-01T02:17:00+08:00
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { ProjectExtensions } from '#server/infra/skills/extensions.js';
import { bindSkillUsage } from '#server/modules/memory/curator/usage.js';
import { generatedSource, skillSignature } from '#server/modules/memory/evolution/catalog.js';
import { Store } from '#server/store.js';
import { emptyDraft, now, type Run, type UsedExtension } from '#shared/types.js';
import type { SkillLedger } from '#shared/memory/skill-evolution.js';

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'atelier-skill-usage-'));
  const store = new Store(join(root, 'data'));
  const listeners = store.events.listenerCount('event');
  const close = bindSkillUsage(store);
  t.after(() => {
    close();
    store.close();
    rmSync(root, { recursive: true, force: true });
  });
  const at = now();
  for (const id of ['p', 'q']) {
    store.put('projects', {
      id,
      path: join(root, id),
      available: true,
      branch: '',
      name: id,
      createdAt: at,
    });
    store.put('sessions', {
      id: 's' + id,
      projectId: id,
      status: 'active',
      title: 'fixture',
      sdkSessionId: null,
      draft: emptyDraft(),
      createdAt: at,
      updatedAt: at,
    });
    store.projectSessionRefs.attach(id, 's' + id, at);
  }
  const library = new ProjectExtensions(store);
  function save(name: string) {
    const item = library.saveGlobalSkill({
      kind: 'skill',
      name,
      source: generatedSource,
      description: 'Workflow',
      enabled: true,
      body: '---\ndisable-model-invocation: true\nuser-invocable: true\n---\nCheck the build.',
    });
    const fingerprint = skillSignature(item);
    assert.ok(fingerprint);
    const ref: UsedExtension = {
      id: item.id,
      name: item.name,
      version: item.version,
      kind: 'skill',
    };
    const record: SkillLedger['records'][number] = {
      id: item.id,
      name,
      version: item.version,
      fingerprint,
      proof: 'a'.repeat(64),
      archived: false,
      createdAt: 1,
      updatedAt: 2,
      history: [],
    };
    return { ref, record };
  }
  const { ref, record } = save('atelier-check');
  const other = save('atelier-test');
  const repo = store.repos.memorySkills;
  const ledger = () => {
    const found = repo.read('p');
    assert.ok(found);
    return found;
  };
  const usage = () => ledger().records[0]?.usage;
  store.transaction(() =>
    assert.ok(repo.write('p', { revision: 1, ignored: [], records: [record, other.record] })),
  );
  function run(id: string, patch: Partial<Run> = {}) {
    return store.put('runs', {
      id,
      sessionId: 'sp',
      projectId: 'p',
      prompt: 'not persisted in ledger',
      mode: 'readonly',
      status: 'completed',
      createdAt: at,
      startedAt: at,
      endedAt: at,
      reason: null,
      error: null,
      retryOf: null,
      contextPaths: [],
      attachmentIds: [],
      plan: [],
      usage: null,
      config: { gateway: 'http://127.0.0.1:1', model: 'test', maxTurns: 4, timeoutMs: 1000 },
      extensions: [ref],
      ...patch,
    });
  }
  function finish(id: string) {
    return store.event(id, 'sp', 'run.finished', { status: 'completed' });
  }
  const payload = { extensionId: ref.id, name: ref.name, version: ref.version };
  function invoke(id: string) {
    return store.event(id, 'sp', 'skill.invoked', payload);
  }
  return {
    store,
    library,
    ref,
    other,
    record,
    run,
    finish,
    invoke,
    payload,
    ledger,
    usage,
    close,
    listeners,
  };
}

test('manual completion counts each matching project skill once and leaves the approval timestamp intact', (t) => {
  const { run, store, ref, other, finish, ledger, usage } = fixture(t);
  const runId = 'private-run-id';
  run(runId, { extensions: [ref, ref, other.ref] });
  const event = store.transaction(() => {
    const finished = finish(runId);
    assert.equal(usage(), undefined);
    return finished;
  });
  const snapshot = ledger();
  assert.equal(snapshot.revision, 2);
  for (const record of snapshot.records) {
    assert.equal(record.usage?.count, 1);
    assert.equal(record.usage?.lastUsedAt, Date.parse(event.at));
    assert.equal(record.usage?.lastEvent, event.id);
    assert.equal(record.usage?.recent.length, 1);
    assert.match(record.usage?.recent[0] ?? '', /^[a-f0-9]{64}$/u);
    assert.equal(record.updatedAt, 2);
  }
  assert.doesNotMatch(JSON.stringify(snapshot), /private-run-id|not persisted/);
  store.events.emit('event', event);
  finish(runId);
  assert.deepEqual(ledger(), snapshot);
});

test('successful tool calls need no manual selection and cannot double count a finished run', (t) => {
  const { run, store, invoke, finish, usage } = fixture(t);
  run('auto', { status: 'running', endedAt: null, extensions: [] });
  store.event('auto', 'sp', 'tool.finished', { status: 'succeeded' });
  store.event('auto', 'sp', 'skills.discovered', { items: [] });
  assert.equal(usage(), undefined);
  invoke('auto');
  assert.equal(usage()?.count, 1);
  invoke('auto');
  run('manual', { status: 'running', endedAt: null });
  invoke('manual');
  assert.equal(usage()?.count, 2);
  store.update('runs', 'manual', { status: 'completed', endedAt: now() });
  finish('manual');
  assert.equal(usage()?.count, 2);
});

test('disabled, mismatched, archived or cross-project runs cannot record usage', (t) => {
  const { run, store, invoke, finish, usage } = fixture(t);
  run('other', { projectId: 'q', sessionId: 'sq' });
  store.event('other', 'sq', 'run.finished', { status: 'completed' });
  assert.deepEqual(store.repos.memorySkills.read('q')?.records, []);
  run('bad-session', { sessionId: 'sq' });
  finish('bad-session');
  store.event('bad-session', 'sq', 'run.finished', { status: 'completed' });
  run('bad-scope', { runScope: { kind: 'workspace', projectId: 'q' } });
  finish('bad-scope');
  run('off', { memoryDisabled: true });
  finish('off');
  invoke('off');
  run('failed', { status: 'failed' });
  finish('failed');
  run('manual');
  store.event('manual', 'sp', 'run.finished', { status: 'failed' });
  store.update('sessions', 'sp', { memoryDisabled: true });
  finish('manual');
  invoke('manual');
  store.update('sessions', 'sp', { status: 'archived', memoryDisabled: undefined });
  finish('manual');
  store.update('sessions', 'sp', { status: 'active' });
  store.update('projects', 'p', { available: false });
  finish('manual');
  assert.equal(usage(), undefined);
});

test('forged source, stale version, manual takeover, or archived ledger entry cannot qualify', (t) => {
  const { store, run, finish, invoke, ref, payload, usage, library, ledger } = fixture(t);
  run('r', {
    extensions: [
      { ...ref, version: 2 },
      { ...ref, source: 'workspace' },
      { ...ref, kind: 'mcp' },
      { ...ref, name: 'other' },
    ],
  });
  finish('r');
  for (const change of [
    { version: 2 },
    { name: 'other' },
    { extensionId: 'other' },
    { source: 'host' },
    { version: '1' },
  ]) {
    store.event('r', 'sp', 'skill.invoked', { ...payload, ...change });
  }
  assert.equal(usage(), undefined);
  const initial = ledger();
  assert.ok(
    store.repos.memorySkills.write('p', {
      ...initial,
      revision: 2,
      records: initial.records.map((item) => ({ ...item, archived: true })),
    }),
  );
  invoke('r');
  assert.equal(usage(), undefined);
  assert.ok(store.repos.memorySkills.write('p', { ...initial, revision: 3 }));
  const edited = library.saveGlobalSkill(
    { version: ref.version, body: 'Maintained by user.' },
    ref.id,
  );
  run('edited', { extensions: [{ ...ref, version: edited.version }] });
  finish('edited');
  invoke('r');
  assert.equal(usage(), undefined);
});

test('out-of-order replay and process rebinding honor the event cursor and bounded digest history', (t) => {
  const { run, store, finish, close, usage, listeners } = fixture(t);
  run('old');
  const first = finish('old');
  for (let i = 0; i < 65; i++) {
    const id = 'next-' + i;
    run(id);
    finish(id);
  }
  const before = usage();
  assert.equal(before?.count, 66);
  assert.equal(before?.recent.length, 64);
  close();
  close();
  assert.equal(store.events.listenerCount('event'), listeners);
  run('late');
  finish('late');
  assert.deepEqual(usage(), before);
  const stop = bindSkillUsage(store);
  try {
    store.events.emit('event', first);
    finish('next-64');
    assert.deepEqual(usage(), before);
    run('fresh');
    finish('fresh');
    assert.equal(usage()?.count, 67);
  } finally {
    stop();
  }
});

test('transaction abort, missing run and ledger write failure never disrupt other event consumers', (t) => {
  const { run, store, finish, usage } = fixture(t);
  run('r');
  assert.throws(
    () =>
      store.transaction(() => {
        finish('r');
        throw new Error('interrupted');
      }),
    /interrupted/,
  );
  assert.equal(usage(), undefined);
  let received = 0;
  store.events.on('event', () => {
    received++;
  });
  finish('missing');
  store.db.exec(
    "CREATE TEMP TRIGGER stop_usage BEFORE UPDATE ON memory_skills BEGIN SELECT RAISE(ABORT,'blocked'); END;",
  );
  store.transaction(() => finish('r'));
  assert.equal(received, 2);
  assert.equal(usage(), undefined);
  store.db.exec('DROP TRIGGER stop_usage');
  finish('r');
  assert.equal(usage()?.count, 1);
});

test('a detached session no longer authorizes a ledger write even when another project still references it', (t) => {
  const { run, store, finish, invoke, ledger, usage } = fixture(t);
  run('detached');
  store.projectSessionRefs.attach('q', 'sp', now());
  assert.equal(store.projectSessionRefs.detach('p', 'sp'), true);
  finish('detached');
  invoke('detached');
  assert.equal(ledger().revision, 1);
  assert.equal(usage(), undefined);
  assert.deepEqual(store.repos.memorySkills.read('q')?.records, []);
  store.projectSessionRefs.attach('p', 'sp', now());
  run('restored');
  finish('restored');
  assert.equal(usage()?.count, 1);
});
