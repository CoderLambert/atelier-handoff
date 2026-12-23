/**
 * @file 基于 shared/lsp/language-descriptors.ts 与 monaco-builtin-languages.ts 单源派生四级词法识别、动态 LSP 规则匹配与语法触发字符。
 * @implementation 零 Node/React 依赖纯逻辑模块，供服务端 LSP 适配器注册表、前端 Monaco/Shiki 桥接与插件共同消费。
 * @updated 2026-12-22T20:30:00-08:00
 */
import { LANGUAGE_DESCRIPTORS, type LanguageDescriptor } from './language-descriptors.js';
import {
  MONACO_BUILTIN_LANGUAGE_IDS,
  resolveMonacoBuiltinAlias,
  resolveMonacoBuiltinLanguageId,
} from './monaco-builtin-languages.js';

export interface DynamicLspLanguageRule {
  readonly languageId: string;
  readonly languageIdByExtension?: Readonly<Record<string, string>>;
  readonly extensions: readonly string[];
  readonly filenames?: readonly string[];
}

export interface ResolveMonacoLanguageOptions {
  readonly dynamicRules?: readonly DynamicLspLanguageRule[];
  readonly fileAssociations?: Readonly<Record<string, string>>;
}

function collectExtensions(languageIds: readonly string[]): readonly string[] {
  const idSet = new Set(languageIds);
  return LANGUAGE_DESCRIPTORS.filter((d) => idSet.has(d.lspLanguageId)).flatMap(
    (d) => d.extensions,
  );
}

export const TS_JS_LANGUAGE_IDS = [
  'typescript',
  'typescriptreact',
  'javascript',
  'javascriptreact',
] as const;
export const PYTHON_LANGUAGE_IDS = ['python'] as const;
export const GO_LANGUAGE_IDS = ['go'] as const;
export const RUST_LANGUAGE_IDS = ['rust'] as const;
export const HTML_LANGUAGE_IDS = ['html'] as const;
export const CSS_LANGUAGE_IDS = ['css', 'scss', 'less'] as const;
export const JSON_LANGUAGE_IDS = ['json', 'jsonc'] as const;
export const YAML_LANGUAGE_IDS = ['yaml'] as const;
export const CPP_LANGUAGE_IDS = ['c', 'cpp'] as const;
export const JAVA_LANGUAGE_IDS = ['java'] as const;

export const TS_JS_EXTENSIONS = collectExtensions(TS_JS_LANGUAGE_IDS);
export const PYTHON_EXTENSIONS = collectExtensions(PYTHON_LANGUAGE_IDS);
export const GO_EXTENSIONS = collectExtensions(GO_LANGUAGE_IDS);
export const RUST_EXTENSIONS = collectExtensions(RUST_LANGUAGE_IDS);
export const HTML_EXTENSIONS = collectExtensions(HTML_LANGUAGE_IDS);
export const CSS_EXTENSIONS = collectExtensions(CSS_LANGUAGE_IDS);
export const JSON_EXTENSIONS = collectExtensions(JSON_LANGUAGE_IDS);
export const YAML_EXTENSIONS = collectExtensions(YAML_LANGUAGE_IDS);
export const CPP_EXTENSIONS = collectExtensions(CPP_LANGUAGE_IDS);
export const JAVA_EXTENSIONS = collectExtensions(JAVA_LANGUAGE_IDS);

export const BACKEND_LSP_LANGUAGE_IDS: readonly string[] = LANGUAGE_DESCRIPTORS.filter(
  (d) => d.backendLsp,
).map((d) => d.lspLanguageId);

export const MONACO_BACKEND_LSP_LANGUAGES: readonly string[] = Array.from(
  new Set(LANGUAGE_DESCRIPTORS.filter((d) => d.backendLsp).map((d) => d.monacoLanguageId)),
);

export const MONACO_FORMATTABLE_LANGUAGES: readonly string[] = Array.from(
  new Set(LANGUAGE_DESCRIPTORS.filter((d) => d.formattable).map((d) => d.monacoLanguageId)),
);

