/**
 * @file 管理内置桌面浏览器的默认主页地址读写与校验。
 * @implementation 默认指向 https://gemini.google.com/app，支持在浏览器设置中持久化自定义主页并一键恢复默认。
 * @updated 2026-12-26T02:18:00-06:00
 */
import {
  STORAGE_KEYS,
  readLocalStorageItem,
  removeLocalStorageItem,
  writeLocalStorageItem,
} from '@/app/storage-keys';
import {
  desktopBrowserDefaultUrl,
  desktopBrowserUrlSchema,
  resolveDesktopBrowserInput,
} from '@shared/desktop/browser';

const STORAGE_KEY = STORAGE_KEYS.desktopBrowserHomeUrl;

export function readBrowserHomeUrl(): string {
  const saved = readLocalStorageItem(STORAGE_KEY);
  if (saved && desktopBrowserUrlSchema.safeParse(saved).success) {
    return saved;
  }
  return desktopBrowserDefaultUrl;
}

export function normalizeBrowserHomeUrl(raw: string): string | null {
  const resolved = resolveDesktopBrowserInput(raw);
  if (!resolved) return null;
  const parsed = desktopBrowserUrlSchema.safeParse(resolved);
  return parsed.success ? parsed.data : null;
}

export function saveBrowserHomeUrl(raw: string): string | null {
  const normalized = normalizeBrowserHomeUrl(raw);
  if (!normalized) return null;
  writeLocalStorageItem(STORAGE_KEY, normalized);
  return normalized;
}

export function resetBrowserHomeUrl(): string {
  removeLocalStorageItem(STORAGE_KEY);
  return desktopBrowserDefaultUrl;
}
