/**
 * @file 聚合跨端共享的声明式模型提供商目录并提供统一查询辅助。
 * @implementation 静态汇总火山方舟、国内主流、本地推理与国际主流提供商声明，供前端设置预设与服务端 models.dev 路由解析共用同一份真源，并提供静态兜底模型解析。
 * @updated 2026-12-25T15:05:00+08:00
 */
import { CHINA_CATALOG_ENTRIES } from './china.js';
import { GLOBAL_CATALOG_ENTRIES } from './global.js';
import { LOCAL_CATALOG_ENTRIES } from './local.js';
import type { ProviderCatalogEntry, ProviderHostRule } from './types.js';
import {
  ARK_PLAN_BASE_URL,
  ARK_PLAN_MODELS,
  VOLCENGINE_BASE_URL,
  VOLCENGINE_CATALOG_ENTRIES,
} from './volcengine.js';

export type { ProviderCatalogCategory, ProviderCatalogEntry, ProviderHostRule } from './types.js';
export { DASHSCOPE_BASE_URL } from './china.js';
export { OLLAMA_BASE_URL } from './local.js';
export { ARK_PLAN_BASE_URL, ARK_PLAN_MODELS, VOLCENGINE_BASE_URL };

export const PROVIDER_CATALOG = [
  ...VOLCENGINE_CATALOG_ENTRIES,
  ...CHINA_CATALOG_ENTRIES,
  ...LOCAL_CATALOG_ENTRIES,
  ...GLOBAL_CATALOG_ENTRIES,
] as const satisfies readonly ProviderCatalogEntry[];

export type ProviderPresetKey = (typeof PROVIDER_CATALOG)[number]['presetKey'];

// Additional well-known upstream host rules for endpoints users add manually (e.g. Moonshot).
const EXTRA_HOST_RULES: readonly ProviderHostRule[] = [
  {
    hostPattern: /(?:^|\.)moonshot\.cn$/iu,
    planPathPattern: /\/(?:coding|plan)(?:\/|$)/iu,
    planModelsDevIds: ['kimi-code-plan-cn', 'moonshotai-cn', 'moonshotai'],
    modelsDevIds: ['moonshotai-cn', 'moonshotai'],
  },
  {
    hostPattern: /(?:^|\.)moonshot\.ai$/iu,
    planPathPattern: /\/(?:coding|plan)(?:\/|$)/iu,
    planModelsDevIds: ['kimi-code-plan-global', 'moonshotai', 'moonshotai-cn'],
    modelsDevIds: ['moonshotai', 'moonshotai-cn'],
  },
];

export function getProviderCatalogEntry(presetKey: ProviderPresetKey): ProviderCatalogEntry {
  const entries: readonly ProviderCatalogEntry[] = PROVIDER_CATALOG;
  const entry = entries.find((item) => item.presetKey === presetKey);
  if (!entry) {
    throw new Error(`Unknown provider preset: ${presetKey}`);
  }
  return entry;
}

export function findProviderCatalogEntryById(
  providerId: string | undefined,
): ProviderCatalogEntry | undefined {
  const normalized = providerId?.trim().toLowerCase();
  if (!normalized) return undefined;
  const entries: readonly ProviderCatalogEntry[] = PROVIDER_CATALOG;
  return entries.find(
    (entry) =>
      entry.presetKey === normalized ||
      entry.defaultId === normalized ||
      entry.aliases?.some((alias) => alias === normalized),
  );
}

/**
 * Resolves ranked models.dev provider IDs from the shared provider catalog
 * using endpoint hostname/path rules first, followed by provider ID/alias lookup.
 */
export function resolveCatalogModelsDevIds(params: {
  providerId?: string;
  host?: string;
  pathname?: string;
}): string[] {
  const ranked: string[] = [];
  const push = (id: string) => {
    if (id && !ranked.includes(id)) ranked.push(id);
  };

  if (params.host) {
    const host = params.host.toLowerCase();
    const path = (params.pathname ?? '').toLowerCase();
    const entries: readonly ProviderCatalogEntry[] = PROVIDER_CATALOG;
    const allHostRules: ProviderHostRule[] = [
      ...entries.flatMap((entry) => entry.hostRules ?? []),
      ...EXTRA_HOST_RULES,
    ];
    for (const rule of allHostRules) {
      if (!rule.hostPattern.test(host)) continue;
      const ids =
        rule.planPathPattern && rule.planModelsDevIds && rule.planPathPattern.test(path)
          ? rule.planModelsDevIds
          : rule.modelsDevIds;
      for (const id of ids) push(id);
    }
  }

  const byId = findProviderCatalogEntryById(params.providerId);
  if (byId) {
    for (const id of byId.modelsDevIds) push(id);
  }
  return ranked;
}

/**
 * Resolves the current catalog static fallback model IDs for an endpoint, so
 * already-saved provider configs pick up catalog updates (e.g. new fallback
 * entries) without re-saving the provider preset.
 */
export function resolveCatalogFallbackModels(params: {
  providerId?: string;
  host?: string;
  pathname?: string;
}): string[] {
  const byId = findProviderCatalogEntryById(params.providerId);
  if (byId?.fallbackModels?.length) return [...byId.fallbackModels];

  if (!params.host) return [];
  const host = params.host.toLowerCase();
  const path = (params.pathname ?? '').toLowerCase();
  const entries: readonly ProviderCatalogEntry[] = PROVIDER_CATALOG;
  for (const entry of entries) {
    if (!entry.fallbackModels?.length) continue;
    for (const rule of entry.hostRules ?? []) {
      if (!rule.hostPattern.test(host)) continue;
      // Host fallback only applies to plan/coding endpoints; custom endpoints
      // matched only by host keep their user-configured model list untouched.
      if (!rule.planPathPattern?.test(path)) continue;
      return [...entry.fallbackModels];
    }
  }
  return [];
}
