/**
 * @file 验证项目子代理从 HTTP 人工确认到安全新建和重载的边界。
 * @implementation 用真实请求守卫与隔离目录验证票据、个人配置别名、受限配置和写后回执；在同步后模拟匿名暂存被改写及目标抢占，核对其他写者的文件不受影响。
 * @updated 2027-01-01T00:34:00+08:00
 */
import assert from 'node:assert/strict';
import {
  chmod,
  mkdir,
  mkdtemp,
  open,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  symlink,
  writeFile,
  type FileHandle,
} from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createSubagentCreationService } from '#server/modules/subagents/creation/service.js';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { z } from 'zod';
import { createAgentRoutes } from '#server/http/agents/routes.js';
import { createRequestHandler } from '#server/http/request-handler.js';
import { draftPreviewSchema } from '#shared/subagents/draft.js';

const linux = { skip: process.platform !== 'linux' };
const input = {
  scope: 'project',
  file: 'role.md',
  draft: { kind: 'fields', name: 'reviewer', description: '审查', instructions: '只读核对。' },
};
const manual = (extra: string) => ({
  ...input,
  draft: {
    kind: 'markdown',
    markdown: `---\nname: reviewer\ndescription: review\n${extra}\n---\n正文`,
  },
});
const ticket = draftPreviewSchema.extend({ confirmationId: z.string().min(20) });

async function fixture(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'atelier-creation-'));
  const personal = join(root, 'personal');
  const project = join(root, 'project');
  const local = join(project, '.claude', 'agents');
  const target = join(local, input.file);
  const old = process.env.ATELIER_USER_CLAUDE_AGENTS_DIR;
  process.env.ATELIER_USER_CLAUDE_AGENTS_DIR = personal;
  t.after(async () => {
    if (old === undefined) delete process.env.ATELIER_USER_CLAUDE_AGENTS_DIR;
    else process.env.ATELIER_USER_CLAUDE_AGENTS_DIR = old;
    await rm(root, { recursive: true, force: true });
  });
  await mkdir(project);
  await mkdir(personal);
  return { root, project, local, target, personal };
}

