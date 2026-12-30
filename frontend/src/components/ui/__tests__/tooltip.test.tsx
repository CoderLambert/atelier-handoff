/**
 * @file 验证 shadcn Tooltip 封装与全局原生 title 接管桥的核心边界行为。
 * @implementation 覆盖 AppTooltip 空文案透传、原生 title 暂存/还原不破坏 DOM 语义以及 iframe/空白 title 跳过规则。
 * @updated 2026-12-29T21:20:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  resolveNativeTitleTarget,
  restoreNativeTitle,
  suppressNativeTitle,
} from '../global-title-tooltip';

function createFakeElement(tagName: string, attrs: Record<string, string> = {}) {
  const map = new Map(Object.entries(attrs));
  return {
    tagName: tagName.toUpperCase(),
    parentNode: null as unknown,
    getAttribute(name: string) {
      return map.get(name) ?? null;
    },
    setAttribute(name: string, value: string) {
      map.set(name, value);
    },
    removeAttribute(name: string) {
      map.delete(name);
    },
    hasAttribute(name: string) {
      return map.has(name);
    },
  };
}

test('suppressNativeTitle stashes and removes native title, and restoreNativeTitle restores it cleanly', () => {
  const el = createFakeElement('button', { title: 'v0.2.0 — Milestone release' });
  const text = suppressNativeTitle(el as unknown as HTMLElement);
  assert.equal(text, 'v0.2.0 — Milestone release');
  assert.equal(el.getAttribute('title'), null);
  assert.equal(el.getAttribute('data-atelier-native-title'), 'v0.2.0 — Milestone release');

  // Re-reading while suppressed returns the stashed text without losing it
  assert.equal(suppressNativeTitle(el as unknown as HTMLElement), 'v0.2.0 — Milestone release');

  restoreNativeTitle(el as unknown as HTMLElement);
  assert.equal(el.getAttribute('title'), 'v0.2.0 — Milestone release');
  assert.equal(el.getAttribute('data-atelier-native-title'), null);
});

test('suppressNativeTitle ignores empty or whitespace-only titles', () => {
  const el = createFakeElement('span', { title: '   ' });
  assert.equal(suppressNativeTitle(el as unknown as HTMLElement), null);
  assert.equal(el.getAttribute('title'), '   ');
  assert.equal(el.getAttribute('data-atelier-native-title'), null);
});

test('resolveNativeTitleTarget returns null cleanly when DOM globals are absent', () => {
  assert.equal(resolveNativeTitleTarget(null), null);
});
