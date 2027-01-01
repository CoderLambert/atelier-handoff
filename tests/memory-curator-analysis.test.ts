/**
 * @file 验证知识维护的双语记忆比较、Skill 重叠、隐私和预算边界。
 * @implementation 通过授权列表形状的离线样本核对原文片段、置顶、召回范围、条件差异与受限输出。
 * @updated 2027-01-01T02:16:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { analyzeKnowledge } from '#server/modules/memory/curator/analyze.js';
import type { WorkflowSkill } from '#shared/memory/skill-evolution.js';

function item(id: string, content: string, patch: object = {}) {
  return { id, title: 'Rule ' + id, content, pinned: false, category: 'rule', ...patch };
}
function skill(id: string, description: string, patch: Partial<WorkflowSkill> = {}): WorkflowSkill {
  return {
    id,
    name: 'helper-' + id,
    description,
    source: 'manual',
    available: true,
    editable: false,
    version: 1,
    ...patch,
  };
}
const check = (...items: unknown[]) => analyzeKnowledge({ items }, [], []);

test('equivalent wording keeps both original snippets and never rewrites pinned memory', () => {
  for (const [a, b] of [
    ['提交之前请执行所有单元测试。', '提交前，运行全部单测。'],
    ['Run the unit tests before merging.', 'Before merging, please execute unit tests.'],
    ['默认用中文回答。', 'Reply in Chinese by default.'],
    ['Keep replies concise.', 'Please keep your answers short.'],
    ['Use npm.', 'Use npm.'],
  ] as const) {
    const first = Object.freeze(item('a', a, { pinned: true }));
    const second = Object.freeze(item('b', b));
    const result = check(first, second);
    assert.equal(result.partial, false);
    assert.equal(result.findings.length, 1, a);
    const [finding] = result.findings;
    assert.ok(finding);
    assert.equal(finding.kind, 'merge');
    assert.equal(finding.pinned, true);
    assert.ok(finding.left.includes(a) && finding.left.includes('Rule a'));
    assert.ok(finding.right.includes(b) && finding.right.includes('Rule b'));
  }
});

test('opposite rules require a direct prohibition or an exclusive preference dimension', () => {
  for (const [a, b] of [
    ['必须使用 npm 安装依赖。', '禁止使用 npm 安装依赖。'],
    ['Always run tests before release.', 'Do not run tests before release.'],
    ['Use npm.', 'Never use npm.'],
    ['默认用中文回答。', 'Reply in English by default.'],
    ['请简洁回答。', 'Give detailed replies.'],
  ] as const) {
    const result = check(item('a', a), item('b', b, { pinned: true }));
    assert.deepEqual(
      result.findings.map((f) => [f.kind, f.pinned]),
      [['conflict', true]],
      a,
    );
  }
  const learned = analyzeKnowledge(
    { items: [item('a', 'Reply in Chinese by default.')] },
    [],
    ['english', 'concise'],
  );
  assert.deepEqual(
    learned.findings.map((f) => f.kind),
    ['conflict'],
  );
  assert.match(JSON.stringify(learned), /English|英文/);
  const duplicate = analyzeKnowledge({ items: [item('a', '默认用中文回答。')] }, [], ['chinese']);
  assert.deepEqual(
    duplicate.findings.map((f) => f.kind),
    ['merge'],
  );
});

test('similar vocabulary does not erase qualifiers, targets, numbers, sequence or polarity', () => {
  for (const [a, b] of [
    ['Run tests before publishing the release.', 'Run tests after publishing the release.'],
    [
      'Always use npm for installing frontend dependencies.',
      'Always use pnpm for installing frontend dependencies.',
    ],
    ['Run checks only in CI.', 'Never run checks locally.'],
    ['Use npm.', 'Use npm, but never use it for deployment.'],
    ['Run the tests with a 30 second timeout.', 'Run the tests with a 60 second timeout.'],
    ['部署前检查构建产物。', '部署后检查构建产物。'],
    ['修复之前先提交改动。', '提交之前先修复改动。'],
    ['请用中文回答。', '只有写对外文档时才用英文回答。'],
    ['默认用中文回答。', '默认简洁回答。'],
    ['提交修改时运行单测。', '提交修改时无需手动运行单测。'],
    ['Use npm.', 'Never use npm unless the lockfile is missing.'],
  ] as const)
    assert.deepEqual(check(item('a', a), item('b', b)).findings, [], a);
});

test('trigger and manual scopes stay separate, and distinct categories do not override each other', () => {
  const trigger = (terms: string[]) => ({ recall: { mode: 'triggers', terms } });
  const a = item('a', 'Use npm.', trigger(['UI', 'lint']));
  const b = item('b', 'Never use npm.', trigger(['lint', 'UI']));
  assert.equal(check(a, b).findings[0]?.kind, 'conflict');
  assert.deepEqual(check(a, item('c', 'Use npm.', trigger(['backend']))).findings, []);
  const manual = item('d', 'Never use npm.', { recall: { mode: 'manual' } });
  assert.deepEqual(check(item('e', 'Use npm.'), manual).findings, []);
  assert.deepEqual(
    check(item('a', 'Use npm.'), item('b', 'Use npm.', { category: 'pitfall' })).findings,
    [],
  );
  const scoped = analyzeKnowledge(
    {
      items: [
        item('a', '默认用中文回答。', trigger(['writing'])),
        item('b', '默认用英文回答。', { recall: { mode: 'manual' } }),
      ],
    },
    [],
    ['english'],
  );
  assert.deepEqual(scoped.findings, []);
});

test('overlapping enabled skills are assessed independently of plugin availability, without body access', () => {
  const a = skill('a', 'Run the unit tests before merging.', { source: 'workspace' });
  const b = skill('b', 'Before merging, execute unit tests.', {
    source: 'external',
    body: 'DO NOT COPY',
  });
  const c = skill('c', 'Run integration tests after merging.');
  const result = analyzeKnowledge(
    undefined,
    [a, b, c, { ...a }, skill('d', a.description, { available: false })],
    [],
  );
  assert.deepEqual(
    result.findings.map((f) => f.kind),
    ['duplicate'],
  );
  assert.match(result.findings[0]?.left ?? '', /helper-a/);
  assert.match(result.findings[0]?.right ?? '', /helper-b/);
  assert.doesNotMatch(JSON.stringify(result), /DO NOT COPY/);
  assert.deepEqual(analyzeKnowledge(undefined, [], []), { findings: [], partial: false });
  const chinese = analyzeKnowledge(
    undefined,
    [skill('1', '提交前执行所有单元测试。'), skill('2', '提交前运行全部单测。')],
    [],
  );
  assert.equal(chinese.findings[0]?.kind, 'duplicate');
  assert.deepEqual(
    analyzeKnowledge(undefined, [skill('a', 'Code'), skill('b', 'Code')], []).findings,
    [],
  );
});

test('invalid or sensitive rows are skipped before excerpting, without hiding safe matches', () => {
  const secret = 'API_KEY=fixture-private';
  const long = 'Long instruction. '.repeat(18) + secret;
  const raw = {
    items: [
      null,
      {},
      item('a', long),
      item('b', long),
      item('c', 'Use npm.', { title: 'password: fixture-private' }),
      item('d', 'Use npm.', { recall: { mode: 'unknown' } }),
      item('e', 'Use npm.'),
      item('f', 'Use npm.'),
      item('f', 'Use npm.'),
    ],
  };
  const result = analyzeKnowledge(raw, [skill('1', secret), skill('2', secret)], []);
  assert.equal(result.partial, true);
  assert.deepEqual(
    result.findings.map((f) => f.kind),
    ['merge'],
  );
  assert.doesNotMatch(JSON.stringify(result), /private|Long instruction|Rule d/);
  for (const bad of [null, {}, { items: 42 }, 'oops'])
    assert.deepEqual(analyzeKnowledge(bad, [], []), { findings: [], partial: true });
});

test('bounds work, counts only displayed evidence and preserves complete Unicode excerpts', () => {
  const long = '保留完整字符🚀'.repeat(80);
  const result = check(...Array.from({ length: 200 }, (_, i) => item(String(i), long)));
  assert.equal(result.partial, true);
  assert.equal(result.findings.length, 24);
  for (const finding of result.findings) {
    for (const label of [finding.left, finding.right]) {
      assert.ok(label.length > 0 && label.length <= 240);
      assert.doesNotMatch(label, /\p{Cs}/u);
    }
  }
  const huge = 'a'.repeat(200000);
  assert.deepEqual(check(item('a', huge), item('b', huge)), { partial: true, findings: [] });
});

test('a flood of repeated notes does not crowd out a contradiction or duplicate skill', () => {
  const report = analyzeKnowledge(
    {
      items: [
        ...Array.from({ length: 48 }, (_, i) =>
          item(String(i), 'Keep the menu visible.', { category: 'note' }),
        ),
        item('a', 'Always use npm.'),
        item('b', 'Do not use npm.'),
      ],
    },
    [
      skill('a', 'Verify frontend build dependencies.'),
      skill('b', 'Verify frontend build dependencies.'),
    ],
    [],
  );
  assert.equal(report.partial, true);
  assert.equal(report.findings.length, 24);
  assert.ok(report.findings.some((f) => f.kind === 'conflict'));
  assert.ok(report.findings.some((f) => f.kind === 'duplicate'));
});

test('case-sensitive code, file paths and scoped variants cannot be merged by prose normalization', () => {
  for (const [a, b] of [
    ['Update src/Index.ts before publishing.', 'Update src/index.ts before publishing.'],
    ['Keep the `FLAG` unchanged.', 'Keep the `flag` unchanged.'],
    ['Use npm.', 'Do not always use npm.'],
  ] as const)
    assert.deepEqual(check(item('a', a), item('b', b)).findings, [], a);
  const triggers = (terms: string[]) => ({ recall: { mode: 'triggers', terms } });
  assert.equal(
    check(item('a', 'Use npm.', triggers(['ＵＩ'])), item('b', 'Never use npm.', triggers(['ui'])))
      .findings[0]?.kind,
    'conflict',
  );
});