async function http(t: TestContext) {
  const dirs = await fixture(t);
  const roots = new Map([
    ['a', dirs.project],
    ['b', dirs.project],
  ]);
  const unused = (): never => {
    throw new Error('unexpected Profile mutation');
  };
  const routes = createAgentRoutes(
    {
      list: () => [],
      create: unused,
      update: unused,
      archive: unused,
      duplicate: unused,
      card: unused,
    },
    (id) => roots.get(id) ?? null,
  );
  const server = createServer(
    createRequestHandler({
      root: dirs.root,
      csrfToken: 'local',
      desktopPairing: 'window',
      isShuttingDown: () => false,
      routes: [routes],
    }),
  );
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const post = (path: string, body: unknown, project = 'a', token = 'local') =>
    fetch(`http://127.0.0.1:${address.port}/api/projects/${project}/subagents/${path}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-atelier-token': token,
        'x-atelier-desktop-pairing': 'window',
      },
      body: JSON.stringify(body),
    });
  async function confirm(raw: unknown = input) {
    const res = await post('preview?mode=edit', raw);
    assert.equal(res.status, 200);
    const { confirmationId, digest } = ticket.parse(await res.json());
    return { input: raw, digest, confirmationId, confirmed: true };
  }
  const apply = (body: unknown, project = 'a') => post('apply?mode=edit', body, project);
  return { ...dirs, roots, post, confirm, apply };
}

test(
  'only a paired, CSRF-checked explicit edit confirmation can publish once; reload verifies bytes',
  linux,
  async (t) => {
    const { post, apply, project, local, target } = await http(t);
    for (const [path, request] of [
      ['preview', input],
      ['preview?mode=edit', { ...input, scope: 'user' }],
    ] as const) {
      const response = await post(path, request);
      assert.equal(response.status, 200);
      draftPreviewSchema.parse(await response.json());
    }
    const response = await post('preview?mode=edit', input);
    assert.equal(response.status, 200);
    const { confirmationId, digest, markdown } = ticket.parse(await response.json());
    const request = { input, digest, confirmationId, confirmed: true };
    assert.equal((await post('apply?mode=edit', request, 'a', 'wrong')).status, 403);
    for (const path of ['apply', 'apply?mode=readonly', 'apply?mode=edit&mode=edit'])
      assert.equal((await post(path, request)).ok, false);
    for (const patch of [{ confirmed: false }, { confirmed: undefined }, { root: project }])
      assert.equal((await apply({ ...request, ...patch })).status, 400);
    assert.deepEqual(await readdir(project), []);
    const results = await Promise.all([apply(request), apply(request)]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
    assert.deepEqual(await results.find((r) => r.ok)?.json(), {
      saved: true,
      target: '.claude/agents/role.md',
      reloaded: true,
    });
    assert.equal(await readFile(target, 'utf8'), markdown);
    assert.equal((await stat(target)).mode & 0o777, 0o600);
    assert.deepEqual(await readdir(local), [input.file]);
    await rm(target);
    assert.equal((await apply(request)).status, 409);
  },
);

test(
  'no personal write or confirmation for unverified, inherited or executable configuration',
  linux,
  async (t) => {
    const { post, apply, confirm, project, personal } = await http(t);
    for (const extra of [
      'hooks: {}',
      'permissionMode: bypassPermissions',
      'mcpServers: {}',
      'skills: []',
      'future: true',
      'model: fast',
      'maxTurns: 101',
      'disallowedTools: []',
    ]) {
      const request = manual(`tools: Read\n${extra}`);
      const response = await post('preview?mode=edit', request);
      const result = draftPreviewSchema.parse(await response.json());
      assert.equal(result.markdown, request.draft.markdown);
      assert.equal(
        (await apply({ ...(await confirm()), input: request, digest: result.digest })).ok,
        false,
      );
    }
    for (const tools of [
      '',
      'tools: []',
      'tools: Read, Bash',
      'tools: Edit',
      'tools: mcp__other__tool',
      'tools: Read(*)',
    ]) {
      draftPreviewSchema.parse(await (await post('preview?mode=edit', manual(tools))).json());
    }
    assert.equal(
      (await apply({ ...(await confirm()), input: { ...input, scope: 'user' } })).ok,
      false,
    );
    assert.deepEqual(await readdir(personal), []);
    assert.deepEqual(await readdir(project), []);
  },
);

test(
  'ticket binds the full input, current project, root inode and version, including equivalent rendered drafts',
  linux,
  async (t) => {
    const { confirm, apply, post, roots, project, root, personal } = await http(t);
    const proposal = ticket.parse(await (await post('preview?mode=edit', input)).json());
    for (const patch of [
      { input: { ...input, file: 'changed.md' } },
      { input: { ...input, draft: { ...input.draft, description: ' 审查 ' } } },
      { input: { ...input, draft: { kind: 'markdown', markdown: proposal.markdown } } },
      { digest: '0'.repeat(64) },
    ]) {
      const body = await confirm();
      assert.equal((await apply({ ...body, ...patch })).status, 409);
      assert.equal((await apply(body)).status, 409);
    }
    assert.equal((await apply(await confirm(), 'b')).status, 409);
    const beforeUnsafe = await confirm();
    await post('preview?mode=edit', manual('hooks: {}\ntools: Read'));
    assert.equal((await apply(beforeUnsafe)).status, 409);
    const superseded = await confirm();
    const moved = await confirm();
    assert.equal((await apply(superseded)).status, 409);
    roots.set('a', personal);
    assert.equal((await apply(moved)).status, 409);
    roots.set('a', project);
    const replaced = await confirm();
    await rename(project, join(root, 'old'));
    await mkdir(project);
    assert.equal((await apply(replaced)).status, 409);
    assert.deepEqual(await readdir(project), []);
    assert.deepEqual(await readdir(personal), []);
  },
);

test(
  'personal directory as project, writable-by-others roots and symlink swaps cannot obtain a write',
  linux,
  async (t) => {
    const { project, personal, roots, post, confirm, apply } = await http(t);
    roots.set('a', personal);
    draftPreviewSchema.parse(await (await post('preview?mode=edit', input)).json());
    roots.set('a', project);
    await chmod(project, 0o777);
    draftPreviewSchema.parse(await (await post('preview?mode=edit', input)).json());
    await chmod(project, 0o700);
    const body = await confirm();
    await symlink(personal, join(project, '.claude'));
    assert.equal((await apply(body)).status, 409);
    assert.deepEqual(await readdir(personal), []);
  },
);

test('a config alias introduced after preview blocks creation before mkdir', linux, async (t) => {
  const { project, root, confirm, apply, post } = await http(t);
  const body = await confirm();
  const alias = join(root, 'config');
  await symlink(join(project, '.claude'), alias);
  const old = process.env.CLAUDE_CONFIG_DIR;
  t.after(() => {
    if (old === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = old;
  });
  process.env.CLAUDE_CONFIG_DIR = alias;
  assert.equal((await apply(body)).status, 409);
  assert.deepEqual(await readdir(project), []);
  const response = await post('preview?mode=edit', input);
  assert.equal(response.status, 200);
  draftPreviewSchema.parse(await response.json());
});

test(
  'same-name additions, directory replacement and full scans block creation',
  linux,
  async (t) => {
    const { local, confirm, apply, personal, target, root, post } = await http(t);
    await mkdir(local, { recursive: true });
    const body = await confirm();
    await writeFile(join(personal, 'other.md'), manual('tools: Read').draft.markdown);
    assert.equal((await apply(body)).status, 409);
    await rm(join(personal, 'other.md'));
    const replaced = await confirm();
    await rename(local, join(root, 'old'));
    await mkdir(local);
    assert.equal((await apply(replaced)).status, 409);
    assert.deepEqual(await readdir(local), []);
    for (let i = 0; i < 64; i++) await writeFile(join(local, `note-${i}.md`), 'note');
    assert.equal((await post('preview?mode=edit', input)).status, 409);
    await assert.rejects(readFile(target), { code: 'ENOENT' });
  },
);

for (const race of ['target', 'parent', 'temp', 'failed-write', 'same-name']) {
  test(
    `publication race: ${race} cannot overwrite or clean up another writer's file`,
    linux,
    async (t) => {
      const { root, personal, local, target, project, confirm, apply } = await http(t);
      const body = await confirm();
      const probe = await open(project);
      const prototype = Object.getPrototypeOf(probe) as Pick<FileHandle, 'sync'>;
      await probe.close();
      const sync = prototype.sync;
      const otherTemp = '.atelier-00000000-0000-4000-8000-000000000000.tmp';
      let stagedLinks: number | undefined;
      let changed = false;
      t.mock.method(prototype, 'sync', async function (this: FileHandle) {
        await sync.call(this);
        if (race === 'target') await writeFile(target, 'other', { flag: 'wx' });
        if (race === 'same-name')
          await writeFile(join(local, 'other.md'), manual('tools: Read').draft.markdown);
        if (race === 'parent') {
          await rename(local, join(root, 'moved'));
          await symlink(personal, local);
        }
        if (race === 'temp') {
          stagedLinks = (await this.stat()).nlink;
          await writeFile(join(local, otherTemp), 'other', { flag: 'wx' });
          // O_TMPFILE has no name to swap. Reopen the inode and change bytes without resizing it.
          await writeFile(`/proc/self/fd/${this.fd}`, 'other', { flag: 'r+' });
        }
        changed = true;
        if (race === 'failed-write') throw new Error('disk failure');
      });
      const response = await apply(body);
      assert.equal(changed, true);
      assert.equal(response.status, 409);
      assert.doesNotMatch(await response.text(), /atelier-creation-|disk failure/);
      assert.deepEqual(await readdir(personal), []);
      if (race === 'parent') assert.deepEqual(await readdir(join(root, 'moved')), []);
      const entries = await readdir(local);
      if (race === 'same-name') assert.deepEqual(entries, ['other.md']);
      else if (race === 'temp' || race === 'target') {
        if (race === 'temp') assert.equal(stagedLinks, 0);
        const preserved = race === 'temp' ? otherTemp : input.file;
        assert.deepEqual(entries, [preserved]);
        assert.equal(await readFile(join(local, preserved), 'utf8'), 'other');
      } else assert.deepEqual(entries, []);
    },
  );
}

