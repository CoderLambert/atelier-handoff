/**
 * @file 验证会话删除只清理数据根内归属明确的文件。
 * @implementation 用独立 SQLite、真实文件与符号链接验证幂等和失败重试，并注入目录同步错误。
 * @updated 2027-01-02T11:30:00+08:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  lstat,
  mkdir,
  mkdtemp,
  open,
  readFile,
  rename,
  rm,
  symlink,
  unlink,
  writeFile,
  type FileHandle,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { FileRecords } from '../../server/infra/attachments/artifacts.js';
import { fingerprint } from '../../server/infra/attachments/files.js';
import { deleteSessionOwnedFiles } from '../../server/modules/sessions/owned-files.js';
import { Store } from '../../server/store.js';
import { emptyDraft, now } from '../../shared/types.js';

const linux = { skip: process.platform !== 'linux' };
const absent = (path: string) => assert.rejects(lstat(path), { code: 'ENOENT' });
const contents = (path: string) => readFile(path, 'utf8');
const empty = () => ({ toolIds: [], attachmentIds: [], artifactIds: [] });

async function fixture(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'atelier-session-files-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return { root, data: join(root, 'isolated-data') };
}

async function put(path: string, text = 'preserve me') {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  await writeFile(path, text, { mode: 0o600 });
  return path;
}

function mark(store: Store, sessionId: string) {
  const at = now();
  store.repos.sessionDeletion.create(
    {
      id: randomUUID(),
      rootSessionId: sessionId,
      requestParentSessionId: null,
      requestedAt: at,
      retryAt: at,
      attempts: 0,
      version: 'fixture',
      lastError: null,
      completedAt: null,
    },
    [{ sessionId, parentSessionId: null }],
  );
}

test(
  'FileRecords cleans only the marked session manifest and SDK scope, including retained Bash logs',
  linux,
  async (t) => {
    const { root, data } = await fixture(t);
    const store = new Store(data);
    try {
      const files = new FileRecords(store);
      const project = store.put('projects', {
        id: randomUUID(),
        name: 'fixture',
        path: join(root, 'worktree'),
        branch: '',
        available: true,
        createdAt: now(),
      });
      async function createFiles() {
        const session = store.put('sessions', {
          id: randomUUID(),
          projectId: project.id,
          title: 'fixture',
          status: 'active',
          sdkSessionId: randomUUID(),
          draft: emptyDraft(),
          createdAt: now(),
          updatedAt: now(),
        });
        const run = store.put('runs', {
          id: randomUUID(),
          sessionId: session.id,
          projectId: project.id,
          prompt: 'fixture',
          mode: 'edit',
          status: 'completed',
          startedAt: now(),
          endedAt: now(),
          reason: null,
          error: null,
          retryOf: null,
          contextPaths: [],
          attachmentIds: [],
          plan: [],
          usage: null,
          createdAt: now(),
          config: store.config(),
        });
        const tool = store.put('tools', {
          id: `${run.id}:sdk-actor:toolu_example`,
          sessionId: session.id,
          runId: run.id,
          name: 'Bash',
          inputSummary: '{}',
          status: 'succeeded',
          output: 'receipt',
          outputTruncated: true,
          startedAt: now(),
          endedAt: now(),
        });
        files.saveOutput(tool.id, 'preserve me');
        const receipt = join(data, 'tool-output', fingerprint(tool.id));
        const bash = await put(`${receipt}.log`);
        const attachment = await files.upload(
          session.id,
          'note.txt',
          Buffer.from('preserve me').toString('base64'),
        );
        const artifact = await files.publish(run, 'report.md', 'preserve me');
        const sdk = join(data, 'sdk', session.id);
        const transcript = await put(join(sdk, 'projects', `${session.sdkSessionId}.jsonl`));
        await writeFile(
          Buffer.concat([Buffer.from(sdk + '/'), Buffer.from([0xff])]),
          'opaque filename',
        );
        return {
          session,
          tool,
          attachment,
          artifact,
          sdk,
          paths: [
            receipt,
            bash,
            join(data, 'attachments', attachment.id),
            join(data, 'artifacts', artifact.id),
            transcript,
          ],
        };
      }
      const target = await createFiles();
      const other = await createFiles();
      const worktree = await put(join(project.path, 'report.md'));
      const shared = await put(join(data, 'shared', target.session.id));
      const unlisted = await put(join(data, 'tool-output', fingerprint(randomUUID())));
      await symlink(project.path, join(target.sdk, 'outside-worktree'));
      await symlink(other.sdk, join(target.sdk, 'outside-session'));
      // Used/removed attachment records still own their bytes until the session is deleted.
      const removed = await files.upload(
        target.session.id,
        'removed.txt',
        Buffer.from('preserve me').toString('base64'),
      );
      store.update('attachments', removed.id, { removed: true, status: 'used' });
      // Each call starts on a live session and yields to disk I/O before returning bytes.
      const inFlight = [
        assert.rejects(files.attachmentContent(target.attachment.id, target.session.id), {
          code: 'NOT_FOUND',
        }),
        assert.rejects(files.content(target.artifact.id), { code: 'NOT_FOUND' }),
        assert.rejects(files.toolOutput(target.tool.id), { code: 'NOT_FOUND' }),
      ];
      mark(store, target.session.id);
      await Promise.all(inFlight);
      assert.throws(() => store.get('sessions', target.session.id), { code: 'NOT_FOUND' });
      assert.throws(() => files.attachmentFile(target.attachment.id, target.session.id), {
        code: 'NOT_FOUND',
      });
      await assert.rejects(files.content(target.artifact.id), { code: 'NOT_FOUND' });
      await assert.rejects(files.toolOutput(target.tool.id), { code: 'NOT_FOUND' });
      assert.throws(() => files.saveOutput(target.tool.id, 'late output'), { code: 'NOT_FOUND' });
      for (let attempt = 0; attempt < 2; attempt++)
        await files.deleteSessionFiles(target.session.id);
      for (const path of [...target.paths, target.sdk, join(data, 'attachments', removed.id)])
        await absent(path);
      for (const path of [...other.paths, worktree, shared, unlisted])
        assert.equal(await contents(path), 'preserve me');
      for (const name of ['attachments', 'artifacts', 'tool-output', 'sdk'])
        assert.equal((await lstat(join(data, name))).isDirectory(), true);
    } finally {
      store.close();
    }
  },
);

test('validates every manifest ID before deleting any file', linux, async (t) => {
  const { data } = await fixture(t);
  const id = randomUUID();
  const tool = 'historic-tool';
  const receipt = await put(join(data, 'tool-output', fingerprint(tool)));
  const transcript = await put(join(data, 'sdk', id, 'transcript'));
  for (const manifest of [
    { ...empty(), toolIds: [tool, 'tool\n'] },
    { ...empty(), toolIds: [tool], attachmentIds: ['../outside'] },
    { ...empty(), toolIds: [tool], artifactIds: ['-'.repeat(36)] },
  ]) {
    await assert.rejects(
      deleteSessionOwnedFiles(data, id, () => manifest),
      /Invalid session cleanup file ID/,
    );
    assert.equal(await contents(receipt), 'preserve me');
    assert.equal(await contents(transcript), 'preserve me');
  }
  await assert.rejects(
    deleteSessionOwnedFiles(data, `${id}\n`, () => assert.fail('queried invalid session')),
    /Invalid session cleanup ID/,
  );
});

test(
  'rejects linked parent and SDK session directories and retries without touching external files',
  linux,
  async (t) => {
    const { root, data } = await fixture(t);
    const id = randomUUID();
    const external = join(root, 'external');
    const transcript = await put(join(external, id, 'transcript'));
    await mkdir(data);
    await symlink(external, join(data, 'sdk'));
    const clean = (path = data) => deleteSessionOwnedFiles(path, id, empty);
    await assert.rejects(clean(), { code: 'ENOTDIR' });
    assert.equal(await contents(transcript), 'preserve me');
    await unlink(join(data, 'sdk'));
    await mkdir(join(data, 'sdk'));
    await symlink(join(external, id), join(data, 'sdk', id));
    await assert.rejects(clean(), { code: 'ENOTDIR' });
    assert.equal(await contents(transcript), 'preserve me');
    await unlink(join(data, 'sdk', id));
    const privateFile = await put(join(data, 'sdk', id, 'transcript'));
    const alias = join(root, 'alias');
    await symlink(root, alias);
    await assert.rejects(clean(join(alias, 'isolated-data')), { code: 'ENOTDIR' });
    assert.equal(await contents(privateFile), 'preserve me');
    await clean();
    await absent(privateFile);
    assert.equal(await contents(transcript), 'preserve me');
  },
);

test('does not traverse an SDK directory replaced during cleanup', linux, async (t) => {
  const { root, data } = await fixture(t);
  const id = randomUUID();
  const sdk = join(data, 'sdk', id);
  const nested = join(sdk, 'projects');
  const moved = join(root, 'moved');
  const external = join(root, 'external');
  await put(join(nested, 'transcript'));
  const outsideFile = await put(join(external, 'transcript'));
  const probe = await open(nested);
  const prototype = Object.getPrototypeOf(probe) as Pick<FileHandle, 'stat'>;
  const { ino, dev } = await probe.stat({ bigint: true });
  await probe.close();
  const stat = prototype.stat;
  let replaced = false;
  t.mock.method(prototype, 'stat', async function (this: FileHandle) {
    const info = await stat.call(this, { bigint: true });
    assert.ok(info);
    if (!replaced && info.ino === ino && info.dev === dev) {
      replaced = true;
      await rename(nested, moved);
      await symlink(external, nested);
    }
    return info;
  });
  const clean = () => deleteSessionOwnedFiles(data, id, empty);
  await assert.rejects(clean(), /cleanup directory was replaced/);
  assert.equal(replaced, true);
  assert.equal(await contents(outsideFile), 'preserve me');
  assert.equal(await contents(join(moved, 'transcript')), 'preserve me');
  await unlink(nested);
  await rename(moved, nested);
  await clean();
  await absent(sdk);
  assert.equal(await contents(outsideFile), 'preserve me');
});

test(
  'propagates unexpected leaf directory errors and retries after partial cleanup',
  linux,
  async (t) => {
    const { root, data } = await fixture(t);
    const session = randomUUID();
    const artifact = randomUUID();
    const tool = 'historic-tool';
    const receipt = await put(join(data, 'tool-output', fingerprint(tool)));
    const wrong = join(data, 'artifacts', artifact);
    const inside = await put(join(wrong, 'unexpected'));
    const external = await put(join(root, 'external'));
    const clean = () =>
      deleteSessionOwnedFiles(data, session, () => ({
        ...empty(),
        toolIds: [tool],
        artifactIds: [artifact],
      }));
    await assert.rejects(clean(), { code: 'EISDIR' });
    await absent(receipt);
    assert.equal(await contents(inside), 'preserve me');
    await rename(wrong, join(root, 'moved'));
    await symlink(external, wrong);
    await clean();
    await absent(wrong);
    assert.equal(await contents(external), 'preserve me');
    assert.equal(await contents(join(root, 'moved', 'unexpected')), 'preserve me');
  },
);

test(
  'retries directory sync even when the preceding unlink already succeeded',
  linux,
  async (t) => {
    const { data } = await fixture(t);
    const id = randomUUID();
    const tool = 'historic-tool';
    const receipt = await put(join(data, 'tool-output', fingerprint(tool)));
    const probe = await open(dirname(receipt));
    const prototype = Object.getPrototypeOf(probe) as Pick<FileHandle, 'sync'>;
    const { ino, dev } = await probe.stat({ bigint: true });
    await probe.close();
    const sync = prototype.sync;
    let attempts = 0;
    t.mock.method(prototype, 'sync', async function (this: FileHandle) {
      const current = await this.stat({ bigint: true });
      if (current.ino === ino && current.dev === dev && ++attempts === 1)
        throw Object.assign(new Error('fixture fsync failure'), { code: 'EIO' });
      await sync.call(this);
    });
    const clean = () => deleteSessionOwnedFiles(data, id, () => ({ ...empty(), toolIds: [tool] }));
    await assert.rejects(clean(), { code: 'EIO' });
    await absent(receipt);
    await clean();
    assert.equal(attempts, 2);
  },
);

test('retries SDK parent sync after the session directory is already absent', linux, async (t) => {
  const { data } = await fixture(t);
  const id = randomUUID();
  const sdk = join(data, 'sdk');
  const directory = join(sdk, id);
  await put(join(directory, 'transcript'));
  const probe = await open(sdk);
  const prototype = Object.getPrototypeOf(probe) as Pick<FileHandle, 'sync'>;
  const { ino, dev } = await probe.stat({ bigint: true });
  await probe.close();
  const sync = prototype.sync;
  let attempts = 0;
  t.mock.method(prototype, 'sync', async function (this: FileHandle) {
    const current = await this.stat({ bigint: true });
    if (current.ino === ino && current.dev === dev && ++attempts === 1)
      throw Object.assign(new Error('fixture SDK parent fsync failure'), { code: 'EIO' });
    await sync.call(this);
  });
  const clean = () => deleteSessionOwnedFiles(data, id, empty);
  await assert.rejects(clean(), { code: 'EIO' });
  await absent(directory);
  await clean();
  assert.equal(attempts, 2);
});
