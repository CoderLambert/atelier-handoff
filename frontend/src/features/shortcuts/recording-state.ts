/**
 * @file 提供全局快捷键录制态标记，供 window capture 监听器在录制期间让出按键事件。
 * @implementation 同时维护模块布尔态与 document.documentElement.dataset.atelierShortcutRecording，兼容浏览器 DOM 与无 DOM 单元测试环境。
 * @updated 2026-12-27T03:25:00-06:00
 */
export const SHORTCUT_RECORDING_DATASET_KEY = 'atelierShortcutRecording';

let recordingActive = false;

export function setShortcutRecordingActive(active: boolean): void {
  recordingActive = active;
  if (typeof document !== 'undefined' && document.documentElement) {
    if (active) {
      document.documentElement.dataset[SHORTCUT_RECORDING_DATASET_KEY] = 'true';
    } else {
      delete document.documentElement.dataset[SHORTCUT_RECORDING_DATASET_KEY];
    }
  }
}

export function isShortcutRecordingActive(): boolean {
  if (recordingActive) return true;
  if (typeof document !== 'undefined' && document.documentElement) {
    return document.documentElement.dataset[SHORTCUT_RECORDING_DATASET_KEY] === 'true';
  }
  return false;
}
