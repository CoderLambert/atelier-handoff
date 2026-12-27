/**
 * @file API Studio 客户端中英双语 i18n 入口。
 * @implementation 聚合 i18n/zh.ts 与 i18n/en.ts 词典，导出 locale 检测、MESSAGES 与 createTranslator。
 * @updated 2026-12-26T19:35:00-08:00
 */
import { EN_MESSAGES } from './i18n/en.js';
import { ZH_MESSAGES } from './i18n/zh.js';

export type StudioLocale = 'zh' | 'en';

export function detectDefaultLocale(): StudioLocale {
  if (typeof navigator !== 'undefined' && typeof navigator.language === 'string') {
    return navigator.language.toLowerCase().startsWith('zh') ? 'zh' : 'en';
  }
  return 'zh';
}

export const MESSAGES = {
  zh: ZH_MESSAGES,
  en: EN_MESSAGES,
} as const;

export type StudioMessageKey = keyof (typeof MESSAGES)['en'];

export function createTranslator(locale: StudioLocale): (key: StudioMessageKey) => string {
  const dict = MESSAGES[locale] ?? MESSAGES.zh;
  return (key) => dict[key] ?? MESSAGES.en[key] ?? key;
}
