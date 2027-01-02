/**
 * @file 验收从已复验的跨会话经验中提炼 Skill 提案。
 * @implementation 检查独立依据、双语流程、能力重叠、生成项保护与提案版本稳定性。
 * @updated 2027-01-02T11:25:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { proposeWorkflows } from '#server/modules/memory/evolution/propose.js';
import type { ExperienceView } from '#shared/memory/experience.js';
import { skillEvolutionViewSchema, type WorkflowSkill } from '#shared/memory/skill-evolution.js';

type Entry = ExperienceView['entries'][number];
const name = 'atelier-npm-build-dependencies';
function entry(i: number, changes: Partial<Entry> = {}): Entry {
  return {
    manager: 'npm',
    check: 'build',
    cause: 'dependencies',
    repair: 'install',
    status: 'current',
    confirmed: true,
    id: 'client-private-' + String(i),
    runId: 'run-' + String(i),
    sessionId: 'session-' + String(i),
    failureId: 'error-' + String(i),
    repairId: 'repair-' + String(i),
    verificationId: 'verified-' + String(i),
    verifiedAt: 10000 + i,
    ...changes,
  };
}
const pair = [entry(1), entry(2)];
function skill(changes: Partial<WorkflowSkill> = {}): WorkflowSkill {
  return {
    id: 'skill-private',
    name: 'local-workflow',
    description: '',
    source: 'manual',
    version: 4,
    available: true,
    editable: false,
    ...changes,
  };
}
function one(entries = pair, catalog: WorkflowSkill[] = [], locale: 'zh' | 'en' = 'zh') {
  const proposals = proposeWorkflows(entries, catalog, locale);
  assert.equal(proposals.length, 1);
  return skillEvolutionViewSchema.shape.proposals.element.parse(proposals[0]);
}

test('only current confirmations from independent sessions and runs establish a workflow', () => {
  assert.deepEqual(proposeWorkflows([], [], 'en'), []);
  for (const change of [
    { confirmed: false },
    { status: 'expired' },
    { status: 'changed' },
    { status: 'missing' },
    { runId: 'run-1' },
    { sessionId: 'session-1' },
    { id: 'client-private-1' },
    { manager: 'pnpm' },
    { check: 'test' },
    { cause: 'types' },
    { repair: 'edit' },
  ] satisfies Partial<Entry>[]) {
    assert.deepEqual(proposeWorkflows([entry(1), entry(2, change)], [], 'en'), []);
  }
  const result = one([
    ...pair,
    entry(3, { sessionId: 'session-2' }),
    entry(4, { confirmed: false }),
  ]);
  assert.deepEqual(result.runs, ['run-3', 'run-1']);
  assert.equal(result.name, name);
  assert.equal(result.source, 'generated');
  assert.equal(result.kind, 'create');
  assert.equal(result.version, 0);
  assert.equal(result.before, '');
});

test('templates use only controlled vocabulary and omit paths, commands, arbitrary metadata and IDs', () => {
  const privateEntry = entry(4, {
    id: 'private-client',
    verificationId: 'https://untrusted.test/record',
  });
  const zh = one([...pair, privateEntry]);
  const en = one([...pair, privateEntry], [], 'en');
  for (const word of ['触发', '适用', '验证', '风险', '依赖']) assert.ok(zh.draft.includes(word));
  for (const word of [/trigger/i, /appl/i, /verif/i, /risk/i, /dependenc/i])
    assert.match(en.draft, word);
  for (const proposal of [zh, en]) {
    assert.doesNotMatch(
      proposal.description + proposal.draft,
      /private|run-\d|session-\d|error-\d|verified-\d|untrusted|https?:|[/\\]|---|[!`$]|npm (?:ci|install|run|test)|allowed-tools/iu,
    );
  }
  assert.equal(zh.key, en.key);
  assert.equal(zh.key, one([privateEntry, ...pair.toReversed()]).key);
  assert.notEqual(zh.key, one(pair).key);
  assert.notEqual(zh.key, one([...pair, { ...privateEntry, verificationId: 'different' }]).key);
});

test('same name protects disabled items and nonowned or ambiguous catalog entries', () => {
  const writable = skill({ name, source: 'generated', editable: true, body: 'User note.' });
  for (const source of [
    'manual',
    'workspace',
    'builtin',
    'host',
    'external',
    'generated',
  ] as const) {
    const locked = skill({
      source,
      name,
      available: false,
      body: 'Never disclose protected text.',
    });
    const result = one(pair, [locked]);
    assert.equal(result.kind, 'protected');
    assert.equal(result.source, source);
    assert.equal(result.version, locked.version);
    assert.equal(result.before, '');
    assert.doesNotMatch(result.draft, /protected text/);
  }
  assert.equal(one(pair, [{ ...writable, available: false }]).kind, 'protected');
  assert.equal(one(pair, [{ ...writable, body: undefined }]).kind, 'protected');
  const manual = skill({ name: name.toUpperCase(), id: 'other', editable: true });
  for (const catalog of [
    [manual, writable],
    [writable, manual],
  ]) {
    const result = one(pair, catalog);
    assert.equal(result.kind, 'protected');
    assert.equal(result.source, 'manual');
    assert.equal(result.name, manual.name);
  }
});

test('refines only the owned matching skill, without overwriting notes or appending repeated procedures', () => {
  const body = '团队补充的排查顺序。\n风险包括误用过期锁文件。';
  const existing = skill({ name, body, source: 'generated', editable: true });
  const adjacent = skill({ description: 'Resolve missing packages during builds.' });
  const update = one(pair, [adjacent, existing]);
  assert.equal(update.kind, 'update');
  assert.equal(update.before, body);
  assert.ok(update.draft.startsWith(body));
  assert.match(update.draft, /触发/);
  assert.equal(update.draft.match(/风险/gu)?.length, 1);
  assert.equal(update.version, 4);
  assert.notEqual(update.key, one(pair, [{ ...existing, version: 5 }]).key);
  assert.notEqual(update.key, one(pair, [{ ...existing, id: 'new-target' }]).key);
  const improved = { ...existing, version: 5, body: update.draft };
  const next = one([...pair, entry(3)], [improved], 'en');
  assert.equal(next.before, update.draft);
  assert.equal(next.draft, update.draft);
  const nearLimit = '甲'.repeat(1998);
  assert.equal(one(pair, [{ ...existing, body: nearLimit }]).draft, nearLimit);
});

test('recognizes equivalent descriptions across languages without claiming adjacent tooling', () => {
  for (const description of [
    '工作树编译报错时检查缺失的依赖包与锁文件。',
    '打包时无法解析模块，先核对依赖安装状态。',
    'Resolve missing npm packages when the build fails.',
    'Troubleshoot module resolution failures during bundling.',
    'Restore dependencies for a broken compilation.',
    '修复新工作树依赖不完整造成的构建失败。',
    'Compilation failed because dependencies were not installed.',
  ]) {
    const target = skill({ source: 'workspace', description: description + ' Private comments.' });
    const result = one(pair, [target]);
    assert.equal(result.kind, 'protected', description);
    assert.equal(result.name, target.name);
    assert.equal(result.before, '');
    assert.doesNotMatch(result.description + result.draft, /Private comments/);
    assert.equal(one(pair, [{ ...target, available: false }]).kind, 'create');
  }
  for (const description of [
    'Initialize an npm workspace and build a package dependency graph.',
    'Build JavaScript applications with npm.',
    'Build a dependency graph to locate missing packages.',
    '打包时缺少字体，要重新打包。',
    'Scan dependencies for security vulnerabilities during builds.',
    'Resolve missing packages during tests.',
    'Fix missing pnpm dependencies during a build.',
    '构建性能分析和构建耗时报告。',
    '生成生产依赖清单并检查过期版本。',
    '编译期类型错误修复。',
    'Troubleshoot missing fonts in release builds.',
  ])
    assert.equal(one(pair, [skill({ description })]).kind, 'create', description);
});

test('keeps type, lint and assertion scenarios separate and uses the relevant repair', () => {
  for (const [check, cause, description, unrelated] of [
    ['typecheck', 'types', '解决类型检查中的类型不兼容问题。', '生成接口定义及类型文档。'],
    ['test', 'assertion', 'Diagnose failing test assertions.', 'Generate unit test cases.'],
    ['lint', 'lint', '排查静态检查中的代码规范违规。', 'Configure lint formatting.'],
  ] as const) {
    const entries = pair.map((e) => ({ ...e, check, cause, repair: 'edit' as const }));
    const fresh = one(entries, [skill({ description: unrelated })]);
    assert.equal(fresh.kind, 'create');
    assert.equal(fresh.name, 'atelier-npm-' + check + '-' + cause);
    assert.doesNotMatch(fresh.draft, /锁文件/);
    assert.equal(one(entries, [skill({ description })]).kind, 'protected', description);
  }
});

test('bounds evidence per workflow and the number of distinct proposals deterministically', () => {
  const many = Array.from({ length: 10 }, (_, i) => entry(i));
  assert.deepEqual(
    one(many).runs,
    many
      .toReversed()
      .slice(0, 8)
      .map((e) => e.runId),
  );
  const entries: Entry[] = [];
  for (const manager of ['npm', 'pnpm', 'yarn'] as const) {
    for (const check of ['test', 'build', 'check'] as const) {
      for (let n = 0; n < 2; n++) entries.push(entry(entries.length, { manager, check }));
    }
  }
  const proposals = proposeWorkflows(entries, [], 'zh');
  assert.equal(proposals.length, 8);
  assert.equal(new Set(proposals.map((p) => p.key)).size, 8);
  assert.deepEqual(proposals, proposeWorkflows(entries.toReversed(), [], 'zh'));
  const seen = new Set(proposals.map((p) => p.key));
  const next = proposeWorkflows(entries, [], 'zh', (item) => !seen.has(item.key));
  assert.equal(next.length, 1);
  assert.equal(next[0]?.name, 'atelier-npm-test-dependencies');
});

test('catalog order does not outweigh a matching package manager or conflate neighboring checks', () => {
  const generic = skill({
    id: 'a',
    name: 'package-restore',
    description: 'Restore dependencies when a build fails.',
  });
  const specific = skill({
    id: 'z',
    name: 'npm-bundle',
    source: 'external',
    description: 'Repair builds with missing packages.',
  });
  for (const catalog of [
    [generic, specific],
    [specific, generic],
  ]) {
    const item = one(pair, catalog);
    assert.equal(item.name, specific.name);
    assert.equal(item.source, 'external');
  }
  const check = pair.map((e) => ({ ...e, check: 'check' as const }));
  assert.equal(
    one(check, [skill({ description: 'Fix missing packages during a type check.' })]).kind,
    'create',
  );
});
