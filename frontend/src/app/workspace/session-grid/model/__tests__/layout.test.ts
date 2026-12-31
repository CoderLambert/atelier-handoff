/**
 * @file 验证 SG01 的恢复、布局变换和跨项目隔离契约。
 * @implementation 以可变权限快照和序列化样例检查标签、焦点、工具偏好及临时可见性。
 * @updated 2027-01-01T00:24:15+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { storageKeyForSessionGrid } from '@/app/storage-keys';
import {
  loadGrid,
  reduceGrid,
  restoreGrid,
  saveGrid,
  selectGrid,
  serializeGrid,
  type GridContext,
  type GridLayout,
  type GridAction,
} from '../index';

const target = { projectId: 'p', worktreeId: 'wt' };
const ctx: GridContext = {
  projectId: 'p',
  initialSessionId: 'a',
  sessionAccess: (id) =>
    id === 'gone'
      ? 'missing'
      : id === 'blocked'
        ? 'denied'
        : id === 'later'
          ? 'pending'
          : 'available',
  gitAccess: () => 'available',
};
const sample = {
  version: 1,
  projectId: 'p',
  root: {
    kind: 'split',
    id: 's1',
    axis: 'horizontal',
    ratio: 0.6,
    first: { kind: 'pane', id: 'p1', tabs: ['a', 'b'], active: 'b' },
    second: { kind: 'pane', id: 'p2', tabs: ['c'], active: 'c' },
  },
  focus: 'p1',
  git: { open: true, target },
};
const load = (value: unknown = sample) => restoreGrid(ctx, JSON.stringify(value));
const act = (grid: GridLayout, action: GridAction) => reduceGrid(grid, action, ctx);
const view = (grid: GridLayout) => selectGrid(grid, ctx);
const tabs = (grid: GridLayout) => view(grid).panes.flatMap((p) => p.tabs);

test('cold start, missing fields, invalid versions, shapes and mismatched projects use one chat plus Git', () => {
  const initial = restoreGrid(ctx, null);
  assert.deepEqual(tabs(initial), ['a']);
  assert.deepEqual(initial.git, { open: true, target: null });
  assert.equal(initial.root.kind, 'pane');
  assert.deepEqual(restoreGrid(ctx, '{'), initial);
  for (const value of [
    null,
    {},
    { ...sample, version: 2 },
    { ...sample, projectId: 'other' },
    { ...sample, git: undefined },
    { ...sample, root: { ...sample.root, ratio: 0 } },
    { ...sample, root: { ...sample.root, second: sample.root.first } },
    { ...sample, root: { ...sample.root, id: 'p1' } },
    { ...sample, root: { ...sample.root, second: null } },
  ]) {
    assert.deepEqual(load(value), initial);
  }
  for (const initialSessionId of [undefined, 'blocked', 'gone']) {
    assert.deepEqual(tabs(restoreGrid({ ...ctx, initialSessionId }, null)), []);
  }
});

test('restore repairs stale pointers, deduplicates tabs and defers unresolved permissions', () => {
  const grid = load({
    ...sample,
    focus: 'invalid',
    root: {
      ...sample.root,
      first: {
        ...sample.root.first,
        tabs: ['gone', 'blocked', 'a', 'a', 'later'],
        active: 'later',
      },
      second: { ...sample.root.second, tabs: ['a', 'c'], active: 'gone' },
    },
  });
  assert.deepEqual(tabs(grid), ['a', 'later', 'c']);
  assert.equal(grid.focus, 'p1');
  assert.deepEqual(view(grid).visibleSessionIds, ['c']);
  assert.equal(view(grid).focusedSessionId, null);
  const ready = { ...ctx, sessionAccess: () => 'available' as const };
  assert.deepEqual(selectGrid(grid, ready).visibleSessionIds, ['later', 'c']);
  const revoke = { ...ctx, sessionAccess: () => 'denied' as const };
  assert.deepEqual(selectGrid(grid, revoke).visibleSessionIds, []);
  assert.deepEqual(tabs(reduceGrid(grid, { type: 'reconcile' }, revoke)), []);
  assert.deepEqual(load(JSON.parse(serializeGrid(grid))), grid);
});

test('project storage round trips independently and ignores late actions', (t) => {
  const items = new Map<string, string>();
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  });
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => items.set(key, value),
    },
  });
  const other = { ...ctx, projectId: 'q', initialSessionId: 'q1' };
  const a = act(load(), { type: 'gitOpen', open: false });
  saveGrid(a);
  const b = loadGrid(other);
  assert.deepEqual(selectGrid(b, other).visibleSessionIds, ['q1']);
  saveGrid(b);
  assert.notEqual(storageKeyForSessionGrid('p'), storageKeyForSessionGrid('q'));
  assert.equal(items.size, 2);
  assert.deepEqual(loadGrid(ctx), a);
  assert.deepEqual(loadGrid(other), b);
  assert.equal(reduceGrid(b, { type: 'reset' }, ctx), b);
  assert.deepEqual(selectGrid(a, other).visibleSessionIds, []);
});

test('six presets keep every tab in order and the focused session visible even after single pane', () => {
  let grid = load();
  for (const id of ['d', 'e', 'f', 'g', 'h'])
    grid = act(grid, { type: 'open', paneId: 'p2', sessionId: id });
  const original = tabs(grid);
  for (const [preset, count] of [
    ['one', 1],
    ['two', 2],
    ['three', 3],
    ['lead', 3],
    ['four', 4],
    ['six', 6],
    ['one', 1],
    ['six', 6],
  ] as const) {
    grid = act(grid, { type: 'preset', preset });
    assert.deepEqual(tabs(grid), original);
    assert.equal(view(grid).panes.length, count);
    assert.equal(view(grid).visibleSessionIds.length, count);
    assert.equal(view(grid).focusedSessionId, 'h');
    assert.deepEqual(restoreGrid(ctx, serializeGrid(grid)), grid);
  }
  const empty = act(restoreGrid(ctx, null), { type: 'preset', preset: 'six' });
  assert.equal(view(empty).panes.length, 6);
  assert.deepEqual(view(empty).visibleSessionIds, ['a']);
});

test('close last tab leaves a reusable empty pane, opening an existing session focuses its owner', () => {
  const initial = restoreGrid(ctx, null);
  const empty = act(initial, { type: 'close', sessionId: 'a' });
  assert.deepEqual(view(empty).panes, [{ kind: 'pane', id: empty.focus, active: null, tabs: [] }]);
  assert.deepEqual(restoreGrid(ctx, serializeGrid(empty)), empty);
  const grid = act(load(), { type: 'open', paneId: 'p1', sessionId: 'c' });
  assert.equal(grid.focus, 'p2');
  assert.deepEqual(tabs(grid), ['a', 'b', 'c']);
  assert.deepEqual(
    tabs(act(grid, { type: 'open', paneId: 'p2', sessionId: 'blocked' })),
    tabs(grid),
  );
  assert.deepEqual(act(grid, { type: 'focus', paneId: 'missing' }), grid);
});

test('manual Git preference, pin and ratios survive temporary folds, zoom and focus changes', () => {
  const grid = load();
  assert.deepEqual(grid, sample);
  const folded = selectGrid(grid, ctx, { focusOnly: true, hideGit: true });
  assert.deepEqual(folded.visiblePaneIds, ['p1']);
  assert.deepEqual(folded.visibleSessionIds, ['b']);
  assert.equal(folded.gitVisible, false);
  assert.deepEqual(view(grid).visibleSessionIds, ['b', 'c']);
  assert.equal(view(grid).gitVisible, true);
  const closed = act(act(grid, { type: 'focus', paneId: 'p2' }), { type: 'gitOpen', open: false });
  assert.equal(view(closed).gitVisible, false);
  assert.deepEqual(closed.git.target, target);
  const unavailable = { ...ctx, gitAccess: () => 'missing' as const };
  assert.equal(selectGrid(grid, unavailable).resolvedGitTarget, null);
  assert.equal(selectGrid(grid, unavailable).gitStatus, 'missing');
  assert.equal(
    reduceGrid(grid, { type: 'gitTarget', target: { ...target, worktreeId: 'bad' } }, unavailable),
    grid,
  );
  const replacement = { ...target, worktreeId: 'wt2' };
  assert.deepEqual(act(closed, { type: 'gitTarget', target: replacement }).git.target, replacement);
  const reset = act(closed, { type: 'reset' });
  assert.deepEqual(tabs(reset), tabs(grid));
  assert.equal(reset.root.kind, 'pane');
  assert.equal(reset.git.open, true);
  assert.deepEqual(reset.git.target, target);
  assert.deepEqual(JSON.parse(serializeGrid(grid)), sample);
});

test('persistence whitelists layout fields at every level', () => {
  const grid = load();
  assert.equal(grid.root.kind, 'split');
  const dirty = {
    ...grid,
    messages: ['secret'],
    focusOnly: true,
    git: { ...grid.git, target: { ...target, token: 'secret' } },
    root: {
      ...grid.root,
      credentials: 'secret',
      first: { ...grid.root.first, attachments: ['secret'] },
    },
  };
  assert.deepEqual(JSON.parse(serializeGrid(dirty)), sample);
  assert.deepEqual(load(dirty), sample);
});

test('split beyond six, resize, move, swap and merge do not duplicate or lose sessions', () => {
  let grid = act(load(), { type: 'preset', preset: 'six' });
  const before = serializeGrid(grid);
  const split = act(grid, { type: 'split', paneId: grid.focus, axis: 'vertical' });
  assert.equal(serializeGrid(grid), before);
  assert.equal(view(split).panes.length, 7);
  const destination = split.focus;
  grid = act(split, { type: 'move', sessionId: 'b', paneId: destination, index: 0 });
  assert.equal(view(grid).focusedSessionId, 'b');
  grid = act(grid, { type: 'swap', paneId: destination, otherId: 'p1' });
  assert.equal(view(grid).focusedSessionId, 'b');
  grid = act(grid, { type: 'merge', paneId: destination, into: 'p1' });
  assert.equal(view(grid).panes.length, 6);
  assert.deepEqual(tabs(grid).sort(), ['a', 'b', 'c']);
  const resized = act(grid, { type: 'resize', id: grid.root.id, ratio: 0.37 });
  assert.equal(resized.root.kind, 'split');
  assert.equal(resized.root.ratio, 0.37);
  assert.deepEqual(act(resized, { type: 'resize', id: grid.root.id, ratio: 1 }), resized);
  assert.deepEqual(restoreGrid(ctx, serializeGrid(resized)), resized);
});

test('a pending cold-start selection survives until it can be checked', () => {
  const grid = restoreGrid({ ...ctx, initialSessionId: 'later' }, null);
  assert.deepEqual(tabs(grid), ['later']);
  assert.deepEqual(view(grid).visibleSessionIds, []);
  assert.equal(
    selectGrid(grid, { ...ctx, sessionAccess: () => 'available' }).focusedSessionId,
    'later',
  );
});

test('a duplicate in a background tab does not take the focused session away on restore', () => {
  const grid = load({
    ...sample,
    focus: 'p2',
    root: { ...sample.root, first: { ...sample.root.first, tabs: ['c', 'a', 'b'] } },
  });
  assert.deepEqual(tabs(grid), ['a', 'b', 'c']);
  assert.equal(view(grid).focusedSessionId, 'c');
});

test('same-count presets preserve independent groups including a deliberately empty pane', () => {
  const grid = act(load(), { type: 'close', sessionId: 'c' });
  const next = act(grid, { type: 'preset', preset: 'two' });
  assert.deepEqual(view(next).panes, view(grid).panes);
  assert.equal(view(next).focusedSessionId, 'b');
});

test('column and lead presets differ in direction, with a larger primary pane only for lead', () => {
  const columns = act(load(), { type: 'preset', preset: 'three' }).root;
  const lead = act(load(), { type: 'preset', preset: 'lead' }).root;
  assert.equal(columns.kind, 'split');
  assert.equal(lead.kind, 'split');
  assert.equal(columns.second.kind, 'split');
  assert.equal(lead.second.kind, 'split');
  assert.equal(columns.second.axis, 'horizontal');
  assert.equal(lead.second.axis, 'vertical');
  assert.equal(columns.ratio, 1 / 3);
  assert.ok(lead.ratio > 0.5);
});

test('tab moves are ordered and reopening by index cannot undo revocation', () => {
  const moved = act(load(), { type: 'move', sessionId: 'b', paneId: 'p1', index: 0 });
  assert.deepEqual(tabs(moved), ['b', 'a', 'c']);
  const closed = act(moved, { type: 'close', sessionId: 'b' });
  const undo = { type: 'open', sessionId: 'b', paneId: 'p1', index: 0 } as const;
  assert.deepEqual(act(closed, undo), moved);
  assert.equal(reduceGrid(closed, undo, { ...ctx, sessionAccess: () => 'denied' }), closed);
  assert.equal(act(moved, { type: 'merge', paneId: 'p1', into: 'p1' }), moved);
  assert.equal(act(moved, { type: 'move', sessionId: 'a', paneId: 'missing' }), moved);
});
