/**
 * @file 校验统一 KeyScope 作用域栈的优先级、LIFO 调度、IME/defaultPrevented 守卫与键位匹配。
 * @implementation 覆盖纯函数注册/注销、priority 降序与注册顺序 LIFO、handler 返回 false 穿透、Git f 与 Hint f 协作及修饰键匹配。
 * @updated 2026-12-29T07:50:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clearKeyScopes,
  dispatchKeyScopes,
  getActiveKeyScopes,
  matchKeyEvent,
  registerKeyScope,
  type KeyScopeEventLike,
} from '../key-scope';

function makeEvent(
  key: string,
  overrides: Partial<KeyScopeEventLike> = {},
): KeyScopeEventLike & { prevented: boolean; stopped: boolean } {
  const ev = {
    key,
    keyCode: 0,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    isComposing: false,
    repeat: false,
    defaultPrevented: false,
    target: { tagName: 'DIV', isContentEditable: false },
    prevented: false,
    stopped: false,
    preventDefault() {
      ev.prevented = true;
      ev.defaultPrevented = true;
    },
    stopPropagation() {
      ev.stopped = true;
    },
    ...overrides,
  };
  return ev;
}

test('matchKeyEvent matches single keys, Escape, Space, and modified bindings cleanly', () => {
  assert.equal(matchKeyEvent(makeEvent('f'), 'f'), true);
  assert.equal(matchKeyEvent(makeEvent('F', { shiftKey: true }), 'f'), false);
  assert.equal(matchKeyEvent(makeEvent('F', { shiftKey: false }), 'f'), true);
  assert.equal(matchKeyEvent(makeEvent('f'), 'F'), false);
  assert.equal(matchKeyEvent(makeEvent('F', { shiftKey: true }), 'F'), true);
  assert.equal(matchKeyEvent(makeEvent('f', { ctrlKey: true }), 'f'), false);
  assert.equal(matchKeyEvent(makeEvent('f', { metaKey: true }), 'f'), false);
  assert.equal(matchKeyEvent(makeEvent('f', { altKey: true }), 'f'), false);
  assert.equal(matchKeyEvent(makeEvent('Escape'), 'Esc'), true);
  assert.equal(matchKeyEvent(makeEvent('Escape'), 'escape'), true);
  assert.equal(matchKeyEvent(makeEvent(' '), 'Space'), true);
  assert.equal(matchKeyEvent(makeEvent(' ', { shiftKey: true }), 'Space'), false);
  assert.equal(matchKeyEvent(makeEvent('k', { ctrlKey: true }), 'ctrl+k'), true);
  assert.equal(matchKeyEvent(makeEvent('k', { metaKey: true }), 'ctrl+k'), false);
  assert.equal(matchKeyEvent(makeEvent('Enter', { metaKey: true }), 'mod+enter'), true);
  assert.equal(matchKeyEvent(makeEvent('Enter', { ctrlKey: true }), 'mod+enter'), true);
  assert.equal(matchKeyEvent(makeEvent('f', { shiftKey: true }), 'shift+f'), true);
  assert.equal(matchKeyEvent(makeEvent('f', { shiftKey: false }), 'shift+f'), false);
  assert.equal(matchKeyEvent(makeEvent('/'), '/'), true);
  assert.equal(matchKeyEvent(makeEvent('['), '['), true);
});

test('getActiveKeyScopes sorts by priority desc then registration order desc (LIFO)', () => {
  clearKeyScopes();
  const u1 = registerKeyScope({ id: 'base-1', priority: 10, bindings: {} });
  const u2 = registerKeyScope({ id: 'base-2', priority: 10, bindings: {} });
  const u3 = registerKeyScope({ id: 'high', priority: 50, bindings: {} });
  const u4 = registerKeyScope({ id: 'low', priority: 1, bindings: {} });

  assert.deepEqual(
    getActiveKeyScopes().map((s) => s.id),
    ['high', 'base-2', 'base-1', 'low'],
  );

  u2();
  u3();
  assert.deepEqual(
    getActiveKeyScopes().map((s) => s.id),
    ['base-1', 'low'],
  );

  u1();
  u4();
  assert.deepEqual(getActiveKeyScopes(), []);
});

test('dispatchKeyScopes honors when guard, LIFO priority, and handler return false fallthrough', () => {
  clearKeyScopes();
  const calls: string[] = [];

  registerKeyScope({
    id: 'global-hint',
    priority: 10,
    bindings: {
      f: (e) => {
        calls.push('global-hint');
        e.preventDefault();
        return true;
      },
    },
  });

  registerKeyScope({
    id: 'git-detail',
    priority: 50,
    when: () => true,
    bindings: {
      f: (e) => {
        calls.push('git-detail');
        e.preventDefault();
        return true;
      },
    },
  });

  const inactive = registerKeyScope({
    id: 'inactive-overlay',
    priority: 100,
    when: () => false,
    bindings: {
      f: () => {
        calls.push('inactive-overlay');
        return true;
      },
    },
  });

  const passthrough = registerKeyScope({
    id: 'passthrough-scope',
    priority: 80,
    bindings: {
      f: () => {
        calls.push('passthrough');
        return false;
      },
    },
  });

  const ev = makeEvent('f');
  const matched = dispatchKeyScopes(ev);
  assert.equal(matched?.scopeId, 'git-detail');
  assert.equal(matched?.binding, 'f');
  assert.equal(ev.prevented, true);
  assert.deepEqual(calls, ['passthrough', 'git-detail']);

  inactive();
  passthrough();
  clearKeyScopes();
});

test('dispatchKeyScopes yields on defaultPrevented and IME composing events', () => {
  clearKeyScopes();
  let called = false;
  registerKeyScope({
    id: 'test-scope',
    priority: 20,
    bindings: {
      f: () => {
        called = true;
        return true;
      },
    },
  });

  assert.equal(dispatchKeyScopes(makeEvent('f', { defaultPrevented: true })), null);
  assert.equal(dispatchKeyScopes(makeEvent('f', { isComposing: true })), null);
  assert.equal(dispatchKeyScopes(makeEvent('f', { keyCode: 229 })), null);
  assert.equal(dispatchKeyScopes(makeEvent('Process')), null);
  assert.equal(called, false);
  clearKeyScopes();
});

test('dispatchKeyScopes handles void handlers based on whether preventDefault was called', () => {
  clearKeyScopes();
  const calls: string[] = [];
  registerKeyScope({
    id: 'lower',
    priority: 1,
    bindings: {
      j: (e) => {
        calls.push('lower');
        e.preventDefault();
      },
    },
  });
  registerKeyScope({
    id: 'upper-noop',
    priority: 10,
    bindings: {
      j: () => {
        calls.push('upper-noop');
      },
    },
  });

  const ev = makeEvent('j');
  const matched = dispatchKeyScopes(ev);
  assert.equal(matched?.scopeId, 'lower');
  assert.deepEqual(calls, ['upper-noop', 'lower']);
  clearKeyScopes();
});

test('updateKeyScope updates definition in place without disturbing LIFO order', async () => {
  const { registerKeyScopeWithHandle, updateKeyScope } = await import('../key-scope');
  clearKeyScopes();

  let firstEnabled = false;
  const first = registerKeyScopeWithHandle({
    id: 'first',
    priority: 10,
    when: () => firstEnabled,
    bindings: {
      f: () => true,
    },
  });
  const second = registerKeyScopeWithHandle({
    id: 'second',
    priority: 10,
    bindings: {
      f: () => true,
    },
  });

  // Initially second wins by LIFO.
  assert.deepEqual(
    getActiveKeyScopes().map((s) => s.id),
    ['second', 'first'],
  );
  assert.equal(dispatchKeyScopes(makeEvent('f'))?.scopeId, 'second');

  // Updating `first` in place keeps `second` ahead at equal priority, while dynamic `when` toggles cleanly.
  firstEnabled = true;
  updateKeyScope(first.token, {
    id: 'first',
    priority: 10,
    when: undefined,
    bindings: {
      f: () => true,
    },
  });
  assert.deepEqual(
    getActiveKeyScopes().map((s) => s.id),
    ['second', 'first'],
  );

  // Removing `second` lets `first` (with `when` removed -> always active) handle `f`.
  second.unregister();
  assert.equal(dispatchKeyScopes(makeEvent('f'))?.scopeId, 'first');

  first.unregister();
  clearKeyScopes();
});

test('dispatchKeyScopes allows local f handler even when global shortcuts are disabled', () => {
  clearKeyScopes();
  let toggled = false;
  registerKeyScope({
    id: 'git.commit-detail',
    priority: 40,
    bindings: {
      f: (e) => {
        toggled = true;
        e.preventDefault();
        return true;
      },
    },
  });

  // Simulate bubble dispatch without any preferences.enabled gate.
  const ev = makeEvent('f');
  const match = dispatchKeyScopes(ev);
  assert.equal(match?.scopeId, 'git.commit-detail');
  assert.equal(toggled, true);
  assert.equal(ev.prevented, true);
  clearKeyScopes();
});
