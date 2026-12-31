/**
 * @file 规则顾问的静态来源收集回归测试。
 * @implementation 用内存目录和逐次调用记录验证读取白名单、行号、异常隔离与预算。
 * @updated 2026-12-31T23:30:33+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { collectSources } from './sources';

const rules = '.claude/rules';
const skills = '.claude/skills';
const file = (name: string) => ({ name, isFile: true, isDirectory: false });
const dir = (name: string) => ({ name, isFile: false, isDirectory: true });

function workspace(files: Record<string, string>, overrides = new Map<string, unknown>()) {
  const directories = new Map<string, Map<string, ReturnType<typeof file>>>([['', new Map()]]);
  for (const path of Object.keys(files)) {
    let parent = '';
    const parts = path.split('/');
    for (const [i, name] of parts.entries()) {
      const directory = directories.get(parent) ?? new Map();
      directory.set(name, i === parts.length - 1 ? file(name) : dir(name));
      directories.set(parent, directory);
      parent = parent ? `${parent}/${name}` : name;
    }
  }
  const calls: string[] = [];
  const read: Parameters<typeof collectSources>[0] = async (method, path) => {
    const key = `${method}:${path}`;
    calls.push(key);
    if (overrides.has(key)) {
      const value = overrides.get(key);
      if (value instanceof Error) throw value;
      return value;
    }
    const directory = directories.get(path);
    if (method === 'readdir' && directory) return [...directory.values()];
    const text = files[path];
    if (text === undefined || method === 'readdir') throw new Error('FILE_UNAVAILABLE');
    return method === 'readFile'
      ? text
      : { isFile: true, isDirectory: false, size: Buffer.byteLength(text), mtimeMs: 1 };
  };
  return { read, calls };
}

test('空项目、缺少可选目录或缺少 SKILL.md 不猜测路径，不标记部分覆盖', async () => {
  const cases: [Record<string, string>, string[]][] = [
    [{}, ['readdir:']],
    [{ 'src/CLAUDE.md': '忽略' }, ['readdir:']],
    [
      { [`${skills}/demo/README.md`]: '忽略' },
      ['readdir:', 'readdir:.claude', `readdir:${skills}`, `readdir:${skills}/demo`],
    ],
  ];
  for (const [files, expected] of cases) {
    const { read, calls } = workspace(files);
    assert.deepEqual(await collectSources(read), { partial: false, sources: [] });
    assert.deepEqual(calls, expected);
  }
});

test('根说明、全局规则、路径规则与 Skill 保留相对路径及原文行号', async () => {
  const { read } = workspace({
    'AGENTS.md': '\uFEFF项目说明\n',
    'CLAUDE.md': '\n@AGENTS.md',
    [`${rules}/common.md`]: '始终生效',
    [`${rules}/nested/doc.md`]:
      '\uFEFF---\r\npaths:\r\n  - "./docs/**"\r\n  - " *.md "\r\nglobs: ignored\r\n---\r\n\r\n文档\r\n正文',
    [`${rules}/ui.md`]: '---\nglobs: "./ui/**"\n---\n界面',
    [`${skills}/demo-1/SKILL.md`]: '---\nname: demo\npaths: ["src/**", "test/**"]\n---\n按需',
    [`${skills}/Demo_2/SKILL.md`]: '---\nglobs: ignored\n---\n仍按需',
    [`${rules}/empty.md`]: '  \n',
  });
  const result = await collectSources(read);
  assert.equal(result.partial, false);
  assert.deepEqual(result.sources, [
    { kind: 'project', source: 'AGENTS.md', paths: [], body: '项目说明', startLine: 1 },
    { kind: 'project', source: 'CLAUDE.md', paths: [], body: '@AGENTS.md', startLine: 2 },
    { kind: 'project', source: `${rules}/common.md`, paths: [], body: '始终生效', startLine: 1 },
    {
      kind: 'scoped',
      source: `${rules}/nested/doc.md`,
      paths: ['docs/**', '*.md'],
      body: '文档\n正文',
      startLine: 8,
    },
    { kind: 'scoped', source: `${rules}/ui.md`, paths: ['ui/**'], body: '界面', startLine: 4 },
    {
      kind: 'skill',
      source: `${skills}/demo-1/SKILL.md`,
      paths: ['src/**', 'test/**'],
      body: '按需',
      startLine: 5,
    },
    { kind: 'skill', source: `${skills}/Demo_2/SKILL.md`, paths: [], body: '仍按需', startLine: 4 },
  ]);
});

test('只读白名单，不展开导入、脚本、资源引用、外链或路径模式', async () => {
  const target = `${skills}/demo/SKILL.md`;
  const { read, calls } = workspace({
    'README.md': 'ignore',
    'sub/AGENTS.md': 'ignore',
    '.claude/settings.json': '{}',
    '.claude/commands/foo.md': 'ignore',
    '.claude/agents/foo.md': 'ignore',
    [`${rules}/run.sh`]: 'ignore',
    [`${skills}/bad.slug/SKILL.md`]: 'ignore',
    [`${skills}/demo/scripts/main.sh`]: 'ignore',
    [`${skills}/demo/doc.md`]: 'ignore',
    [`${skills}/demo/private/SKILL.md`]: 'ignore',
    [target]:
      '---\npaths: "src/**"\n---\n!`scripts/main.sh`\n@README.md\n[ref](https://example.org)',
  });
  const { sources, partial } = await collectSources(read);
  assert.equal(partial, false);
  assert.deepEqual(
    sources.map((s) => [s.source, s.paths]),
    [[target, ['src/**']]],
  );
  assert.deepEqual(calls, [
    'readdir:',
    'readdir:.claude',
    `readdir:${rules}`,
    `readdir:${skills}`,
    `readdir:${skills}/demo`,
    `stat:${target}`,
    `readFile:${target}`,
  ]);
});

test('损坏或过量的 YAML、别名、非法条件都不降级为全局规则', async () => {
  for (const yaml of [
    'paths: [',
    'paths: true',
    'paths: [ok, 1]',
    'paths: a\npaths: b',
    'paths: !custom run',
    'base: &base [x]\npaths: *base',
    '- not-a-map',
    `description: ${'x'.repeat(9000)}`,
    `paths: [${'a,'.repeat(100)}]`,
    `paths: ${'b'.repeat(600)}`,
  ]) {
    const { read } = workspace({ [`${rules}/invalid.md`]: `---\n${yaml}\n---\n禁止误报` });
    assert.deepEqual(await collectSources(read), { sources: [], partial: true }, yaml.slice(0, 40));
  }
  const { read } = workspace({ [`${skills}/demo/SKILL.md`]: '---\npaths: x\n未闭合' });
  assert.deepEqual(await collectSources(read), { sources: [], partial: true });
});

test('已列出的来源不可访问时标记部分覆盖并保留其余结果', async () => {
  for (const key of ['stat:AGENTS.md', 'readFile:AGENTS.md', `readdir:${rules}`]) {
    const { read } = workspace(
      { 'AGENTS.md': '项目', 'CLAUDE.md': '保留', [`${rules}/a.md`]: '其他' },
      new Map([[key, new Error('FILE_UNAVAILABLE')]]),
    );
    const result = await collectSources(read);
    assert.equal(result.partial, true);
    assert.equal(result.sources.length, 2);
    assert.ok(result.sources.some((s) => s.source === 'CLAUDE.md'));
  }
});

test('桥在发出目录请求前同步失败也返回部分覆盖', async () => {
  const result = await collectSources(() => {
    throw new Error('bridge unavailable');
  });
  assert.deepEqual(result, { sources: [], partial: true });
});

test('拒绝畸形响应和伪造目录项，绝不拼接越界路径', async () => {
  const { read, calls } = workspace(
    { [`${rules}/good.md`]: '有效' },
    new Map([
      [
        `readdir:${rules}`,
        [
          dir('..'),
          dir('.'),
          dir('../agents'),
          dir('C:'),
          file('..\\secret.md'),
          file('x\0.md'),
          null,
          { name: 'other.md', isFile: true, isDirectory: true },
          file('good.md'),
        ],
      ],
    ]),
  );
  const result = await collectSources(read);
  assert.equal(result.partial, true);
  assert.equal(result.sources.length, 1);
  assert.deepEqual(calls, [
    'readdir:',
    'readdir:.claude',
    `readdir:${rules}`,
    `stat:${rules}/good.md`,
    `readFile:${rules}/good.md`,
  ]);
  for (const [key, value] of [
    ['readdir:', null],
    ['stat:AGENTS.md', { isFile: true, size: -1 }],
    ['readFile:AGENTS.md', {}],
  ] as const) {
    const fixture = workspace({ 'AGENTS.md': 'test' }, new Map<string, unknown>([[key, value]]));
    assert.deepEqual(await collectSources(fixture.read), { sources: [], partial: true });
  }
});

test('stat 预检单文件上限，实际 UTF-8 字节数复检读取期间增长', async () => {
  const { read, calls } = workspace(
    { 'AGENTS.md': 'x'.repeat(65537), 'CLAUDE.md': 'x' },
    new Map([['readFile:CLAUDE.md', '界'.repeat(22000)]]),
  );
  assert.deepEqual(await collectSources(read), { sources: [], partial: true });
  assert.deepEqual(calls, ['readdir:', 'stat:AGENTS.md', 'stat:CLAUDE.md', 'readFile:CLAUDE.md']);
});

test('累计 UTF-8 预算与文件次数分别限制读取量', async () => {
  for (const [count, body, limit] of [
    [12, '界'.repeat(21000), 8],
    [100, '小文件', 64],
  ] as const) {
    const { read, calls } = workspace(
      Object.fromEntries(Array.from({ length: count }, (_, i) => [`${rules}/${i}.md`, body])),
    );
    const result = await collectSources(read);
    assert.equal(result.partial, true);
    assert.equal(result.sources.length, limit);
    assert.equal(calls.filter((key) => key.startsWith('readFile:')).length, limit);
    assert.ok(calls.filter((key) => key.startsWith('stat:')).length <= 64);
  }
});

test('深目录、宽目录和海量非候选项均有遍历上限', async () => {
  for (const files of [
    { [`${rules}/${'a/'.repeat(20)}deep.md`]: '过深' },
    Object.fromEntries(
      Array.from({ length: 100 }, (_, i) => [`${skills}/skill${i}/README.md`, '忽略']),
    ),
    Object.fromEntries(Array.from({ length: 5000 }, (_, i) => [`${rules}/${i}.txt`, '忽略'])),
  ]) {
    const { read, calls } = workspace(files);
    assert.deepEqual(await collectSources(read), { sources: [], partial: true });
    assert.ok(calls.length <= 64);
  }
});
