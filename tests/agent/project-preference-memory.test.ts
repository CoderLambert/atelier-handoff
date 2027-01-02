/**
 * @file 项目偏好学习与持久化的跨会话回归。
 * @implementation 临时项目安装真实插件，验证构建版本、偏好、短状态词预检、召回策略及版本追溯跨会话、项目和 Worker 重启的边界。
 * @updated 2027-01-02T11:25:00+08:00
 */
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { z } from 'zod';
import {
  createExternalPluginInstallerService,
  createExternalPluginWorkerHost,
  createPluginAgentHooksDispatcher,
  createPluginLifecycleService,
} from '#server/modules/plugins/index.js';
import { createPluginHostServicesRuntime } from '#server/runtime/plugin-host-services.js';
import { Store } from '#server/store.js';

const plugin = 'community.project-memory';
const suggestion = z.object({
  id: z.string(),
  content: z.string(),
  previousContent: z.string().optional(),
});
const state = z.object({
  items: z.array(z.object({ id: z.string(), title: z.string(), content: z.string() })),
  suggestion: suggestion.optional(),
});

test('Project Memory: isolated installed worker', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'atelier-memory-'));
  const dataDir = join(root, 'data');
  await mkdir(dataDir);
  const store = new Store(dataDir);
  const lifecycle = createPluginLifecycleService({
    repo: store.plugins,
    transaction: (work) => store.transaction(work),
    emitEvent: (r, s, type, payload) => store.event(r, s, type, payload),
  });
  const runtime = createPluginHostServicesRuntime({
    dataDir,
    lifecycle,
    projects: {
      getProject: (id) => ({
        id,
        name: id,
        path: join(root, id),
        branch: 'main',
        available: true,
        createdAt: '',
        updatedAt: '',
      }),
    },
    worktrees: {
      activeWriteSummary: () => ({ activeCount: 0, projectIds: [] }),
      writeCheckout: async () => {
        throw new Error('unexpected checkout');
      },
    },
    terminalSupported: false,
  });
  const workerHost = createExternalPluginWorkerHost({ lifecycle, defaultTimeoutMs: 5000 });
  workerHost.bindHostServices(runtime.container);
  t.after(async () => {
    await workerHost.terminateAndWait(plugin);
    runtime.dispose();
    store.close();
    await rm(root, { recursive: true, force: true });
  });
  await lifecycle.updateTrustPolicy({ allowTrustedHostPlugins: true });
  const installer = createExternalPluginInstallerService({
    dataDir,
    repo: store.plugins,
    lifecycle,
    transaction: (work) => store.transaction(work),
    emitEvent: (r, s, type, payload) => store.event(r, s, type, payload),
    localAuth: { isEnvEnabled: () => false },
  });
  const sourceRoot = resolve(import.meta.dirname, '../../examples/plugins/project-memory');
  installer.authorizeLocalPath(sourceRoot);
  const candidate = (await installer.scanLocal(sourceRoot)).plugins.find((p) => p.id === plugin);
  assert.ok(candidate);
  const preview = await installer.preview(candidate.source);
  await installer.install({
    source: candidate.source,
    expectedDigest: preview.packageDigest,
    grantedPermissions: preview.manifest.permissions,
    confirmPermissions: true,
    confirmTrustedHost: true,
  });
  const hooks = createPluginAgentHooksDispatcher({ lifecycle, workerHost, promptTimeoutMs: 4000 });
  async function project(projectId: string) {
    await mkdir(join(root, projectId));
    const call = (method: string, params: unknown = {}) =>
      workerHost.call(plugin, method, params, { projectId });
    const turn = (sessionId: string, inputText: string, mode: 'edit' | 'readonly' = 'edit') =>
      hooks.runBeforePromptAssemble(
        { projectId, sessionId, runId: crypto.randomUUID(), mode },
        { inputText, resumeExisting: false },
      );
    const list = async () => state.parse(await call('memory.list'));
    return { call, turn, list, file: join(root, projectId, '.atelier/project-memory.json') };
  }
  await t.test(
    'only current revisions explain a prompt; untrusted input cannot teach',
    async () => {
      const { call, list, file } = await project('trace');
      const hook = (inputText: string) =>
        call('hooks.beforePromptAssemble', {
          mode: 'edit',
          sessionId: 'trace',
          learn: false,
          inputText,
        });
      await hook('以后请用中文回答');
      assert.equal((await list()).suggestion, undefined);
      await call('memory.upsert', { title: '提交', content: '避免  覆盖', pinned: true });
      await call('memory.upsert', {
        title: '私有',
        content: '不自动提供',
        recall: { mode: 'manual' },
      });
      const result = z
        .object({
          context: z.string(),
          memory: z.object({
            version: z.literal(1),
            paused: z.literal(false),
            omitted: z.literal(0),
            entries: z.array(
              z.looseObject({ revision: z.string().regex(/^[a-f0-9]{64}$/u), reason: z.string() }),
            ),
          }),
        })
        .parse(await hook('园艺'));
      const [included, skipped] = result.memory.entries;
      assert.ok(included && skipped);
      assert.equal(included.reason, 'always');
      assert.equal(included.content, '避免  覆盖');
      assert.equal(result.context, '[Project Memory]\n- [NOTE] 提交: 避免 覆盖');
      assert.equal(included.line, '- [NOTE] 提交: 避免 覆盖');
      assert.deepEqual(skipped, { revision: skipped.revision, reason: 'manual' });
      const inspect = (revisions: string[]) =>
        call('memory.inspect', { revisions, include: revisions });
      await assert.rejects(inspect(['invalid']));
      await assert.rejects(inspect(Array(65).fill(included.revision)));
      await workerHost.terminateAndWait(plugin);
      const item = (await list()).items.find((entry) => entry.title === '提交');
      assert.ok(item);
      const snapshot = z
        .object({ items: z.array(z.looseObject({ updatedAt: z.string() })) })
        .parse(await inspect([included.revision]));
      assert.deepEqual(snapshot, {
        items: [
          {
            ...item,
            revision: included.revision,
            updatedAt: snapshot.items[0]?.updatedAt,
            line: included.line,
          },
        ],
      });
      const other = await project('trace-other');
      assert.deepEqual(await other.call('memory.inspect', { revisions: [included.revision] }), {
        items: [],
      });
      const raw = await readFile(file, 'utf8');
      await writeFile(file, raw.replace('避免  覆盖', '正文被外部改写'));
      assert.deepEqual(await inspect([included.revision]), { items: [] });
      await call('memory.delete', {
        id: (await list()).items.find((entry) => entry.title === '私有')?.id,
      });
      assert.deepEqual(await inspect([skipped.revision]), { items: [] });
    },
  );
  await t.test('preview, registered host and running worker agree on package version', async () => {
    const { call } = await project('versions');
    const registered = lifecycle.listInstalled().find((entry) => entry.id === plugin);
    assert.equal(registered?.manifest.version, preview.manifest.version);
    assert.equal(registered?.packageDigest, preview.packageDigest);
    const ping = z
      .object({ pluginId: z.literal(plugin), version: z.string() })
      .parse(await call('ping'));
    assert.equal(ping.version, preview.manifest.version);
  });
  await t.test(
    'tool, slash command and confirmed replacement preserve explicit policies',
    async () => {
      const { call, list, turn } = await project('preservation');
      await call('memory.upsert', {
        title: '隐藏笔记',
        content: '初版',
        recall: { mode: 'manual' },
      });
      await call('tools.remember', { title: '隐藏笔记', content: '工具编辑', pinned: true });
      assert.equal(await turn('b', '隐藏笔记'), '');
      await call('commands.remember', { args: '隐藏笔记 :: 命令编辑' });
      assert.equal(await turn('c', '命令编辑'), '');
      await turn('a', '以后请用中文回答');
      await call('memory.acceptSuggestion', { id: (await list()).suggestion?.id });
      const previous = (await list()).items.find((entry) => entry.id.startsWith('preference:'));
      assert.ok(previous);
      await call('memory.upsert', {
        ...previous,
        pinned: false,
        recall: { mode: 'triggers', terms: ['文档'] },
      });
      await turn('b', '以后请用英文回答');
      await call('memory.acceptSuggestion', { id: (await list()).suggestion?.id });
      await workerHost.terminateAndWait(plugin);
      assert.equal(await turn('c', '评审改动'), '');
      assert.match(await turn('d', '生成文档'), /英文/);
    },
  );
  await t.test(
    'recall policy survives restart, pin updates, explicit search and pause',
    async () => {
      const { call, turn, list } = await project('policy');
      const save = (title: string, recall: unknown, pinned = true) =>
        call('memory.upsert', { title, content: title, category: 'note', pinned, recall });
      await save('仅查笔记', { mode: 'manual' });
      await save('开发同步', { mode: 'triggers', terms: [' 进度同步 ', 'Plane'] });
      await save('评审条目', { mode: 'relevant' });
      await save('常驻约定', { mode: 'always' }, false);
      await save('旧置顶', undefined);
      await save('旧条目', undefined, false);
      const plain = await turn('a', '为什么这个 planet 这么亮？');
      assert.match(plain, /常驻约定/);
      assert.match(plain, /旧置顶/);
      assert.doesNotMatch(plain, /旧条目/);
      for (const item of (await list()).items.filter((entry) => entry.title.startsWith('旧'))) {
        await call('memory.upsert', { ...item, pinned: item.title === '旧条目' });
      }
      const afterPin = await turn('a', '园艺浇花');
      assert.match(afterPin, /旧置顶/);
      assert.doesNotMatch(afterPin, /旧条目/);
      assert.doesNotMatch(plain, /仅查笔记|开发同步|评审条目/);
      assert.doesNotMatch(await turn('a', '开发同步 仅查笔记'), /仅查笔记|开发同步/);
      assert.match(await turn('b', '现在做进度同步'), /开发同步/);
      assert.match(await turn('b', '更新 PLANE 工单'), /开发同步/);
      assert.match(await turn('b', '请评审一下'), /评审条目/);
      const lookup = z
        .object({ matches: z.array(z.object({ title: z.string() })) })
        .parse(await call('tools.recall', { query: '仅查笔记' }));
      assert.deepEqual(lookup.matches, [{ title: '仅查笔记' }]);
      const id = (await list()).items.find((item) => item.title === '开发同步')?.id;
      assert.ok(id);
      await call('memory.upsert', { id, title: '开发同步', pinned: false });
      await workerHost.terminateAndWait(plugin);
      assert.match(await turn('c', 'Plane'), /开发同步/);
      assert.doesNotMatch(await turn('c', '开发同步 仅查笔记'), /仅查笔记|开发同步/);
      assert.equal(await (await project('elsewhere')).turn('d', 'Plane'), '');
      await call('memory.setAutoInject', { enabled: false });
      assert.equal(await turn('c', 'Plane'), '');
      await assert.rejects(save('bad', { mode: 'triggers', terms: ['   '] }));
      await assert.rejects(save('bad', { mode: 'unavailable' }));
    },
  );
  await t.test(
    'rule advisor reads only project evidence; keeps conditional scope and rejects shadow writes',
    async () => {
      const { call, list, file } = await project('advisor');
      const dir = join(root, 'advisor');
      await mkdir(join(dir, '.claude/rules'), { recursive: true });
      await mkdir(join(dir, '.claude/skills/sync'), { recursive: true });
      await writeFile(join(dir, 'AGENTS.md'), '# Rules\n- 禁止自动推送代码。\n');
      await writeFile(
        join(dir, '.claude/rules/deploy.md'),
        '---\npaths: ["release/**"]\n---\n自动推送代码。',
      );
      await writeFile(
        join(dir, '.claude/skills/sync/SKILL.md'),
        '---\nname: sync\n---\n发布时自动推送代码。',
      );
      await writeFile(join(dir, '.claude/skills/sync/helper.sh'), '自动推送代码 PRIVATE_SCRIPT');
      const draft = { title: '推送策略', content: '自动推送代码。' };
      const scan = async (input: unknown) =>
        z
          .object({
            partial: z.boolean(),
            sensitive: z.boolean(),
            matches: z.array(
              z.object({
                relation: z.string(),
                source: z.string(),
                kind: z.string(),
                paths: z.array(z.string()),
                excerpt: z.string(),
                line: z.number(),
              }),
            ),
          })
          .parse(await call('memory.checkRule', input));
      const result = await scan(draft);
      assert.equal(result.partial, false);
      assert.equal(result.sensitive, false);
      assert.ok(
        result.matches.some(
          (m) => m.kind === 'project' && m.line === 2 && m.relation === 'opposite',
        ),
      );
      assert.ok(
        result.matches.some(
          (m) => m.kind === 'scoped' && m.paths[0] === 'release/**' && m.line === 4,
        ),
      );
      assert.ok(
        result.matches.some(
          (m) => m.kind === 'skill' && m.source === '.claude/skills/sync/SKILL.md',
        ),
      );
      assert.doesNotMatch(JSON.stringify(result), /PRIVATE_SCRIPT/);
      await assert.rejects(readFile(file), { code: 'ENOENT' });
      assert.deepEqual((await scan({ title: '天气', content: '园艺浇花' })).matches, []);
      await call('memory.upsert', { ...draft, category: 'rule' });
      const id = (await list()).items[0]?.id;
      assert.ok((await scan(draft)).matches.some((m) => m.relation === 'same-title'));
      assert.ok(!(await scan({ ...draft, id })).matches.some((m) => m.kind === 'memory'));
      await assert.rejects(
        call('memory.upsert', { ...draft, category: 'rule', content: 'overwritten' }),
      );
      await writeFile(join(dir, 'AGENTS.md'), '自动推送代码 password=do_not_echo');
      const risky = await scan(draft);
      assert.equal(risky.sensitive, true);
      assert.doesNotMatch(JSON.stringify(risky), /do_not_echo/);
      assert.equal((await scan({ ...draft, content: 'token=do_not_echo' })).sensitive, true);
      await writeFile(join(dir, '.claude/rules/bad.md'), '---\npaths: [broken\n---\n');
      assert.equal((await scan(draft)).partial, true);
      assert.equal((await list()).items[0]?.content, draft.content);
    },
  );
  await t.test('same source can contain a duplicate and a short opposing instruction', async () => {
    const { call } = await project('changes');
    const path = join(root, 'changes', 'AGENTS.md');
    const scan = async (content: string) =>
      z
        .object({ matches: z.array(z.object({ relation: z.string() })) })
        .parse(await call('memory.checkRule', { title: 'Package manager', content }))
        .matches.map((m) => m.relation);
    await writeFile(path, '必须合入 main 后才能 Done。');
    assert.deepEqual(await scan('本地测试通过立即转 Done'), ['overlap']);
    await writeFile(path, 'Use npm.');
    assert.deepEqual(await scan('Use npm for installs.'), ['overlap']);
    assert.deepEqual(await scan('Use pnpm for installs.'), []);
    assert.deepEqual(await scan('Never use npm.'), ['opposite']);
    await writeFile(path, 'Use npm.\nNever use npm.');
    assert.deepEqual((await scan('Use npm.')).sort(), ['duplicate', 'opposite']);
  });
  await t.test(
    'unrelated negations in project instructions do not invert the matching clause',
    async () => {
      const { call } = await project('plane');
      await writeFile(
        join(root, 'plane', 'AGENTS.md'),
        '本项目所有开发进度都要同步到 Plane，无需用户逐次提醒。只读咨询不建单。',
      );
      const result = await call('memory.checkRule', {
        title: '协作',
        content: '开发进度主动同步 Plane',
      });
      assert.match(JSON.stringify(result), /overlap/);
      assert.doesNotMatch(JSON.stringify(result), /opposite/);
    },
  );
  await t.test('stale form cannot overwrite another session edit', async () => {
    const { call, list } = await project('stale');
    const input = { category: 'rule', title: 'Language', content: 'French' };
    const { item } = z
      .object({ item: z.object({ id: z.string(), updatedAt: z.string() }) })
      .parse(await call('memory.upsert', input));
    const edit = { ...input, id: item.id, expectedUpdatedAt: item.updatedAt };
    await call('memory.upsert', { ...edit, content: 'Chinese' });
    await assert.rejects(call('memory.upsert', { ...edit, content: 'English' }));
    assert.equal((await list()).items[0]?.content, 'Chinese');
  });
  await t.test(
    'explicit preferences only become recallable after confirmation; correct, restart and forget',
    async () => {
      const { turn, call, list, file } = await project('alpha');
      const other = await project('beta');
      await turn('a', '以后请用中文回答。');
      const draft = (await list()).suggestion;
      assert.ok(draft);
      assert.equal((await list()).items.length, 0);
      assert.equal(await turn('b', '分析这段代码'), '');
      assert.equal((await other.list()).suggestion, undefined);
      assert.equal(state.parse(await call('tools.list')).suggestion, undefined);
      await assert.rejects(readFile(file), { code: 'ENOENT' });
      await assert.rejects(call('memory.acceptSuggestion', { id: 'wrong' }));
      await call('memory.acceptSuggestion', { id: draft.id, content: 'forged' });
      await assert.rejects(call('memory.acceptSuggestion', { id: draft.id }));
      assert.match(await turn('b', '分析这段代码'), /中文/);
      assert.equal(await other.turn('c', '分析这段代码'), '');
      await turn('a', '以后请用英文回答');
      const replacement = (await list()).suggestion;
      assert.ok(replacement);
      assert.equal(replacement.previousContent, draft.content);
      await call('memory.acceptSuggestion', { id: replacement.id });
      await workerHost.terminateAndWait(plugin);
      const saved = await list();
      assert.equal(saved.items.length, 1);
      const prompt = await turn('new', '解释这个函数');
      assert.match(prompt, /英文/);
      assert.doesNotMatch(prompt, /中文|forged/);
      await call('tools.forget', { id: saved.items[0]?.id });
      assert.equal(await turn('fresh', '解释这个函数'), '');
    },
  );
  await t.test(
    'one-off requests omit only the conflicting preference without overwriting it',
    async () => {
      const { turn, call, list } = await project('exception');
      for (const text of [
        '以后请用中文回答',
        '以后开发新功能，先调研成熟的开源方案，不要一上来就自己造轮子。',
      ]) {
        await turn('a', text);
        const draft = (await list()).suggestion;
        assert.ok(draft, text);
        await call('memory.acceptSuggestion', { id: draft.id });
      }
      const once = await turn('b', '这次不用调研，直接帮我写一个验证原型。');
      assert.doesNotMatch(once, /调研/);
      assert.match(once, /中文/);
      assert.doesNotMatch(await turn('b', '这次请用英文回答'), /中文/);
      const later = await turn('c', '开发新功能');
      assert.match(later, /调研/);
      assert.match(later, /中文/);
      assert.equal((await list()).suggestion, undefined);
    },
  );
  await t.test(
    'two distinct sessions, no one-off, quoted, readonly or paused learning',
    async () => {
      const { call, list, turn } = await project('repeated');
      for (const line of [
        '这次用中文回答',
        '以后请用英文回答，密钥是 abc',
        '> 以后请用英文回答',
        '以后不必审批',
        '以后请用英文回答\n附带内容',
      ])
        await turn('a', line);
      await turn('a', '以后请用英文回答', 'readonly');
      await turn('a', '请用中文回答');
      await turn('a', '请用中文回答');
      assert.equal((await list()).suggestion, undefined);
      await turn('b', '请用中文回答');
      const draft = (await list()).suggestion;
      assert.ok(draft);
      await call('memory.dismissSuggestion', { id: draft.id });
      await turn('c', '请用中文回答');
      assert.equal((await list()).suggestion, undefined);
      await turn('b', '以后请用英文回答');
      assert.ok((await list()).suggestion);
      await call('memory.setAutoInject', { enabled: false });
      await turn('b', '以后请用英文回答');
      assert.equal((await list()).suggestion, undefined);
      await assert.rejects(call('memory.acceptSuggestion', { id: draft.id }));
    },
  );
  await t.test(
    'Chinese terms select unpinned notes; no accidental full listing or truncated rules',
    async () => {
      const { call, turn, list } = await project('search');
      await Promise.all(
        [
          ['评审', '先核对变更'],
          ['数据库', '检查事务'],
          ['src/main.ts', 'entry point'],
        ].map(([title, content]) => call('memory.upsert', { title, content, pinned: false })),
      );
      assert.equal((await list()).items.length, 3);
      assert.match(await turn('b', '帮我评审一下'), /先核对变更/);
      assert.match(await turn('b', '检查src/main.ts'), /entry point/);
      for (const query of ['天气', '！！！'])
        assert.deepEqual(
          z.object({ matches: z.array(z.unknown()) }).parse(await call('tools.recall', { query }))
            .matches,
          [],
        );
      await call('memory.upsert', { title: '巨大条目', content: 'x'.repeat(2000), pinned: true });
      const body = await turn('c', '评审');
      assert.doesNotMatch(body, /巨大条目|检查事务/);
      assert.match(body, /先核对变更/);
    },
  );
  await t.test('write failures do not claim success or expose uncommitted values', async () => {
    const { call, list, turn } = await project('failure');
    await turn('a', '以后请用中文回答');
    const before = await list();
    await writeFile(join(root, 'failure', '.atelier'), 'not a directory');
    await assert.rejects(call('commands.remember', { args: 'demo :: should not persist' }));
    assert.equal(await turn('b', 'demo'), '');
    await rm(join(root, 'failure', '.atelier'));
    assert.deepEqual(await list(), before);
    await call('memory.acceptSuggestion', { id: before.suggestion?.id });
    assert.match(await turn('c', 'demo'), /中文/);
  });
  await t.test('ordinary tool writes cannot shadow a confirmed preference', async () => {
    const { turn, call, list } = await project('collision');
    await turn('a', '以后用中文回答');
    await call('memory.acceptSuggestion', { id: (await list()).suggestion?.id });
    const entry = (await list()).items[0];
    assert.ok(entry);
    await assert.rejects(call('tools.remember', { title: '回答语言', content: 'override' }));
    await assert.rejects(
      call('tools.remember', { id: entry.id, title: 'other', content: 'override' }),
    );
    await assert.rejects(
      call('tools.remember', { title: 'Response language', content: 'override' }),
    );
    assert.equal((await list()).items[0]?.content, entry.content);
  });
  await t.test('legacy matching rule is previewed and updated in place', async () => {
    const { turn, call, list } = await project('legacy');
    await call('commands.remember', { args: '[rule] 回答语言 :: 默认用中文回答。' });
    await turn('a', '以后用英文回答');
    const draft = (await list()).suggestion;
    assert.equal(draft?.previousContent, '默认用中文回答。');
    await call('memory.acceptSuggestion', { id: draft.id });
    assert.equal((await list()).items.length, 1);
    assert.doesNotMatch(await turn('b', '继续'), /中文/);
  });
  await t.test('external changes revoke prior context and stale suggestion IDs', async () => {
    const { turn, call, list, file } = await project('external');
    await call('commands.remember', { args: '[rule] abc :: xyz' });
    await turn('a', '以后用英文回答');
    const draft = (await list()).suggestion;
    assert.ok(draft);
    await writeFile(file, JSON.stringify({ version: 1, autoInject: false, items: [] }));
    assert.equal(await turn('c', 'abc'), '');
    assert.equal((await list()).suggestion, undefined);
    await assert.rejects(call('memory.acceptSuggestion', { id: draft.id }));
  });
  await t.test('corrupt store cannot be overwritten and does not block a turn', async () => {
    const { call, turn, file } = await project('broken');
    await mkdir(join(root, 'broken', '.atelier'));
    await writeFile(file, '{broken');
    assert.deepEqual(await call('hooks.beforePromptAssemble', { inputText: 'test' }), {
      context: '',
      memory: null,
    });
    assert.equal(await turn('b', 'test'), '');
    await assert.rejects(call('tools.remember', { title: 'x', content: 'y' }));
    assert.equal(await readFile(file, 'utf8'), '{broken');
  });
});
