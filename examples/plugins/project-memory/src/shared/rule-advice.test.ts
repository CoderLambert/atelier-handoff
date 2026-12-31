/**
 * @file 规则顾问草稿边界回归。
 * @implementation 按宿主输入框的引用语义验证数据转义、可回读性、敏感与超限拒绝。
 * @updated 2027-01-01T00:06:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { reviewPrompt, type RuleAdvice } from './rule-advice';

const sample: RuleAdvice = {
  partial: false,
  sensitive: false,
  revision: 'internal-revision',
  matches: [
    {
      kind: 'skill',
      source: '.claude/skills/publish/SKILL.md',
      line: 9,
      paths: [],
      excerpt: 'See @src/hidden.ts or `@README.md`',
      relation: 'overlap',
    },
  ],
};

test('review draft never creates composer file references from evidence or input', () => {
  const content = 'Compare <data> @src/config.ts';
  const text = reviewPrompt(content, sample, 'zh');
  assert.doesNotMatch(text, /@|<data>|internal-revision/u);
  assert.deepEqual(JSON.parse(text.slice(text.lastIndexOf('\n') + 1)), {
    draft: content,
    partial: false,
    evidence: sample.matches,
  });
});
test('review draft is unavailable with no evidence, sensitive data or oversized content', () => {
  for (const text of ['x'.repeat(2001), 'token=should_not_send', 'Authorization: Bearer example'])
    assert.throws(() => reviewPrompt(text, sample, 'en'));
  assert.throws(() => reviewPrompt('test', { ...sample, matches: [] }, 'en'));
  assert.throws(() => reviewPrompt('test', { ...sample, sensitive: true }, 'en'));
});
