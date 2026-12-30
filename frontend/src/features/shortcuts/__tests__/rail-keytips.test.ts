/**
 * @file 验证 Activity Rail KeyTips 纯分配器的双趟零冲突分配逻辑。
 * @implementation 覆盖内置优先、禁用项跳过、外部冲突回退、非法字符过滤与大小写归一化边界。
 * @updated 2026-12-29T05:56:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  RAIL_KEYTIP_FALLBACK_POOL,
  getRailKeyTipById,
  getRailKeyTipByKey,
  normalizeRailQuickKey,
  resolveRailKeyTips,
  type RailKeyTipEntry,
} from '../rail-keytips.js';

test('locks builtin and footer quickKeys in pass 1 and resolves external conflict via fallback pool', () => {
  const entries: RailKeyTipEntry[] = [
    { id: 'ext.git-mirror', label: 'Git Mirror', source: 'external', quickKey: 'g' },
    { id: 'atelier.chat', label: 'Chat', source: 'builtin', quickKey: '1' },
    { id: 'atelier.git', label: 'Git', source: 'builtin', quickKey: 'G' },
    { id: 'footer.search', label: 'Search', source: 'footer', quickKey: '/' },
    { id: 'footer.settings', label: 'Settings', source: 'footer', quickKey: ',' },
  ];

  const map = resolveRailKeyTips(entries);

  assert.equal(getRailKeyTipById(map, 'atelier.chat')?.key, '1');
  assert.equal(getRailKeyTipById(map, 'atelier.git')?.key, 'g');
  assert.equal(getRailKeyTipById(map, 'footer.search')?.key, '/');
  assert.equal(getRailKeyTipById(map, 'footer.settings')?.key, ',');
  assert.equal(getRailKeyTipById(map, 'ext.git-mirror')?.key, RAIL_KEYTIP_FALLBACK_POOL[0]);
  assert.equal(getRailKeyTipByKey(map, 'G')?.id, 'atelier.git');
});

test('never binds hotkeys to disabled rail entries and releases their quickKey', () => {
  const entries: RailKeyTipEntry[] = [
    { id: 'atelier.git', label: 'Git', source: 'builtin', quickKey: 'g', disabled: true },
    { id: 'ext.custom-git', label: 'Custom Git', source: 'external', quickKey: 'g' },
  ];

  const map = resolveRailKeyTips(entries);

  assert.equal(getRailKeyTipById(map, 'atelier.git'), undefined);
  assert.equal(getRailKeyTipById(map, 'ext.custom-git')?.key, 'g');
  assert.equal(map.ordered.length, 1);
});

test('allocates unique fallback keys when multiple external plugins collide or omit quickKey', () => {
  const entries: RailKeyTipEntry[] = [
    { id: 'ext.a', label: 'A', source: 'external', quickKey: 'x' },
    { id: 'ext.b', label: 'B', source: 'external', quickKey: 'x' },
    { id: 'ext.c', label: 'C', source: 'external' },
    { id: 'ext.d', label: 'D', source: 'external', quickKey: 'invalid' },
  ];

  const map = resolveRailKeyTips(entries);
  const keys = map.ordered.map((item) => item.key);

  assert.equal(getRailKeyTipById(map, 'ext.a')?.key, 'x');
  assert.equal(getRailKeyTipById(map, 'ext.b')?.key, '3');
  assert.equal(getRailKeyTipById(map, 'ext.c')?.key, '4');
  assert.equal(getRailKeyTipById(map, 'ext.d')?.key, '5');
  assert.equal(new Set(keys).size, keys.length);
});

test('normalizes valid single characters and rejects multi-char or unsupported symbols', () => {
  assert.equal(normalizeRailQuickKey('A'), 'a');
  assert.equal(normalizeRailQuickKey(' 7 '), '7');
  assert.equal(normalizeRailQuickKey('/'), undefined);
  assert.equal(normalizeRailQuickKey(','), undefined);
  assert.equal(normalizeRailQuickKey('/', true), '/');
  assert.equal(normalizeRailQuickKey(',', true), ',');
  assert.equal(normalizeRailQuickKey('ab'), undefined);
  assert.equal(normalizeRailQuickKey(''), undefined);
  assert.equal(normalizeRailQuickKey('!'), undefined);
});

test('disabling a builtin or external plugin frees its key immediately on recompute', () => {
  const initial = resolveRailKeyTips([
    { id: 'atelier.browser', label: 'Browser', source: 'builtin', quickKey: 'b' },
    { id: 'ext.first', label: 'First', source: 'external', quickKey: 'b' },
    { id: 'ext.second', label: 'Second', source: 'external', quickKey: 'q' },
  ]);
  assert.equal(getRailKeyTipById(initial, 'atelier.browser')?.key, 'b');
  assert.equal(getRailKeyTipById(initial, 'ext.first')?.key, '3');
  assert.equal(getRailKeyTipById(initial, 'ext.second')?.key, 'q');

  const afterDisable = resolveRailKeyTips([
    { id: 'atelier.browser', label: 'Browser', source: 'builtin', quickKey: 'b', disabled: true },
    { id: 'ext.first', label: 'First', source: 'external', quickKey: 'b' },
    { id: 'ext.second', label: 'Second', source: 'external', quickKey: 'q', disabled: true },
    { id: 'ext.third', label: 'Third', source: 'external', quickKey: 'q' },
  ]);
  assert.equal(getRailKeyTipById(afterDisable, 'atelier.browser'), undefined);
  assert.equal(getRailKeyTipById(afterDisable, 'ext.first')?.key, 'b');
  assert.equal(getRailKeyTipById(afterDisable, 'ext.second'), undefined);
  assert.equal(getRailKeyTipById(afterDisable, 'ext.third')?.key, 'q');
});

test('allocates unique single keys across the full fallback pool for 20+ external plugins', () => {
  const builtins: RailKeyTipEntry[] = [
    { id: 'atelier.chat', label: 'Chat', source: 'builtin', quickKey: '1' },
    { id: 'atelier.tickets', label: 'Tickets', source: 'builtin', quickKey: '2' },
    { id: 'atelier.git', label: 'Git', source: 'builtin', quickKey: 'g' },
    { id: 'atelier.terminal', label: 'Terminal', source: 'builtin', quickKey: 't' },
  ];
  const externals: RailKeyTipEntry[] = Array.from({ length: 24 }, (_, idx) => ({
    id: `ext.plugin-${idx}`,
    label: `Plugin ${idx}`,
    source: 'external',
  }));

  const map = resolveRailKeyTips([...builtins, ...externals]);
  const assignedKeys = externals.map((entry) => getRailKeyTipById(map, entry.id)?.key);

  assert.equal(
    assignedKeys.every((key) => typeof key === 'string' && key.length === 1),
    true,
  );
  const allKeys = map.ordered.map((item) => item.key);
  assert.equal(new Set(allKeys).size, allKeys.length);
  assert.equal(assignedKeys[0], '3');
});

test('exhausting all 36 alphanumeric keys degrades gracefully with key: null and zero collisions', () => {
  const entries: RailKeyTipEntry[] = Array.from({ length: 40 }, (_, idx) => ({
    id: `ext.heavy-${idx}`,
    label: `Heavy ${idx}`,
    source: 'external',
  }));

  const map = resolveRailKeyTips(entries);
  const nonNullKeys = map.ordered
    .map((item) => item.key)
    .filter((key): key is string => key !== null);
  const nullEntries = map.ordered.filter((item) => item.key === null);

  assert.equal(RAIL_KEYTIP_FALLBACK_POOL.length, 36);
  assert.equal(map.ordered.length, 40);
  assert.equal(nonNullKeys.length, 36);
  assert.equal(new Set(nonNullKeys).size, 36);
  assert.equal(nullEntries.length, 4);
  assert.equal(getRailKeyTipById(map, 'ext.heavy-39')?.key, null);
});

test('reserves / and , strictly for footer source and ignores duplicate entry ids', () => {
  const map = resolveRailKeyTips([
    { id: 'ext.slash', label: 'Slash', source: 'external', quickKey: '/' },
    { id: 'ext.comma', label: 'Comma', source: 'external', quickKey: ',' },
    { id: 'atelier.dup', label: 'First Dup', source: 'builtin', quickKey: 'd' },
    { id: 'atelier.dup', label: 'Second Dup', source: 'builtin', quickKey: 'z' },
    { id: 'footer.search', label: 'Search', source: 'footer', quickKey: '/' },
    { id: 'footer.settings', label: 'Settings', source: 'footer', quickKey: ',' },
  ]);

  assert.equal(getRailKeyTipById(map, 'ext.slash')?.key, '3');
  assert.equal(getRailKeyTipById(map, 'ext.comma')?.key, '4');
  assert.equal(getRailKeyTipById(map, 'footer.search')?.key, '/');
  assert.equal(getRailKeyTipById(map, 'footer.settings')?.key, ',');
  assert.equal(getRailKeyTipById(map, 'atelier.dup')?.key, 'd');
  assert.equal(getRailKeyTipByKey(map, 'z'), undefined);
  assert.equal(map.ordered.length, 5);
});
