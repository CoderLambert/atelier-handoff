/**
 * @file 校验提交详情键盘快捷键纯分发函数的边界与导航行为。
 * @implementation 覆盖 IME 组合态、可编辑元素聚焦、修饰键拦截、/、 [、J/K 循环步进、V 标记已审以及 Esc 关闭行为。
 * @updated 2026-12-29T05:10:00-06:00
 */
import assert from 'node:assert/strict';
import { it } from 'node:test';
import type { CommitFileTreeEntry } from '../commit-file-tree-model';
import {
  dispatchCommitDetailShortcut,
  type CommitDetailShortcutContext,
  type CommitDetailShortcutEvent,
} from '../use-commit-detail-shortcuts';

function createEntries(count: number): CommitFileTreeEntry[] {
  return Array.from({ length: count }, (_, index) => ({
    key: `file-${index}`,
    name: `file-${index}.ts`,
    originalIndex: index,
    file: {
      path: `src/file-${index}.ts`,
      status: 'M',
      oldMode: '100644',
      newMode: '100644',
      added: 1,
      removed: 0,
      binary: false,
      submodule: false,
      blobSize: 128,
    },
  }));
}

function createEvent(
  key: string,
  overrides: Partial<CommitDetailShortcutEvent> = {},
): CommitDetailShortcutEvent & { prevented: boolean; stopped: boolean } {
  const event = {
    key,
    keyCode: 0,
    isComposing: false,
    repeat: false,
    defaultPrevented: false,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    target: { tagName: 'DIV' },
    prevented: false,
    stopped: false,
    preventDefault() {
      event.prevented = true;
    },
    stopPropagation() {
      event.stopped = true;
    },
    ...overrides,
  };
  return event;
}

function createContext(overrides: Partial<CommitDetailShortcutContext> = {}) {
  const calls: string[] = [];
  const selected: string[] = [];
  const toggledViewed: string[] = [];
  const context: CommitDetailShortcutContext = {
    fileCount: 3,
    orderedFiles: createEntries(3),
    activeFileKey: 'file-1',
    filterInput: null,
    onClose: () => calls.push('close'),
    onFocusFilter: () => calls.push('focusFilter'),
    onToggleTree: () => calls.push('toggleTree'),
    onSelectFile: (entry) => selected.push(entry.key),
    onToggleViewed: (key) => toggledViewed.push(key),
    ...overrides,
  };
  return { context, calls, selected, toggledViewed };
}

it('ignores IME composing key events including Escape', () => {
  const cases: Array<Partial<CommitDetailShortcutEvent>> = [
    { isComposing: true },
    { keyCode: 229 },
    { key: 'Process' },
    { key: 'Dead' },
  ];
  for (const overrides of cases) {
    const { context, calls, selected, toggledViewed } = createContext();
    const esc = createEvent(overrides.key ?? 'Escape', overrides);
    assert.equal(dispatchCommitDetailShortcut(esc, context), 'none');
    const j = createEvent(overrides.key ?? 'j', overrides);
    assert.equal(dispatchCommitDetailShortcut(j, context), 'none');
    assert.deepEqual(calls, []);
    assert.deepEqual(selected, []);
    assert.deepEqual(toggledViewed, []);
  }
});

it('ignores shortcuts while an editable target is focused, repeat keys, or modified keys', () => {
  const { context, calls, selected, toggledViewed } = createContext();
  for (const target of [
    { tagName: 'INPUT' },
    { tagName: 'TEXTAREA' },
    { tagName: 'SELECT' },
    { tagName: 'DIV', isContentEditable: true },
  ]) {
    assert.equal(dispatchCommitDetailShortcut(createEvent('j', { target }), context), 'none');
    assert.equal(dispatchCommitDetailShortcut(createEvent('/', { target }), context), 'none');
    assert.equal(dispatchCommitDetailShortcut(createEvent('[', { target }), context), 'none');
    assert.equal(dispatchCommitDetailShortcut(createEvent('v', { target }), context), 'none');
  }
  assert.equal(dispatchCommitDetailShortcut(createEvent('j', { repeat: true }), context), 'none');
  assert.equal(dispatchCommitDetailShortcut(createEvent('j', { ctrlKey: true }), context), 'none');
  assert.equal(dispatchCommitDetailShortcut(createEvent('j', { metaKey: true }), context), 'none');
  assert.equal(dispatchCommitDetailShortcut(createEvent('j', { altKey: true }), context), 'none');
  assert.deepEqual(calls, []);
  assert.deepEqual(selected, []);
  assert.deepEqual(toggledViewed, []);
});

it('handles Escape outside filter input and ignores Escape inside filter input', () => {
  const filterInput = {} as EventTarget;
  const inside = createContext({ filterInput });
  const insideEvent = createEvent('Escape', { target: filterInput });
  assert.equal(dispatchCommitDetailShortcut(insideEvent, inside.context), 'none');
  assert.equal(insideEvent.stopped, false);
  assert.deepEqual(inside.calls, []);

  const outside = createContext({ filterInput });
  const outsideEvent = createEvent('Escape', { target: { tagName: 'DIV' } });
  assert.equal(dispatchCommitDetailShortcut(outsideEvent, outside.context), 'close');
  assert.equal(outsideEvent.stopped, true);
  assert.deepEqual(outside.calls, ['close']);
});

