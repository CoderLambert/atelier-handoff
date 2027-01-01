/**
 * @file 映射 Codex 原生权限和推理强度的显示词条。
 * @implementation 旧会话无原生授权时按只读展示，运行、队列与草稿复用同一套词条。
 * @updated 2027-01-01T19:35:00+08:00
 */
import type { CodexAccess, CodexEffort } from '@shared/sessions/interop/codex';
export function accessLabel(access?: CodexAccess) {
  return access === 'full-access' ? 'codexFull' : access === 'auto' ? 'codexAuto' : 'readonly';
}
const labels = {
  none: 'effortNone',
  minimal: 'effortMinimal',
  low: 'effortLow',
  medium: 'effortMedium',
  high: 'effortHigh',
  xhigh: 'effortXhigh',
  max: 'effortMax',
  ultra: 'effortUltra',
  persistent: 'effortPersistent',
} as const satisfies Record<CodexEffort, string>;
export function effortLabel(effort?: CodexEffort) {
  return effort ? labels[effort] : 'codexDefault';
}
