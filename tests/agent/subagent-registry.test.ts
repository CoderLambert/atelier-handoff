/**
 * @file 校验动态子代理目录的原生兼容、同名消歧与权限预览。
 * @implementation 通过真实临时文件和 Profile 卡片验证来源优先级、版本与只读规则。
 * @updated 2027-01-02T11:25:00+08:00
 */
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import type { AgentCard } from '#shared/agents.js';
import { listSubagents, previewTools } from '#server/modules/subagents/index.js';
import { parseNativeAgent } from '#server/modules/subagents/native.js';

async function fixture(t: TestContext) {
  const projectRoot = await mkdtemp(join(tmpdir(), 'subagent-reg-'));
  t.after(() => rm(projectRoot, { recursive: true, force: true }));
  const workingDirectory = join(projectRoot, 'pkg');
  const userAgentsDir = join(projectRoot, 'user');
  const near = join(workingDirectory, '.claude', 'agents');
  const far = join(projectRoot, '.claude', 'agents');
  for (const dir of [near, far, userAgentsDir]) await mkdir(dir, { recursive: true });
  const profiles: AgentCard[] = [];
  const list = () =>
    listSubagents({
      projectId: 'p',
      projectRoot,
      workingDirectory,
      userAgentsDir,
      profiles,
      mode: 'readonly',
    });
  return { near, far, userAgentsDir, profiles, list };
}
const md = (name: string, extra = '') =>
  `---\nname: ${name}\ndescription: 禁止自动委派\n${extra}\n---\nprivate`;
test('native tool specifier commas never create independent grants', () => {
  const parsed = parseNativeAgent(md('reader', 'tools: "Read, Bash(echo a, Write, b), Grep"'));
  assert.deepEqual(previewTools({ mode: 'edit', tools: parsed?.tools }).tools, ['Read', 'Grep']);
});

test('MCP wildcard denial covers rewritten tools', () => {
  assert.deepEqual(
    previewTools({
      mode: 'readonly',
      tools: ['Read', 'WebFetch'],
      disallowedTools: ['mcp__atelier__*'],
    }).tools,
    ['Read'],
  );
});

test('missing registered project root is not a complete personal-only catalog', async (t) => {
  const f = await fixture(t);
  const result = await listSubagents({
    projectId: 'p',
    projectRoot: join(f.far, 'missing'),
    userAgentsDir: f.userAgentsDir,
    profiles: [],
    mode: 'readonly',
  });
  assert.equal(result.complete, false);
  assert.ok(result.issues.some((i) => i.source === 'project_file' && i.code === 'UNREADABLE'));
});

test('directory metadata masks absolute paths and non-HTTP credentials', async (t) => {
  const f = await fixture(t);
  await writeFile(
    join(f.near, 'safe.md'),
    md('safe').replace(
      '禁止自动委派',
      '使用 /home/alice/private，连接 postgres://alice:demo-pass@db/app',
    ),
  );
  const result = await f.list();
  assert.doesNotMatch(JSON.stringify(result), /alice|demo-pass|private/);
});

test('redaction expansion cannot invalidate an entire catalog', async (t) => {
  const f = await fixture(t);
  await writeFile(join(f.near, 'long.md'), md('a'.repeat(247) + ' secret=x'));
  const result = await f.list();
  assert.ok(result.items.some((i) => i.name === 'atelier-worker'));
});

const card: AgentCard = {
  id: 'profile',
  revisionId: 'rev',
  version: 1,
  archived: false,
  projectId: 'p',
  issues: [],
  config: {
    name: 'review',
    instructions: 'secret',
    description: '',
    mode: 'readonly',
    capabilities: ['read'],
    skills: [],
    mcp: [],
    starters: [],
  },
};

