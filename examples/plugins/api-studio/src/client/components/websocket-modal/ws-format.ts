/**
 * @file 提供 WebSocket 实时调试弹窗的纯格式化、正整数解析与转录文件下载工具。
 * @implementation 隔离时间戳/字节格式化、JSON 美化与 Blob 下载触发逻辑。
 * @updated 2026-12-26T20:05:00-08:00
 */
import type { KeyValueRow, WsSavedSession } from '../../../shared/types.js';

export function makeHeaderRow(): KeyValueRow {
  return {
    id: `wsh-${Math.random().toString(36).slice(2, 8)}`,
    key: '',
    value: '',
    enabled: true,
  };
}

export function formatTimeMs(iso: string): string {
  try {
    const d = new Date(iso);
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    const ss = String(d.getSeconds()).padStart(2, '0');
    const ms = String(d.getMilliseconds()).padStart(3, '0');
    return `${hh}:${mm}:${ss}.${ms}`;
  } catch {
    return iso;
  }
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function tryPrettyJson(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return raw;
  try {
    return JSON.stringify(JSON.parse(trimmed), null, 2);
  } catch {
    return raw;
  }
}

export function parsePositiveInt(raw: string, fallback: number): number {
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function triggerFileDownload(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export interface SavedSessionOption {
  compositeKey: string;
  collectionId: string;
  collectionName: string;
  session: WsSavedSession;
}