export const SHIKI_FALLBACK_LANGUAGES: readonly string[] = Array.from(
  new Set(LANGUAGE_DESCRIPTORS.filter((d) => d.shikiFallback).map((d) => d.monacoLanguageId)),
);

export const LSP_LANGUAGE_TO_MONACO: Readonly<Record<string, string>> = Object.fromEntries(
  LANGUAGE_DESCRIPTORS.map((d) => [d.lspLanguageId, d.monacoLanguageId]),
);

const MONACO_BACKEND_LSP_LANGUAGE_SET = new Set<string>(MONACO_BACKEND_LSP_LANGUAGES);

const EXTENSION_TO_DESCRIPTOR = new Map<string, LanguageDescriptor>();
const FILENAME_TO_DESCRIPTOR = new Map<string, LanguageDescriptor>();
const FILENAME_SUFFIX_ENTRIES: Array<readonly [string, LanguageDescriptor]> = [];
const FILENAME_PREFIX_ENTRIES: Array<readonly [string, LanguageDescriptor]> = [];
const ALIAS_TO_MONACO = new Map<string, string>();
const MONACO_TO_TRIGGERS = new Map<string, readonly string[]>();
const MONACO_TO_SHIKI_GRAMMAR = new Map<string, string>();

for (const descriptor of LANGUAGE_DESCRIPTORS) {
  for (const ext of descriptor.extensions) {
    const key = ext.toLowerCase();
    if (!EXTENSION_TO_DESCRIPTOR.has(key)) {
      EXTENSION_TO_DESCRIPTOR.set(key, descriptor);
    }
  }
  for (const filename of descriptor.filenames ?? []) {
    const key = filename.toLowerCase();
    if (!FILENAME_TO_DESCRIPTOR.has(key)) {
      FILENAME_TO_DESCRIPTOR.set(key, descriptor);
    }
  }
  for (const suffix of descriptor.filenameSuffixes ?? []) {
    FILENAME_SUFFIX_ENTRIES.push([suffix.toLowerCase(), descriptor]);
  }
  for (const prefix of descriptor.filenamePrefixes ?? []) {
    FILENAME_PREFIX_ENTRIES.push([prefix.toLowerCase(), descriptor]);
  }
  ALIAS_TO_MONACO.set(descriptor.lspLanguageId.toLowerCase(), descriptor.monacoLanguageId);
  ALIAS_TO_MONACO.set(descriptor.monacoLanguageId.toLowerCase(), descriptor.monacoLanguageId);
  for (const alias of descriptor.aliases ?? []) {
    const key = alias.toLowerCase();
    if (!ALIAS_TO_MONACO.has(key)) {
      ALIAS_TO_MONACO.set(key, descriptor.monacoLanguageId);
    }
  }
  if (descriptor.triggerCharacters && !MONACO_TO_TRIGGERS.has(descriptor.monacoLanguageId)) {
    MONACO_TO_TRIGGERS.set(descriptor.monacoLanguageId, descriptor.triggerCharacters);
  }
  const grammarId =
    descriptor.shikiGrammar ?? (descriptor.shikiFallback ? descriptor.monacoLanguageId : undefined);
  const monacoKey = descriptor.monacoLanguageId.toLowerCase();
  if (grammarId && !MONACO_TO_SHIKI_GRAMMAR.has(monacoKey)) {
    MONACO_TO_SHIKI_GRAMMAR.set(monacoKey, grammarId);
  }
}

FILENAME_SUFFIX_ENTRIES.sort((a, b) => b[0].length - a[0].length);
FILENAME_PREFIX_ENTRIES.sort((a, b) => b[0].length - a[0].length);

export function extractFileBasename(filePath: string): string {
  const normalized = filePath.trim();
  const slashIdx = Math.max(normalized.lastIndexOf('/'), normalized.lastIndexOf('\\'));
  return slashIdx >= 0 ? normalized.slice(slashIdx + 1) : normalized;
}

