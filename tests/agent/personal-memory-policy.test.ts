/**
 * @file 验证个人偏好的可选提升和上下文优先级。
 * @implementation 按封闭目录取出无项目原文的通用选项，检验跨来源误抑制、停用、例外、冲突、受限模式与错误回退。
 * @updated 2027-01-02T11:25:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { selectPersonalMemory } from '#server/modules/memory/personal-context.js';
import { previewChoices } from '#server/modules/memory/project-preview.js';
import type { PersonalMemory } from '#shared/memory/personal.js';

const profile: PersonalMemory = {
  choices: ['chinese', 'conclusion', 'research'],
  revision: 2,
  projectRevision: 0,
  enabled: true,
};
const base = {
  read: () => profile,
  projectRules: () => '',
  projectMemory: '',
  task: '设计新功能',
  run: {},
};
test('the preview has no project text, tags, titles, paths or login data', () => {
  const recognized = { content: '默认用中文回答。', title: 'Private client', tags: ['/private'] };
  const result = previewChoices({
    items: [
      recognized,
      recognized,
      { content: '默认用中文回答。\nsecret' },
      { content: 'token=value' },
      { content: 'Start with the conclusion.' },
    ],
  });
  assert.deepEqual(result, { available: true, choices: ['chinese', 'conclusion'] });
  assert.deepEqual(previewChoices({ items: [{ content: 'Keep replies concise. Customer A' }] }), {
    available: true,
    choices: [],
  });
  assert.throws(() => previewChoices({ items: [{ content: 1 }] }));
});
test('personal preferences are selected by dimension after real project rules and current exceptions', () => {
  const ordinary = selectPersonalMemory(base);
  assert.match(ordinary?.body ?? '', /默认用中文回答。/);
  assert.doesNotMatch(JSON.stringify(ordinary?.trace), /中文|chinese|research/);
  assert.equal(ordinary?.trace?.revision, 2);
  for (const task of [
    '这次请用英文回答，给出例子',
    'Please reply in English this time.',
    '这次不要用中文回答',
    '本次用英语回复。',
  ]) {
    const selected = selectPersonalMemory({ ...base, task });
    assert.doesNotMatch(selected?.body ?? '', /中文/);
    assert.match(selected?.body ?? '', /结论/);
    assert.equal(selected?.trace?.entries[0]?.reason, 'exception');
  }
  for (const rule of ['必须使用英文回复。', '- 默认用中文回答。', 'Always respond in English.']) {
    const selected = selectPersonalMemory({ ...base, projectRules: () => rule });
    assert.doesNotMatch(selected?.body ?? '', /中文/);
    assert.equal(selected?.trace?.entries[0]?.reason, 'covered');
  }
  const skipped = selectPersonalMemory({
    ...base,
    task: '这次不用调研',
    projectMemory:
      '- [RULE] 回答语言: Reply in English by default.\n- [RULE] 回答结构: 先给结论，再解释原因。',
  });
  assert.equal(skipped?.body, '');
  assert.deepEqual(
    skipped?.trace?.entries.map((e) => e.reason),
    ['covered', 'covered', 'exception'],
  );
});
test('disabled and ineligible runs never load personal choices; a failed read does not fail the turn', () => {
  for (const run of [
    { memoryDisabled: true as const },
    { purpose: 'compact' as const },
    { purpose: 'plan-proposal' as const },
    { sideChat: { mode: 'discussion' as const } },
  ]) {
    let called = false;
    assert.equal(
      selectPersonalMemory({
        ...base,
        run,
        read: () => {
          called = true;
          return profile;
        },
      }),
      undefined,
    );
    assert.equal(called, false);
  }
  assert.equal(
    selectPersonalMemory({ ...base, read: () => ({ ...profile, enabled: false }) }),
    undefined,
  );
  assert.equal(
    selectPersonalMemory({
      ...base,
      read: () => {
        throw Error('offline');
      },
    }),
    undefined,
  );
  assert.equal(
    selectPersonalMemory({ ...base, read: () => ({ ...profile, choices: [] }) }),
    undefined,
  );
});

test('English preference selects the English instructions for every included behavior', () => {
  const output = selectPersonalMemory({
    ...base,
    task: 'check the build',
    read: () => ({ ...profile, choices: ['english', 'conclusion'] }),
  });
  assert.match(output?.body ?? '', /Reply in English by default./);
  assert.match(output?.body ?? '', /Start with the conclusion./);
  assert.doesNotMatch(output?.body ?? '', /\p{Script=Han}/u);
});

test('a note about reading documentation does not displace a confirmed project preference', () => {
  const local = selectPersonalMemory({
    ...base,
    project: true,
    read: () => ({ ...profile, choices: ['conclusion'] }),
    projectMemory: '- [NOTE] 旧版: 先读项目说明。',
    task: '当前工作树构建失败，检查依赖。',
  });
  assert.match(local?.body ?? '', /先给结论/);
  assert.equal(local?.trace.entries[0]?.reason, 'default');
});