test('native document retains BOM, comments, unknown fields and CRLF, distinct from a short mention', async (t) => {
  const f = await fixture(t);
  const name = 'Long_Name_' + 'a'.repeat(70);
  const text =
    '\uFEFF' +
    md(name, '# note\nfuture: {extra: x}\ntools: [Read, Write]\nmodel: inherit').replaceAll(
      '\n',
      '\r\n',
    );
  const parsed = parseNativeAgent(text);
  assert.equal(parsed?.raw, text);
  await writeFile(join(f.near, 'custom.md'), text);
  const item = (await f.list()).items.find((i) => i.name === name);
  assert.ok(item);
  assert.match(item.slug, /^[a-z0-9-]{2,64}$/);
  assert.equal(item.model, 'inherit');
  assert.deepEqual(item.tools, ['Read']);
  assert.equal(item.invocation, 'manual');
  assert.equal(item.hasUnmappedFields, true);
});
test('closest definition wins, same-scope duplicate blocks fallback and version tracks body changes', async (t) => {
  const f = await fixture(t);
  for (const dir of [f.userAgentsDir, f.near, f.far])
    await writeFile(join(dir, 'a.md'), md('review'));
  const first = await f.list();
  const item = first.items.find((i) => i.name === 'review');
  assert.equal(item?.location, 'pkg/.claude/agents/a.md');
  assert.equal(first.issues.filter((i) => i.code === 'SHADOWED').length, 2);
  await writeFile(join(f.near, 'a.md'), md('review').replace('private', 'changed'));
  const changed = (await f.list()).items.find((i) => i.name === 'review');
  assert.equal(changed?.id, item.id);
  assert.notEqual(changed?.version, item.version);
  await writeFile(join(f.near, 'b.md'), md('review'));
  const duplicate = await f.list();
  assert.ok(duplicate.issues.some((i) => i.code === 'AMBIGUOUS_NAME'));
  assert.ok(!duplicate.items.some((i) => i.name === 'review'));
});
test('reserved names and malformed files are isolated, unnamed documentation is skipped', async (t) => {
  const f = await fixture(t);
  for (const [file, text] of Object.entries({
    reserved: md('atelier-explore'),
    bad: md('bad', 'name: second'),
    colon: md('plugin:foo'),
    doc: '---\nversion: 1\n---\nreadme',
    okay: md('okay', 'tools: []'),
    invalid: md('broken', 'tools: [Read, 1]'),
  }))
    await writeFile(join(f.near, `${file}.md`), text);
  const result = await f.list();
  assert.deepEqual(
    result.items.filter((i) => i.source !== 'builtin').map((i) => i.name),
    ['okay'],
  );
  assert.deepEqual(result.items.find((i) => i.name === 'okay')?.tools, []);
  assert.equal(result.issues.filter((i) => i.code === 'INVALID_FRONTMATTER').length, 3);
  assert.equal(result.issues.filter((i) => i.code === 'RESERVED_NAME').length, 1);
  assert.equal(result.items.filter((i) => i.name === 'atelier-explore').length, 1);
});
test('ambiguous Profile aliases and stale grants never silently bind to another definition', async (t) => {
  const f = await fixture(t);
  f.profiles.push(
    card,
    {
      ...card,
      id: 'x',
      config: { ...card.config, name: 'outdated' },
      issues: ['secret dependency'],
    },
    { ...card, id: 'y', archived: true },
    { ...card, id: 'z', projectId: 'other' },
  );
  await writeFile(join(f.near, 'a.md'), md('Review'));
  const result = await f.list();
  assert.equal(result.items.filter((i) => i.source !== 'builtin').length, 0);
  assert.ok(result.issues.some((i) => i.code === 'PROFILE_UNAVAILABLE'));
  assert.ok(result.issues.some((i) => i.code === 'AMBIGUOUS_NAME'));
  assert.doesNotMatch(JSON.stringify(result), /secret/);
});
test('denials apply after alias normalization; required tools and restricted expressions fail closed', () => {
  const web = 'mcp__atelier__web_fetch';
  const result = previewTools({
    mode: 'edit',
    tools: ['Read', 'WebFetch', 'Bash(git status)', 'Agent', 'Skill', 'ToolSearch'],
    disallowedTools: [web],
    requiredTools: ['WebFetch', 'Edit'],
  });
  assert.deepEqual(result.tools, ['Read']);
  assert.deepEqual(result.missingTools, [web, 'Edit']);
  assert.deepEqual(previewTools({ mode: 'edit', disallowedTools: ['Bash(git push *)'] }).tools, [
    'Read',
    'Glob',
    'Grep',
    'Write',
    'Edit',
  ]);
  assert.deepEqual(
    previewTools({
      mode: 'readonly',
      tools: ['WebFetch', 'Bash', 'Write', 'snippet_upsert', 'unknown'],
    }).tools,
    [web],
  );
  assert.deepEqual(
    previewTools({ mode: 'edit', tools: ['Write', 'Edit'], parentTools: ['Read'] }).tools,
    [],
  );
});
test('scan overflow cannot present an incomplete directory as conflict-free', async (t) => {
  const f = await fixture(t);
  for (let i = 0; i < 65; i++) await writeFile(join(f.near, `${i}.md`), md(`agent-${i}`));
  const result = await f.list();
  assert.equal(result.complete, false);
  assert.ok(result.issues.some((i) => i.code === 'SCAN_LIMIT'));
});
