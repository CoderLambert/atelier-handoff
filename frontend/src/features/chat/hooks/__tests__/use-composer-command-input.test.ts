/**
 * @file 验证会话命令临时输入与草稿恢复状态机的边界行为。
 * @implementation 覆盖 `/ -> /u -> / -> ""` 回删清空、`/plx -> /pl -> /plan` 纠错提交不回弹，以及已有普通草稿在临时 `/plan` 退出后正常恢复。
 * @updated 2026-12-10T08:35:00-08:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  nextComposerCommandState,
  shouldRestoreDraftOnCommandExit,
  type ComposerCommandOverride,
} from '../use-composer-command-input';

function createHarness(initialDraft = '') {
  let draft = initialDraft;
  let override: ComposerCommandOverride | undefined;

  const activeOverride = () =>
    override && override.previousDraft === draft ? override : undefined;

  return {
    get text() {
      return activeOverride()?.text ?? draft;
    },
    get draft() {
      return draft;
    },
    get transient() {
      return Boolean(activeOverride());
    },
    change(next: string) {
      const transition = nextComposerCommandState(activeOverride(), draft, next, true);
      override = transition.override;
      if (transition.writeDraft !== undefined) draft = transition.writeDraft;
    },
    pickPlan() {
      const current = activeOverride();
      override = {
        text: '/plan ',
        previousDraft: draft,
        pickedPlan: true,
        restorePreviousDraft: current
          ? current.restorePreviousDraft
          : shouldRestoreDraftOnCommandExit(draft),
      };
    },
    clear() {
      const shouldClearDraft = activeOverride()?.restorePreviousDraft === false;
      override = undefined;
      if (shouldClearDraft) draft = '';
    },
  };
}

test('deleting /u -> / -> empty clears the composer instead of reverting to /u', () => {
  const h = createHarness('');

  h.change('/');
  assert.equal(h.text, '/');
  assert.equal(h.transient, true);

  h.change('/u');
  assert.equal(h.text, '/u');
  assert.equal(h.draft, '/u');
  assert.equal(h.transient, false);

  h.change('/');
  assert.equal(h.text, '/');
  assert.equal(h.transient, true);

  h.change('');
  assert.equal(h.text, '');
  assert.equal(h.draft, '');
  assert.equal(h.transient, false);
});

test('correcting /plx -> /pl -> /plan and clearing empties draft instead of restoring /plx', () => {
  const h = createHarness('');

  h.change('/plx');
  assert.equal(h.draft, '/plx');

  h.change('/pl');
  assert.equal(h.text, '/pl');
  assert.equal(h.transient, true);

  h.change('/plan');
  assert.equal(h.text, '/plan');
  assert.equal(h.transient, true);

  h.clear();
  assert.equal(h.text, '');
  assert.equal(h.draft, '');
  assert.equal(h.transient, false);
});

test('preserves existing non-slash draft when picking or typing /plan and exiting or backspacing', () => {
  const h = createHarness('recover this draft');

  h.change('/pl');
  assert.equal(h.text, '/pl');
  assert.equal(h.transient, true);

  h.pickPlan();
  assert.equal(h.text, '/plan ');

  h.clear();
  assert.equal(h.text, 'recover this draft');
  assert.equal(h.draft, 'recover this draft');
  assert.equal(h.transient, false);

  // Backspacing a picked /plan back to empty also restores the preserved non-slash draft.
  h.pickPlan();
  h.change('/plan');
  h.change('');
  assert.equal(h.text, '');
  // Note: pickedPlan stays true while editing until clear(); non-picked transient restores draft on empty:
  h.clear();
  assert.equal(h.text, 'recover this draft');

  h.change('/plan');
  h.change('');
  assert.equal(h.text, 'recover this draft');
  assert.equal(h.draft, 'recover this draft');
});