function extractLowerExtensionFromBasename(base: string): string {
  const dotIdx = base.lastIndexOf('.');
  if (dotIdx <= 0) return '';
  return base.slice(dotIdx).toLowerCase();
}

function normalizeLanguageAlias(language: string): string {
  const lower = language.trim().toLowerCase();
  return ALIAS_TO_MONACO.get(lower) ?? resolveMonacoBuiltinAlias(lower) ?? lower;
}

function resolveFileAssociation(
  basename: string,
  fileAssociations?: Readonly<Record<string, string>>,
): string | null {
  if (!fileAssociations) return null;
  const lowerBase = basename.toLowerCase();
  const ext = extractLowerExtensionFromBasename(basename);
  let suffixMatch: { len: number; lang: string } | null = null;

  for (const [pattern, target] of Object.entries(fileAssociations)) {
    const pat = pattern.trim().toLowerCase();
    const lang = target.trim();
    if (!pat || !lang) continue;
    if (pat === lowerBase) {
      return normalizeLanguageAlias(lang);
    }
    if (pat.startsWith('*.')) {
      const suffix = pat.slice(1);
      if (lowerBase.length > suffix.length && lowerBase.endsWith(suffix)) {
        if (!suffixMatch || suffix.length > suffixMatch.len) {
          suffixMatch = { len: suffix.length, lang };
        }
      }
    } else if (pat.startsWith('.') && ext === pat) {
      if (!suffixMatch || pat.length > suffixMatch.len) {
        suffixMatch = { len: pat.length, lang };
      }
    }
  }
  return suffixMatch ? normalizeLanguageAlias(suffixMatch.lang) : null;
}

export function resolveDynamicRuleLanguageId(
  filePath: string,
  dynamicRules?: readonly DynamicLspLanguageRule[],
): string | null {
  if (!dynamicRules || dynamicRules.length === 0) return null;
  const base = extractFileBasename(filePath);
  if (!base) return null;
  const lowerBase = base.toLowerCase();
  const ext = extractLowerExtensionFromBasename(base);

  for (const rule of dynamicRules) {
    if (rule.filenames?.some((fn) => fn.toLowerCase() === lowerBase)) {
      return (ext && rule.languageIdByExtension?.[ext]) || rule.languageId;
    }
    if (ext && rule.extensions.some((item) => item.toLowerCase() === ext)) {
      const override = rule.languageIdByExtension
        ? Object.entries(rule.languageIdByExtension).find(([k]) => k.toLowerCase() === ext)?.[1]
        : undefined;
      return override ?? rule.languageId;
    }
  }
  return null;
}

export function resolveLanguageDescriptor(filePath: string): LanguageDescriptor | null {
  const base = extractFileBasename(filePath);
  if (!base) return null;
  const lowerBase = base.toLowerCase();

  // 1. Exact filename match (e.g. nginx.conf, Dockerfile, .dockerfile, .env, .gitignore)
  const byFilename = FILENAME_TO_DESCRIPTOR.get(lowerBase);
  if (byFilename) return byFilename;

  // 2. Compound filename suffix match (e.g. site.nginx.conf takes precedence over generic .conf)
  for (const [suffix, descriptor] of FILENAME_SUFFIX_ENTRIES) {
    if (lowerBase.length > suffix.length && lowerBase.endsWith(suffix)) {
      return descriptor;
    }
  }

  // 3. Standard extension match (e.g. prod.dockerfile, Makefile.toml, app.ini, redis.conf)
  const ext = extractLowerExtensionFromBasename(base);
  if (ext) {
    const byExt = EXTENSION_TO_DESCRIPTOR.get(ext);
    if (byExt) return byExt;
  }

  // 4. Filename prefix match for variant config names (e.g. .env.local, Dockerfile.dev, Caddyfile.prod)
  for (const [prefix, descriptor] of FILENAME_PREFIX_ENTRIES) {
    if (lowerBase.length > prefix.length && lowerBase.startsWith(prefix)) {
      return descriptor;
    }
  }

  return null;
}

