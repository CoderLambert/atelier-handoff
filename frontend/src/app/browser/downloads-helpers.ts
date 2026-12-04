/**
 * @file 提供浏览器下载列表的类型定义、状态文案键映射与无状态格式化辅助函数。
 * @implementation 剥离下载进度计算、文件名提取与焦点恢复逻辑，保持 BrowserDownloads 组件聚焦交互与渲染。
 * @updated 2026-12-03T23:35:00-06:00
 */
import type { DesktopBrowserAction, DesktopBrowserDownload } from '@shared/desktop/browser';
import type { browser } from '@shared/i18n/catalogs/browser';
import type { UiLocale } from '@shared/i18n/locale';
import { getTranslator } from '@/i18n';
import { formatBytes } from '@/utils/format';

export type DownloadAction = Extract<
  DesktopBrowserAction,
  'reveal-download' | 'cancel-download' | 'open-download-directory' | 'open-download'
>;

export type DownloadNotice =
  | { kind: 'finished'; downloads: DesktopBrowserDownload[] }
  | { kind: 'command'; action: Exclude<DownloadAction, 'cancel-download'> };

export const statusKeys = {
  progressing: 'downloads.status.progressing',
  completed: 'downloads.status.completed',
  cancelled: 'downloads.status.cancelled',
  interrupted: 'downloads.status.interrupted',
} as const satisfies Record<DesktopBrowserDownload['status'], keyof typeof browser>;

export const commandNoticeKeys = {
  'reveal-download': 'downloads.revealed',
  'open-download': 'downloads.openRequested',
  'open-download-directory': 'downloads.directoryOpened',
} as const satisfies Record<Exclude<DownloadAction, 'cancel-download'>, keyof typeof browser>;

export function downloadBytes(bytes: number, locale: UiLocale) {
  return formatBytes(bytes, locale, true);
}

export function downloadName(download: DesktopBrowserDownload) {
  return download.path.split(/[\\/]/).at(-1) || download.filename;
}

export function downloadProgress(download: DesktopBrowserDownload, locale: UiLocale) {
  const t = getTranslator('browser');
  const received = downloadBytes(download.receivedBytes, locale);
  if (download.totalBytes <= 0) return t('downloads.progressUnknown', { received });
  const percent = Math.min(100, Math.floor((download.receivedBytes / download.totalBytes) * 100));
  return t('downloads.progress', {
    percent: (percent / 100).toLocaleString(locale, { style: 'percent', maximumFractionDigits: 0 }),
    received,
    total: downloadBytes(download.totalBytes, locale),
  });
}

export function focusPreviewBack(button: HTMLButtonElement | null) {
  button?.focus();
}
