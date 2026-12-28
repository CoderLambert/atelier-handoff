/**
 * @file examples/plugins/code-explorer-ide/src/client/i18n/format.ts
 * @implementation Code Explorer IDE 双语词典合并与占位符格式化。
 * @updated 2026-12-28T12:41:00-08:00
 */

import { EN_CORE_MESSAGES } from './en-core.js';
import { EN_PANELS_MESSAGES } from './en-panels.js';
import { ZH_CORE_MESSAGES } from './zh-core.js';
import { ZH_PANELS_MESSAGES } from './zh-panels.js';
export type PluginLocale = 'en' | 'zh';

const EN_MESSAGES = {
  ...EN_CORE_MESSAGES,
  ...EN_PANELS_MESSAGES,
} as const;

export type PluginMessageKey = keyof typeof EN_MESSAGES;

const ZH_MESSAGES: Record<PluginMessageKey, string> = {
  ...ZH_CORE_MESSAGES,
  ...ZH_PANELS_MESSAGES,
};

export const PLUGIN_I18N_DICTIONARIES: Readonly<
  Record<PluginLocale, Record<PluginMessageKey, string>>
> = {
  en: EN_MESSAGES,
  zh: ZH_MESSAGES,
};

export function formatPluginMessage(
  locale: PluginLocale,
  key: PluginMessageKey,
  params?: Readonly<Record<string, string | number>>,
): string {
  const template = PLUGIN_I18N_DICTIONARIES[locale][key] ?? EN_MESSAGES[key];
  if (!params) return template;
  return template.replace(/\{([a-zA-Z0-9_]+)\}/gu, (_match, name: string) =>
    params[name] !== undefined ? String(params[name]) : `{${name}}`,
  );
}
