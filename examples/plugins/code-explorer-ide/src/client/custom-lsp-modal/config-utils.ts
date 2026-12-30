/**
 * @file CustomLspModal 的表单草稿类型、参数解析与配置校验工具。
 * @implementation 从 CustomLspModal.tsx 拆分纯函数与类型，确保表单/JSON 双模式与预设填充复用同一套字段规范。
 * @updated 2026-12-29T23:44:00-08:00
 */
import type { CustomLspServerConfig } from '@atelier/plugin-sdk';
import type { PluginMessageKey } from '../i18n';

export type EditorMode = 'form' | 'json';

export interface CustomLspDraft {
  id: string;
  name: string;
  description: string;
  languageId: string;
  extensions: string;
  filenames: string;
  command: string;
  args: string;
  rootMarkers: string;
  requireRootMarker: boolean;
  enabled: boolean;
}

export type CustomLspPresetExtras = Pick<
  CustomLspServerConfig,
  'languageIdByExtension' | 'env' | 'initializationOptions' | 'settings' | 'initializeTimeoutMs'
>;

export function parseList(raw: string): string[] {
  return raw
    .split(/[\s,]+/u)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function parseArgs(raw: string): string[] {
  const result: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (/\s/u.test(ch)) {
      if (current.length > 0) {
        result.push(current);
        current = '';
      }
    } else {
      current += ch;
    }
  }
  if (current.length > 0) result.push(current);
  return result;
}

export function normalizeExtensions(raw: string): string[] {
  return parseList(raw).map((ext) => (ext.startsWith('.') ? ext : `.${ext}`));
}

export function buildInitialDraft(initial?: CustomLspServerConfig | null): CustomLspDraft {
  return {
    id: initial?.id ?? 'custom.',
    name: initial?.name ?? '',
    description: initial?.description ?? '',
    languageId: initial?.languageId ?? '',
    extensions: (initial?.extensions ?? []).join(', '),
    filenames: (initial?.filenames ?? []).join(', '),
    command: initial?.command ?? '',
    args: (initial?.args ?? []).join(' '),
    rootMarkers: (initial?.rootMarkers ?? ['.git']).join(', '),
    requireRootMarker: initial?.requireRootMarker ?? false,
    enabled: initial?.enabled ?? true,
  };
}

export function extractPresetExtras(
  config?: CustomLspServerConfig | null,
  clone = false,
): CustomLspPresetExtras {
  if (!config) return {};
  return {
    ...(config.languageIdByExtension
      ? {
          languageIdByExtension: clone
            ? { ...config.languageIdByExtension }
            : config.languageIdByExtension,
        }
      : {}),
    ...(config.env ? { env: clone ? { ...config.env } : config.env } : {}),
    ...(config.initializationOptions
      ? {
          initializationOptions: clone
            ? { ...config.initializationOptions }
            : config.initializationOptions,
        }
      : {}),
    ...(config.settings ? { settings: clone ? { ...config.settings } : config.settings } : {}),
    ...(config.initializeTimeoutMs ? { initializeTimeoutMs: config.initializeTimeoutMs } : {}),
  };
}

export function buildConfigFromDraft(
  draft: CustomLspDraft,
  presetExtras: CustomLspPresetExtras,
  t: (key: PluginMessageKey) => string,
): CustomLspServerConfig | { error: string } {
  const id = draft.id.trim();
  const name = draft.name.trim();
  const languageId = draft.languageId.trim().toLowerCase();
  const command = draft.command.trim();
  const extensions = normalizeExtensions(draft.extensions);
  const filenames = parseList(draft.filenames);
  const args = parseArgs(draft.args);
  const rootMarkers = parseList(draft.rootMarkers);

  if (!/^custom\.[a-z0-9][a-z0-9._-]{0,63}$/u.test(id)) {
    return { error: t('customLsp.errInvalidId') };
  }
  if (!name || !languageId || !command) {
    return { error: t('customLsp.errRequiredFields') };
  }
  if (extensions.length === 0 && filenames.length === 0) {
    return { error: t('customLsp.errExtensionsRequired') };
  }

  return {
    id,
    name,
    ...(draft.description.trim() ? { description: draft.description.trim() } : {}),
    enabled: draft.enabled,
    languageId,
    extensions,
    filenames,
    command,
    args,
    rootMarkers: rootMarkers.length > 0 ? rootMarkers : ['.git'],
    requireRootMarker: draft.requireRootMarker,
    ...presetExtras,
  };
}

export function buildFallbackJsonTemplate(draft: CustomLspDraft): string {
  return JSON.stringify(
    {
      id: draft.id.trim() || 'custom.example',
      name: draft.name.trim() || 'Example LSP',
      enabled: true,
      languageId: draft.languageId.trim() || 'example',
      extensions: normalizeExtensions(draft.extensions),
      filenames: parseList(draft.filenames),
      command: draft.command.trim() || 'example-lsp',
      args: parseArgs(draft.args),
      rootMarkers: parseList(draft.rootMarkers),
      requireRootMarker: draft.requireRootMarker,
    },
    null,
    2,
  );
}
