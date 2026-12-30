/**
 * @file 定义 Extensions 扩展侧边栏的筛选模型、状态映射、配置解析与自定义 LSP 表单转换纯函数。
 * @implementation 集中管理 FILTER_TABS（含独立代码片段分类）、filterExtensionItems、状态文案/色调映射及 settingsSchema 默认值解析。
 * @updated 2026-12-30T02:18:00-08:00
 */
import type { CustomLspServerConfig, EditorExtensionRuntimeItem } from '@atelier/plugin-sdk';
import type { PluginMessageKey } from '../i18n';

export type ExtensionFilterTab = 'all' | 'recommended' | 'lsp' | 'snippets' | 'editor' | 'vim';

export const FILTER_TABS: readonly {
  readonly id: ExtensionFilterTab;
  readonly labelKey: PluginMessageKey;
}[] = [
  { id: 'all', labelKey: 'extensions.filterAll' },
  { id: 'recommended', labelKey: 'extensions.filterRecommended' },
  { id: 'lsp', labelKey: 'extensions.filterLsp' },
  { id: 'snippets', labelKey: 'extensions.filterSnippets' },
  { id: 'editor', labelKey: 'extensions.filterEditor' },
  { id: 'vim', labelKey: 'extensions.filterVim' },
];

export function isPluginMessageKey(
  key: string,
  dict: Readonly<Record<PluginMessageKey, string>>,
): key is PluginMessageKey {
  return Object.prototype.hasOwnProperty.call(dict, key);
}

export function getStatusTone(
  item: EditorExtensionRuntimeItem,
  isLocallyInstalling = false,
): 'ok' | 'warn' | 'err' | 'muted' | 'installing' {
  if (item.installState === 'installing' || isLocallyInstalling) return 'installing';
  if (!item.effectiveEnabled) return 'muted';
  if (item.manifest.kind === 'formatter') {
    if (item.installState === 'not-installed') return 'warn';
    if (item.installState === 'failed') return 'err';
    return 'ok';
  }
  if (item.manifest.kind !== 'lsp-server') return 'ok';
  if (item.installState === 'failed') return 'err';
  if (item.installState === 'not-installed') return 'muted';
  switch (item.runtimeState) {
    case 'ready':
    case 'idle':
      return 'ok';
    case 'starting':
      return 'warn';
    case 'unavailable':
    case 'broken':
      return 'err';
    default:
      return 'muted';
  }
}

export function getRuntimeLabelKey(
  item: EditorExtensionRuntimeItem,
  isLocallyInstalling = false,
): PluginMessageKey {
  if (item.installState === 'installing' || isLocallyInstalling) return 'extensions.installing';
  if (!item.effectiveEnabled) return 'extensions.statusDisabled';
  if (item.manifest.kind === 'formatter') {
    if (item.installState === 'not-installed') return 'extensions.statusMissingBinary';
    if (item.installState === 'failed') return 'extensions.statusError';
    return 'extensions.statusActive';
  }
  if (item.manifest.kind !== 'lsp-server') return 'extensions.statusActive';
  if (item.installState === 'failed') return 'extensions.statusError';
  if (item.installState === 'not-installed') return 'extensions.statusNotInstalled';
  switch (item.runtimeState) {
    case 'ready':
      return 'extensions.statusRunning';
    case 'starting':
      return 'extensions.statusStarting';
    case 'idle':
      return 'extensions.statusIdle';
    case 'unavailable':
      return 'extensions.statusMissingBinary';
    case 'broken':
      return 'extensions.statusError';
    default:
      return 'extensions.statusDisabled';
  }
}

export function getKindBadgeKey(
  kind: EditorExtensionRuntimeItem['manifest']['kind'],
): PluginMessageKey {
  switch (kind) {
    case 'lsp-server':
      return 'extensions.kindLsp';
    case 'snippet-pack':
      return 'extensions.kindSnippets';
    case 'formatter':
      return 'extensions.kindFormatter';
    case 'schema-catalog':
      return 'extensions.kindSchema';
    case 'vim-extension':
      return 'extensions.kindVim';
    default:
      return 'extensions.kindFeature';
  }
}

export function filterExtensionItems(
  items: readonly EditorExtensionRuntimeItem[],
  query: string,
  tab: ExtensionFilterTab,
  resolveText: (key: string) => string,
): readonly EditorExtensionRuntimeItem[] {
  const normalizedQuery = query.trim().toLowerCase();
  return items.filter((item) => {
    if (tab === 'recommended' && !item.recommended) return false;
    if (tab === 'lsp' && item.manifest.kind !== 'lsp-server') return false;
    if (tab === 'snippets' && item.manifest.kind !== 'snippet-pack') return false;
    if (tab === 'vim' && item.manifest.kind !== 'vim-extension') return false;
    if (
      tab === 'editor' &&
      (item.manifest.kind === 'lsp-server' ||
        item.manifest.kind === 'vim-extension' ||
        item.manifest.kind === 'snippet-pack')
    )
      return false;
    if (!normalizedQuery) return true;
    const name = resolveText(item.manifest.nameKey).toLowerCase();
    const desc = resolveText(item.manifest.descriptionKey).toLowerCase();
    const id = item.manifest.id.toLowerCase();
    const langs = item.manifest.languages.join(' ').toLowerCase();
    return (
      name.includes(normalizedQuery) ||
      desc.includes(normalizedQuery) ||
      id.includes(normalizedQuery) ||
      langs.includes(normalizedQuery)
    );
  });
}

export type SettingField = NonNullable<
  EditorExtensionRuntimeItem['manifest']['settingsSchema']
>[number];

export function resolveSettingValue(
  item: EditorExtensionRuntimeItem,
  field: SettingField,
): unknown {
  const raw = item.effectiveSettings[field.key];
  return raw !== undefined ? raw : field.defaultValue;
}

export function buildCustomServerConfig(item: EditorExtensionRuntimeItem): CustomLspServerConfig {
  const spec = item.manifest.launchSpec;
  return {
    id: item.manifest.id,
    name: item.manifest.nameKey,
    description: item.manifest.descriptionKey,
    enabled: item.globalEnabled,
    languageId: item.manifest.languages[0] ?? 'plaintext',
    extensions: [...(spec?.extensions ?? [])],
    filenames: [...(spec?.filenames ?? [])],
    command: spec?.binary ?? '',
    args: [...(spec?.args ?? [])],
    rootMarkers: [...(spec?.rootMarkers ?? ['.git'])],
    requireRootMarker: spec?.requireRootMarker ?? false,
    ...(spec?.languageIdByExtension
      ? { languageIdByExtension: { ...spec.languageIdByExtension } }
      : {}),
    ...(spec?.env ? { env: { ...spec.env } } : {}),
    ...(spec?.initializeTimeoutMs ? { initializeTimeoutMs: spec.initializeTimeoutMs } : {}),
    ...(spec?.initializationOptions
      ? { initializationOptions: { ...spec.initializationOptions } }
      : {}),
    ...(spec?.defaultSettings ? { settings: { ...spec.defaultSettings } } : {}),
  };
}