export function resolveShikiGrammarId(monacoLanguageId: string): string | null {
  const key = monacoLanguageId.trim().toLowerCase();
  if (!key) return null;
  return MONACO_TO_SHIKI_GRAMMAR.get(key) ?? null;
}

export function resolveLspLanguageId(
  filePath: string,
  dynamicRules?: readonly DynamicLspLanguageRule[],
): string | null {
  const descriptor = resolveLanguageDescriptor(filePath);
  if (descriptor?.backendLsp) return descriptor.lspLanguageId;
  return resolveDynamicRuleLanguageId(filePath, dynamicRules);
}

export function resolveExtensionLanguageId(
  filePath?: string,
  fallback?: string,
  dynamicRules?: readonly DynamicLspLanguageRule[],
): string | null {
  if (filePath) {
    const descriptor = resolveLanguageDescriptor(filePath);
    if (descriptor) return descriptor.lspLanguageId;
    const dynamic = resolveDynamicRuleLanguageId(filePath, dynamicRules);
    if (dynamic) return dynamic;
    const builtin = resolveMonacoBuiltinLanguageId(extractFileBasename(filePath));
    if (builtin) return builtin;
  }
  const normalizedFallback = (fallback ?? '').trim().toLowerCase();
  return normalizedFallback || null;
}

export function resolveMonacoLanguageId(
  filePath?: string,
  explicitLanguage?: string,
  options?: ResolveMonacoLanguageOptions,
): string {
  const lowerExplicit = (explicitLanguage ?? '').trim().toLowerCase();
  if (lowerExplicit && lowerExplicit !== 'text' && lowerExplicit !== 'plaintext') {
    return normalizeLanguageAlias(lowerExplicit);
  }
  if (filePath) {
    const base = extractFileBasename(filePath);
    if (base) {
      // Level 0: user file association override
      const associated = resolveFileAssociation(base, options?.fileAssociations);
      if (associated) return associated;

      // Level 1 & 3: static LANGUAGE_DESCRIPTORS (built-in LSP + curated Shiki)
      const descriptor = resolveLanguageDescriptor(filePath);
      if (descriptor) return descriptor.monacoLanguageId;

      // Level 2: Monaco 0.58 built-in Monarch languages
      const builtin = resolveMonacoBuiltinLanguageId(base);
      if (builtin) return builtin;

      // Fallback to dynamic custom LSP rule languageId only for unknown extensions
      const dynamic = resolveDynamicRuleLanguageId(filePath, options?.dynamicRules);
      if (dynamic) return normalizeLanguageAlias(dynamic);
    }
  }
  return 'plaintext';
}

export function getLanguageTriggerCharacters(monacoLanguageId: string): readonly string[] {
  return MONACO_TO_TRIGGERS.get(monacoLanguageId.trim().toLowerCase()) ?? ['.'];
}

export function isBackendLspSupported(
  filePath?: string,
  monacoLanguage?: string,
  dynamicRules?: readonly DynamicLspLanguageRule[],
): boolean {
  if (monacoLanguage && MONACO_BACKEND_LSP_LANGUAGE_SET.has(monacoLanguage.trim().toLowerCase())) {
    return true;
  }
  if (filePath && resolveLspLanguageId(filePath, dynamicRules) !== null) {
    return true;
  }
  return false;
}

export function listAvailableLanguageIds(
  dynamicRules?: readonly DynamicLspLanguageRule[],
): readonly string[] {
  const ids = new Set<string>(['plaintext']);
  for (const d of LANGUAGE_DESCRIPTORS) ids.add(d.monacoLanguageId);
  for (const id of MONACO_BUILTIN_LANGUAGE_IDS) ids.add(id);
  for (const r of dynamicRules ?? []) {
    if (r.languageId.trim()) ids.add(r.languageId.trim().toLowerCase());
  }
  return Array.from(ids).sort();
}
