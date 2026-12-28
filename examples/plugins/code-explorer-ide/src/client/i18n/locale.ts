/**
 * @file examples/plugins/code-explorer-ide/src/client/i18n/locale.ts
 * @implementation Code Explorer IDE 语言解析、宿主 lang 监听与 React Hook。
 * @updated 2026-12-28T12:41:00-08:00
 */

import { useCallback, useSyncExternalStore } from 'react';
import { formatPluginMessage, type PluginLocale, type PluginMessageKey } from './format.js';

export type { PluginLocale };

export function resolvePluginLocale(rawLang?: string | null): PluginLocale {
  const value = (
    rawLang ??
    (typeof document !== 'undefined' ? document.documentElement.lang : '') ??
    ''
  )
    .trim()
    .toLowerCase();
  if (value.startsWith('zh')) return 'zh';
  return 'en';
}

const localeListeners = new Set<() => void>();
let currentLocale: PluginLocale = resolvePluginLocale();
let langObserver: MutationObserver | null = null;

function ensureLangObserver(): void {
  if (langObserver || typeof document === 'undefined' || typeof MutationObserver === 'undefined') {
    return;
  }
  currentLocale = resolvePluginLocale();
  langObserver = new MutationObserver(() => {
    const next = resolvePluginLocale();
    if (next !== currentLocale) {
      currentLocale = next;
      for (const listener of localeListeners) {
        try {
          listener();
        } catch {
          // isolate individual subscriber errors
        }
      }
    }
  });
  langObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['lang'],
  });
}

function subscribeLocale(listener: () => void): () => void {
  ensureLangObserver();
  localeListeners.add(listener);
  return () => {
    localeListeners.delete(listener);
    if (localeListeners.size === 0 && langObserver) {
      langObserver.disconnect();
      langObserver = null;
    }
  };
}

function getLocaleSnapshot(): PluginLocale {
  return currentLocale;
}

export function usePluginI18n(): {
  readonly locale: PluginLocale;
  readonly t: (key: PluginMessageKey, params?: Readonly<Record<string, string | number>>) => string;
} {
  const locale = useSyncExternalStore(subscribeLocale, getLocaleSnapshot, () => 'en' as const);
  const t = useCallback(
    (key: PluginMessageKey, params?: Readonly<Record<string, string | number>>) =>
      formatPluginMessage(locale, key, params),
    [locale],
  );
  return { locale, t };
}
