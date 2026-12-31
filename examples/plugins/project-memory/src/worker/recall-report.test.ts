/**
 * @file 项目记忆的完整条目预算和版本回查测试。
 * @implementation 校验旧版文本和明细同源、选择理由、缺省最小披露与外部修改失效。
 * @updated 2027-01-01T01:02:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { inspectRevisions, renderRecall } from './recall-report';
import type { MemoryItem } from './types';

function note(id: string, patch: Partial<MemoryItem> = {}): MemoryItem {
  return {
    id,
    title: id,
    content: 'ok',
    updatedAt: '2027-01-01T00:00:00Z',
    category: 'note',
    pinned: true,
    tags: [],
    ...patch,
  };
}

test('whole lines, omitted count, and selected entries stay in sync under both budgets', () => {
  const huge = note('large', { content: 'x'.repeat(2000) });
  const items = Array.from({ length: 68 }, (_, index) => note(String(index)));
  const all = [huge, ...items];
  const { context, memory } = renderRecall(all, all, all, false);
  assert.equal(memory.entries.length, 64);
  assert.equal(memory.omitted, 5);
  assert.equal(
    context,
    '[Project Memory]\n' +
      items
        .slice(0, 64)
        .map((item) => '- [NOTE] ' + item.id + ': ok')
        .join('\n'),
  );
  assert.ok(context.length <= 1800);
  const { memory: tight } = renderRecall(all, all, all.slice(0, 2), false);
  assert.equal(tight.entries[0]?.reason, 'always');
  assert.equal(tight.entries[1]?.reason, 'budget');
  assert.deepEqual(Object.keys(tight.entries[1] ?? {}).sort(), ['reason', 'revision']);
});

test('exception, paused, manual and unmatched entries do not return text', () => {
  const except = note('exception');
  const manual = note('manual', { recall: { mode: 'manual' } });
  const trigger = note('trigger', { recall: { mode: 'triggers', terms: ['sync'] } });
  const relevant = note('keyword', { pinned: false });
  const items = [except, manual, trigger, relevant];
  const { context, memory } = renderRecall(items, items.slice(1), [trigger, relevant], false);
  assert.deepEqual(
    memory.entries.map((e) => e.reason),
    ['triggers', 'relevant', 'exception', 'manual'],
  );
  assert.equal(context, '[Project Memory]\n- [NOTE] trigger: ok\n- [NOTE] keyword: ok');
  const other = renderRecall(items, items, [], false);
  assert.deepEqual(
    other.memory.entries.map((e) => e.reason),
    ['unmatched', 'manual', 'unmatched', 'unmatched'],
  );
  const paused = renderRecall(items, [], [], true);
  assert.equal(paused.context, '');
  assert.equal(paused.memory.paused, true);
  for (const entry of paused.memory.entries)
    assert.deepEqual(entry, { reason: 'paused', revision: entry.revision });
});

test('inspection binds the complete current version, preserving normalized legacy field order', () => {
  const original = note('snapshot', { recall: { mode: 'triggers', terms: ['test'] } });
  const [entry] = renderRecall([original], [original], [original], false).memory.entries;
  assert.ok(entry);
  const revisions = [entry.revision];
  const { title, id, updatedAt } = original;
  const { recall, ...rest } = original;
  const current = { recall, ...rest };
  assert.deepEqual(inspectRevisions([current], { revisions }), {
    items: [{ id, title, updatedAt, revision: entry.revision }],
  });
  for (const patch of [
    { title: 'changed' },
    { id: 'other' },
    { content: 'other' },
    { updatedAt: 'next' },
    { tags: ['new'] },
    { category: 'rule' },
    { pinned: false },
    { recall: { mode: 'triggers', terms: ['changed'] } },
  ] satisfies Partial<MemoryItem>[]) {
    assert.deepEqual(
      inspectRevisions([{ ...original, ...patch }], { revisions, include: revisions }),
      { items: [] },
    );
  }
});

test('ranking caps relevant notes without mislabeling matches or splitting rules', () => {
  const items = Array.from({ length: 7 }, (_, i) => note(String(i), { pinned: false }));
  const { context, memory } = renderRecall(items, items, items, false);
  assert.deepEqual(
    memory.entries.map((entry) => entry.reason),
    [...Array(6).fill('relevant'), 'budget'],
  );
  assert.equal(context.split('\n').length, 7);
  const long = note('large', { content: 'x'.repeat(1799) });
  const list = [long, ...items];
  const result = renderRecall(list, list, list, false);
  assert.equal(result.context, context);
  const excluded = result.memory.entries.find((entry) => entry.reason === 'budget');
  assert.ok(excluded);
  const revisions = [excluded.revision];
  assert.deepEqual(inspectRevisions(list, { revisions, include: revisions }), {
    items: [
      { revision: excluded.revision, id: long.id, title: long.title, updatedAt: long.updatedAt },
    ],
  });
});
