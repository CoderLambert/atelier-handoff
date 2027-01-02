/**
 * @file 验证 Todo Kanban 插件数据模型：快速录入解析、向后兼容归一化、筛选与优先级循环。
 * @implementation 直接导入 examples/plugins/todo-kanban/ui/todo-model.mjs 验证纯函数行为及 AI 极简载荷兼容性。
 * @updated 2026-12-29T09:08:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  collectPopularTags,
  cyclePriority,
  normalizeChecklist,
  filterCards,
  normalizeCard,
  parseQuickInput,
} from '../../examples/plugins/todo-kanban/ui/todo-model.mjs';

test('parseQuickInput extracts priority (!1/!2) and #tags while preserving clean title', () => {
  const p1 = parseQuickInput('修复 SSRF 防护 !1 #security #backend');
  assert.equal(p1.title, '修复 SSRF 防护');
  assert.equal(p1.priority, 'p1');
  assert.deepEqual(p1.tags, ['security', 'backend']);

  const p2 = parseQuickInput('!2 补齐文档 #docs #DOCS');
  assert.equal(p2.title, '补齐文档');
  assert.equal(p2.priority, 'p2');
  assert.deepEqual(p2.tags, ['docs']);

  const plain = parseQuickInput('   Review PR #42   ');
  assert.equal(plain.title, 'Review PR #42');
  assert.equal(plain.priority, 'normal');
  assert.deepEqual(plain.tags, []);
});

test('normalizeCard preserves minimal AI storageTools payloads and sanitizes invalid fields', () => {
  const aiRow = normalizeCard({
    key: 'todos:ai-1',
    value: { title: 'Run check:plugins', notes: 'From AI session', column: 'doing' },
    updatedAt: '2026-12-29T09:00:00Z',
  });
  assert.equal(aiRow.id, 'ai-1');
  assert.equal(aiRow.title, 'Run check:plugins');
  assert.equal(aiRow.notes, 'From AI session');
  assert.equal(aiRow.column, 'doing');
  assert.equal(aiRow.priority, 'normal');
  assert.deepEqual(aiRow.tags, []);
  assert.deepEqual(aiRow.checklist, []);

  const malformed = normalizeCard({
    key: 'todos:bad-1',
    value: { title: '', column: 'unknown-col', priority: 'p9', tags: ['a', '', 'b', 'a'] },
  });
  assert.equal(malformed.column, 'backlog');
  assert.equal(malformed.priority, 'normal');
  assert.deepEqual(malformed.tags, ['a', 'b']);
});

test('filterCards filters by query, priority, and tag simultaneously', () => {
  const cards = [
    normalizeCard({
      key: 'todos:1',
      value: {
        title: 'Refactor /server/modules/plugins/storage.ts',
        column: 'backlog',
        priority: 'p1',
        tags: ['arch', 'backend'],
        linkedTicketId: 'T-014',
      },
    }),
    normalizeCard({
      key: 'todos:2',
      value: {
        title: 'Polish dark theme contrast',
        column: 'doing',
        priority: 'normal',
        tags: ['ui'],
      },
    }),
  ];

  assert.equal(filterCards(cards, { query: 'T-014' }).length, 1);
  assert.equal(filterCards(cards, { priority: 'high' }).length, 1);
  assert.equal(filterCards(cards, { tag: 'ui' }).length, 1);
  assert.equal(filterCards(cards, { priority: 'high', tag: 'ui' }).length, 0);
});

test('cyclePriority rotates normal -> p2 -> p1 -> normal', () => {
  assert.equal(cyclePriority('normal'), 'p2');
  assert.equal(cyclePriority('p2'), 'p1');
  assert.equal(cyclePriority('p1'), 'normal');
});

test('normalizeChecklist drops invalid entries and assigns fallback ids', () => {
  const items = normalizeChecklist([
    { text: '  Verify theme  ', done: 1 },
    { id: 'c2', text: 'Run gate', done: false },
    { text: '   ', done: true },
    null,
  ]);
  assert.deepEqual(items, [
    { id: 'sub-1', text: 'Verify theme', done: true },
    { id: 'c2', text: 'Run gate', done: false },
  ]);
});

test('collectPopularTags ranks tags by frequency then alphabetically', () => {
  const cards = [
    normalizeCard({ key: 'todos:1', value: { title: 'A', tags: ['ui', 'arch'] } }),
    normalizeCard({ key: 'todos:2', value: { title: 'B', tags: ['ui', 'bug'] } }),
    normalizeCard({ key: 'todos:3', value: { title: 'C', tags: ['arch'] } }),
  ];
  assert.deepEqual(collectPopularTags(cards, 2), ['arch', 'ui']);
});
