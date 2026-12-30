/**
 * @file 覆盖快捷键录制态标记（recording-state）在无 DOM 与模拟 DOM 环境下的同步行为。
 * @implementation 验证 setShortcutRecordingActive / isShortcutRecordingActive 正确切换模块状态与 document.documentElement.dataset.atelierShortcutRecording。
 * @updated 2026-12-27T03:25:00-06:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  SHORTCUT_RECORDING_DATASET_KEY,
  isShortcutRecordingActive,
  setShortcutRecordingActive,
} from '../recording-state';

test('shortcut recording state toggles cleanly without DOM', () => {
  setShortcutRecordingActive(false);
  assert.equal(isShortcutRecordingActive(), false);

  setShortcutRecordingActive(true);
  assert.equal(isShortcutRecordingActive(), true);

  setShortcutRecordingActive(false);
  assert.equal(isShortcutRecordingActive(), false);
});

test('shortcut recording state mirrors documentElement dataset flag when DOM is present', () => {
  const g = globalThis as { document?: { documentElement: { dataset: Record<string, string> } } };
  const prevDocument = g.document;
  const dataset: Record<string, string> = {};
  g.document = { documentElement: { dataset } };

  try {
    setShortcutRecordingActive(false);
    assert.equal(isShortcutRecordingActive(), false);
    assert.equal(dataset[SHORTCUT_RECORDING_DATASET_KEY], undefined);

    setShortcutRecordingActive(true);
    assert.equal(isShortcutRecordingActive(), true);
    assert.equal(dataset[SHORTCUT_RECORDING_DATASET_KEY], 'true');

    setShortcutRecordingActive(false);
    assert.equal(isShortcutRecordingActive(), false);
    assert.equal(dataset[SHORTCUT_RECORDING_DATASET_KEY], undefined);

    // External dataset marker also causes capture handlers to yield.
    dataset[SHORTCUT_RECORDING_DATASET_KEY] = 'true';
    assert.equal(isShortcutRecordingActive(), true);
  } finally {
    delete dataset[SHORTCUT_RECORDING_DATASET_KEY];
    if (prevDocument === undefined) {
      delete g.document;
    } else {
      g.document = prevDocument;
    }
  }
});