const context = { projectId: 'a', mode: 'edit' } as const;
test('ticket capacity, cancellation and expiry are enforced on the server', linux, async (t) => {
  const { project } = await fixture(t);
  let time = 0;
  const service = createSubagentCreationService({
    resolveProjectRoot: () => project,
    listProfiles: () => [],
    now: () => time,
  });
  const { confirmationId, digest } = ticket.parse(await service.preview(input, context));
  const body = { input, digest, confirmationId, confirmed: true };
  for (let i = 0; i < 128; i++) await service.preview({ ...input, file: `role-${i}.md` }, context);
  await assert.rejects(service.apply(body, context), { code: 'SUBAGENT_CONFIRMATION_INVALID' });
  const cancelled = ticket.parse(await service.preview(input, context));
  await assert.rejects(
    service.apply(
      { ...body, confirmationId: cancelled.confirmationId },
      { ...context, signal: AbortSignal.abort() },
    ),
    { code: 'SUBAGENT_CONFIRMATION_INVALID' },
  );
  const last = ticket.parse(await service.preview(input, context));
  time += 300_000;
  await assert.rejects(service.apply({ ...body, confirmationId: last.confirmationId }, context), {
    code: 'SUBAGENT_CONFIRMATION_INVALID',
  });
  assert.deepEqual(await readdir(project), []);
});

test(
  'successful publication is final even if catalog reload fails; safe Markdown remains byte-identical',
  linux,
  async (t) => {
    const { project, target } = await fixture(t);
    const service = createSubagentCreationService({
      resolveProjectRoot: () => project,
      listProfiles() {
        if (existsSync(target)) throw new Error('reload failed');
        return [];
      },
    });
    const request = manual('tools: Read, Grep\n# keep me\nmodel: inherit\nmaxTurns: 3');
    request.draft.markdown = `\uFEFF${request.draft.markdown.replaceAll('\n', '\r\n')}`;
    const { confirmationId, digest } = ticket.parse(await service.preview(request, context));
    const body = { input: request, digest, confirmationId, confirmed: true };
    assert.deepEqual(await service.apply(body, context), {
      saved: true,
      target: '.claude/agents/role.md',
      reloaded: false,
    });
    assert.equal(await readFile(target, 'utf8'), request.draft.markdown);
    await rm(target);
    await assert.rejects(service.apply(body, context), { code: 'SUBAGENT_CONFIRMATION_INVALID' });
  },
);
