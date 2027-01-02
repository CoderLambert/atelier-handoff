/**
 * @file 验证会话显式删除的事务与恢复约定。
 * @implementation 使用临时 SQLite 和隔离子进程覆盖回滚、重复确认和中断续作。
 * @updated 2027-01-02T11:30:00+08:00
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { AppError, emptyDraft, now } from '../../shared/types.js';
import { createSessionDeletion } from '../../server/modules/sessions/deletion.js';
import type { SessionDeletionParticipant } from '../../server/modules/sessions/deletion-types.js';
import { FileRecords } from '../../server/infra/attachments/artifacts.js';
import { LATEST_SCHEMA_VERSION, Store } from '../../server/store.js';
import { openLegacyWorkbenchDatabase } from '../fixtures/legacy-workbench-database.js';

const isError = (code: string) => (error: unknown) =>
  error instanceof AppError && error.code === code;
const session = (id: string) => ({
  id,
  projectId: null,
  title: 'Test',
  status: 'active' as const,
  sdkSessionId: null,
  createdAt: now(),
  updatedAt: now(),
  draft: emptyDraft(),
});

async function waitFor(predicate: () => boolean) {
  for (let attempt = 0; attempt < 200; attempt++) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.fail('Expected deletion state was not reached');
}

function coordinator(
  store: Store,
  clean: (id: string) => Promise<void>,
  participants: SessionDeletionParticipant[] = [],
  clock?: () => Date,
) {
  return createSessionDeletion({
    store,
    clean,
    participants,
    children: () => [],
    validateRoot: () => {},
    clock,
  });
}

test('v23 upgrade, stale impact, transaction rollback and subsequent retry retain atomicity', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-deletion-'));
  const id = randomUUID();
  const legacy = openLegacyWorkbenchDatabase(dir, 23);
  try {
    legacy.repos.documents.put('sessions', session(id));
  } finally {
    legacy.db.close();
  }
  const store = new Store(dir);
  assert.equal(store.db.prepare('PRAGMA user_version').get()?.user_version, LATEST_SCHEMA_VERSION);
  assert.equal(store.get('sessions', id).id, id);
  const events: string[] = [];
  store.events.on('event', ({ type }: { type: string }) => events.push(type));
  let revision = 'before';
  let fail = true;
  let files = 0;
  const service = coordinator(store, async () => {
    files++;
  }, [
    {
      inspect: (sessionId) => [{ kind: 'detach', code: 'test_ref', sessionId, revision }],
      detach(sessionId) {
        store.transaction(() => store.event('participant', '', 'test.change', { sessionId }));
        if (fail) throw new Error('rollback');
      },
    },
  ]);
  try {
    const initial = service.preview(id, null);
    revision = 'after';
    assert.throws(
      () => service.confirm(id, null, initial.version),
      isError('SESSION_DELETION_CHANGED'),
    );
    const latest = service.preview(id, null);
    assert.throws(() => service.confirm(id, null, latest.version), /rollback/);
    assert.equal(store.repos.sessionDeletion.contains(id), false);
    assert.deepEqual(events, []);
    assert.equal(files, 0);
    fail = false;
    const first = service.confirm(id, null, latest.version);
    assert.equal(service.confirm(id, null, latest.version).operationId, first.operationId);
    assert.throws(() => store.put('sessions', session(id)), isError('SESSION_DELETING'));
    await waitFor(() => service.status(first.operationId).state === 'completed');
    assert.equal(files, 1);
    assert.deepEqual(events, ['test.change', 'session.deletion.accepted', 'session.deleted']);
    store.assertForeignKeyIntegrity();
    assert.equal(store.db.prepare('PRAGMA quick_check').get()?.quick_check, 'ok');
  } finally {
    await service.close();
    store.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('failed cleanup stays hidden, survives store restart and converges without replay of detaches', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-deletion-retry-'));
  let store = new Store(dir);
  const id = randomUUID();
  const other = randomUUID();
  const note = randomUUID();
  let time = Date.now();
  const clock = () => new Date(time);
  let detached = 0;
  const participants = [
    {
      inspect: () => [],
      detach: () => {
        detached++;
      },
    },
  ];
  let service = coordinator(
    store,
    async () => {
      throw new Error('simulated I/O failure');
    },
    participants,
    clock,
  );
  try {
    store.put('sessions', session(id));
    store.put('sessions', session(other));
    store.put('messages', {
      id: note,
      role: 'user',
      text: 'owned',
      createdAt: now(),
      runId: randomUUID(),
      sessionId: id,
    });
    store.event('session-test', id, 'session.updated', {
      message: 'not replayable after accepted',
    });
    store.event('other-test', other, 'session.updated', {});
    const { version } = service.preview(id, null);
    const accepted = service.confirm(id, null, version);
    assert.throws(() => store.get('sessions', id), isError('NOT_FOUND'));
    assert.throws(() => store.get('messages', note), isError('NOT_FOUND'));
    assert.deepEqual(
      store.list('sessions').map(({ id }) => id),
      [other],
    );
    assert.deepEqual(
      store.since(0).map(({ runId }) => runId),
      ['other-test', `deleted-${id}`],
    );
    await waitFor(() => service.status(accepted.operationId).state === 'retrying');
    assert.equal(store.repos.documents.get('sessions', id).id, id);
    await service.close();
    store.close();
    store = new Store(dir);
    assert.throws(() => store.get('sessions', id), isError('NOT_FOUND'));
    time += 2000;
    service = coordinator(
      store,
      async (target) => {
        assert.equal(target, id);
      },
      participants,
      clock,
    );
    service.start();
    await waitFor(() => service.status(accepted.operationId).state === 'completed');
    assert.equal(detached, 1);
    assert.equal(store.since(0).filter(({ type }) => type === 'session.deleted').length, 1);
    assert.throws(() => store.repos.documents.get('sessions', id), isError('NOT_FOUND'));
    assert.throws(() => store.put('sessions', session(id)), isError('SESSION_DELETING'));
  } finally {
    await service.close();
    store.close();
    await rm(dir, { recursive: true, force: true });
  }
});

for (const phase of ['before-files', 'partial-files', 'after-files']) {
  test(
    `SIGKILL ${phase}: reopen completes the same deletion and keeps peer files`,
    { skip: process.platform !== 'linux' },
    async () => {
      const dir = await mkdtemp(join(tmpdir(), 'atelier-deletion-crash-'));
      const id = randomUUID();
      const peer = randomUUID();
      let store: Store | undefined;
      let worker: ReturnType<typeof coordinator> | undefined;
      try {
        for (const target of [id, peer]) {
          await mkdir(join(dir, 'sdk', target), { recursive: true });
          for (const name of ['first', 'second'])
            await writeFile(join(dir, 'sdk', target, name), target);
        }
        const program = `
        import { Store } from './server/store.ts';
        import { FileRecords } from './server/infra/attachments/artifacts.ts';
        import { createSessionDeletion } from './server/modules/sessions/deletion.ts';
        import { rm } from 'node:fs/promises';
        import { join } from 'node:path';
        const [dir, id, phase, payload] = process.argv.slice(1);
        const store = new Store(dir);
        store.put('sessions', JSON.parse(payload));
        const service = createSessionDeletion({ store, participants: [], children: () => [], validateRoot: () => {}, async clean() {
          if (phase === 'partial-files') await rm(join(dir, 'sdk', id, 'first'));
          if (phase === 'after-files') await new FileRecords(store).deleteSessionFiles(id);
          process.kill(process.pid, 'SIGKILL');
        } });
        service.confirm(id, null, service.preview(id, null).version);
      `;
        await new Promise<void>((resolve, reject) => {
          const child = spawn(
            process.execPath,
            [
              '--import',
              'tsx',
              '--input-type=module',
              '-e',
              program,
              dir,
              id,
              phase,
              JSON.stringify(session(id)),
            ],
            { stdio: ['ignore', 'ignore', 'pipe'] },
          );
          let stderr = '';
          child.stderr?.on('data', (chunk: Buffer) => {
            stderr += chunk.toString();
          });
          child.once('error', reject);
          child.once('close', (code, signal) => {
            if (signal === 'SIGKILL') resolve();
            else reject(new Error(`Crash fixture exited with ${code} / ${signal}: ${stderr}`));
          });
        });
        const recovered = new Store(dir);
        store = recovered;
        const operation = recovered.repos.sessionDeletion.findForRoot(id);
        assert.ok(operation && !operation.completedAt);
        assert.throws(() => recovered.get('sessions', id), isError('NOT_FOUND'));
        const files = new FileRecords(recovered);
        worker = coordinator(recovered, (target) => files.deleteSessionFiles(target));
        const service = worker;
        service.start();
        await waitFor(() => service.status(operation.id).state === 'completed');
        await assert.rejects(readFile(join(dir, 'sdk', id, 'second')), { code: 'ENOENT' });
        assert.equal(await readFile(join(dir, 'sdk', peer, 'first'), 'utf8'), peer);
        assert.equal(recovered.since(0).filter(({ type }) => type === 'session.deleted').length, 1);
      } finally {
        await worker?.close();
        store?.close();
        await rm(dir, { recursive: true, force: true });
      }
    },
  );
}