it('handles / and [ only when files exist', () => {
  const empty = createContext({ fileCount: 0, orderedFiles: [] });
  assert.equal(dispatchCommitDetailShortcut(createEvent('/'), empty.context), 'none');
  assert.equal(dispatchCommitDetailShortcut(createEvent('['), empty.context), 'none');
  assert.deepEqual(empty.calls, []);

  const populated = createContext();
  const focusEv = createEvent('/');
  assert.equal(dispatchCommitDetailShortcut(focusEv, populated.context), 'focusFilter');
  assert.equal(focusEv.prevented, true);
  const toggleEv = createEvent('[');
  assert.equal(dispatchCommitDetailShortcut(toggleEv, populated.context), 'toggleTree');
  assert.equal(toggleEv.prevented, true);
  assert.deepEqual(populated.calls, ['focusFilter', 'toggleTree']);
});

it('steps through ordered files with J/K and wraps around boundaries', () => {
  const forward = createContext({ activeFileKey: 'file-2' });
  const jEv = createEvent('J');
  assert.equal(dispatchCommitDetailShortcut(jEv, forward.context), 'selectFile');
  assert.equal(jEv.prevented, true);
  assert.deepEqual(forward.selected, ['file-0']);

  const backward = createContext({ activeFileKey: 'file-0' });
  const kEv = createEvent('k');
  assert.equal(dispatchCommitDetailShortcut(kEv, backward.context), 'selectFile');
  assert.equal(kEv.prevented, true);
  assert.deepEqual(backward.selected, ['file-2']);

  const fromNone = createContext({ activeFileKey: null });
  assert.equal(dispatchCommitDetailShortcut(createEvent('j'), fromNone.context), 'selectFile');
  assert.equal(dispatchCommitDetailShortcut(createEvent('k'), fromNone.context), 'selectFile');
  assert.deepEqual(fromNone.selected, ['file-0', 'file-2']);
});

it('toggles viewed state with V only when an active file exists', () => {
  const withoutActive = createContext({ activeFileKey: null });
  assert.equal(dispatchCommitDetailShortcut(createEvent('v'), withoutActive.context), 'none');
  assert.deepEqual(withoutActive.toggledViewed, []);

  const withActive = createContext({ activeFileKey: 'file-1' });
  const vEv = createEvent('V');
  assert.equal(dispatchCommitDetailShortcut(vEv, withActive.context), 'toggleViewed');
  assert.equal(vEv.prevented, true);
  assert.deepEqual(withActive.toggledViewed, ['file-1']);
});

it('toggles fullscreen with F and exits fullscreen before closing on Escape', () => {
  const { context, calls } = createContext({
    isFullscreen: false,
    onExitFullscreen: () => calls.push('exitFullscreen'),
    onToggleFullscreen: () => calls.push('toggleFullscreen'),
  });
  const fEv = createEvent('f');
  assert.equal(dispatchCommitDetailShortcut(fEv, context), 'toggleFullscreen');
  assert.equal(fEv.prevented, true);

  const upperF = createEvent('F');
  assert.equal(dispatchCommitDetailShortcut(upperF, context), 'toggleFullscreen');
  assert.equal(upperF.prevented, true);

  const fullscreenCtx = createContext({
    isFullscreen: true,
    onExitFullscreen: () => calls.push('exitFullscreen'),
  });
  const escEv = createEvent('Escape');
  assert.equal(dispatchCommitDetailShortcut(escEv, fullscreenCtx.context), 'exitFullscreen');
  assert.equal(escEv.stopped, true);
  assert.deepEqual(fullscreenCtx.calls, []);
  assert.deepEqual(calls, ['toggleFullscreen', 'toggleFullscreen', 'exitFullscreen']);
});

it('toggles ignoreWhitespace with w/W and diff layout with s/S when handlers are provided', () => {
  const withoutHandlers = createContext();
  assert.equal(dispatchCommitDetailShortcut(createEvent('w'), withoutHandlers.context), 'none');
  assert.equal(dispatchCommitDetailShortcut(createEvent('s'), withoutHandlers.context), 'none');

  const { context, calls } = createContext({
    onToggleIgnoreWhitespace: () => calls.push('toggleWhitespace'),
    onToggleSplit: () => calls.push('toggleSplit'),
  });
  const wEv = createEvent('w');
  assert.equal(dispatchCommitDetailShortcut(wEv, context), 'toggleWhitespace');
  assert.equal(wEv.prevented, true);

  const upperW = createEvent('W');
  assert.equal(dispatchCommitDetailShortcut(upperW, context), 'toggleWhitespace');
  assert.equal(upperW.prevented, true);

  const sEv = createEvent('s');
  assert.equal(dispatchCommitDetailShortcut(sEv, context), 'toggleSplit');
  assert.equal(sEv.prevented, true);

  const upperS = createEvent('S');
  assert.equal(dispatchCommitDetailShortcut(upperS, context), 'toggleSplit');
  assert.equal(upperS.prevented, true);

  assert.equal(
    dispatchCommitDetailShortcut(createEvent('w', { target: { tagName: 'INPUT' } }), context),
    'none',
  );
  assert.equal(dispatchCommitDetailShortcut(createEvent('s', { ctrlKey: true }), context), 'none');
  assert.deepEqual(calls, ['toggleWhitespace', 'toggleWhitespace', 'toggleSplit', 'toggleSplit']);
});
