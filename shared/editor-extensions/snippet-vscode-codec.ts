/**
 * @file 提供零依赖 JSONC 剥离、VS Code .code-snippets 双向转换与选区源码安全转义工具。
 * @implementation 线性状态机剥离单行/块注释与尾随逗号，归一 scope 语言别名，并区分“.code-snippets 导入保留占位符”与“源码选区全量转义”。
 * @updated 2026-12-30T05:17:00-08:00
 */
import { z } from 'zod';
import {
  MAX_SNIPPET_IMPORTS,
  MAX_SNIPPETS_PER_PACK,
  snippetImportSpecSchema,
  normalizeSnippetBody,
  normalizeSnippetPrefixes,
  SAFE_SNIPPET_PREFIX_REGEX,
  snippetPackFileSchema,
  type PluginSnippetItem,
  type SnippetPackFile,
} from './snippet-schema.js';
import { diagnoseSnippetPack, type SnippetDiagnostic } from './snippet-diagnostics.js';

const LANGUAGE_ALIAS_MAP: Readonly<Record<string, string>> = {
  ts: 'typescript',
  tsx: 'typescriptreact',
  js: 'javascript',
  jsx: 'javascriptreact',
  py: 'python',
  sh: 'shell',
  bash: 'shell',
  zsh: 'shell',
  yml: 'yaml',
  md: 'markdown',
  dockerfile: 'dockerfile',
  docker: 'dockerfile',
  ngx: 'nginx',
  conf: 'nginx',
};

export function normalizeLanguageAlias(raw: string): string {
  const lowered = raw.trim().toLowerCase();
  return LANGUAGE_ALIAS_MAP[lowered] ?? lowered;
}

/**
 * Strips // comments, /* block comments * /, and trailing commas outside string literals
 * in O(N) linear time without dependencies.
 */
export function stripJsoncCommentsAndTrailingCommas(input: string): string {
  let noComments = '';
  let inString = false;
  let escaped = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    const next = input[i + 1];

    if (inString) {
      noComments += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      noComments += ch;
      continue;
    }

    if (ch === '/' && next === '/') {
      i += 2;
      while (i < input.length && input[i] !== '\n') i++;
      if (i < input.length) noComments += '\n';
      continue;
    }

    if (ch === '/' && next === '*') {
      i += 2;
      while (i + 1 < input.length && !(input[i] === '*' && input[i + 1] === '/')) {
        if (input[i] === '\n') noComments += '\n';
        i++;
      }
      i++;
      continue;
    }

    noComments += ch;
  }

  // Strip trailing commas before } or ] outside strings
  let out = '';
  inString = false;
  escaped = false;
  for (let i = 0; i < noComments.length; i++) {
    const ch = noComments[i];
    if (inString) {
      out += ch;
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }
    if (ch === ',') {
      let j = i + 1;
      while (j < noComments.length && /\s/u.test(noComments[j] ?? '')) j++;
      if (noComments[j] === '}' || noComments[j] === ']') {
        continue;
      }
    }
    out += ch;
  }
  return out;
}

export interface ImportVsCodeSnippetsOptions {
  readonly packId: string;
  readonly name: string;
  readonly defaultLanguages: readonly string[];
}

export interface ImportVsCodeSnippetsResult {
  readonly pack: SnippetPackFile;
  readonly diagnostics: readonly SnippetDiagnostic[];
  readonly skippedCount: number;
}

function slugifyKey(raw: string, fallbackIndex: number): string {
  const slug = raw
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/gu, '-')
    .replace(/^-+|-+$/gu, '')
    .slice(0, 48);
  return slug || `item-${fallbackIndex}`;
}

export function importVsCodeSnippets(
  rawJsonc: string,
  options: ImportVsCodeSnippetsOptions,
): ImportVsCodeSnippetsResult {
  const cleaned = stripJsoncCommentsAndTrailingCommas(rawJsonc);
  const parsed: unknown = JSON.parse(cleaned);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('VS Code .code-snippets root must be a JSON object.');
  }

  const snippets: PluginSnippetItem[] = [];
  const usedIds = new Set<string>();
  const discoveredLanguages = new Set<string>(
    options.defaultLanguages.map((l) => normalizeLanguageAlias(l)).filter(Boolean),
  );
  let skippedCount = 0;
  let index = 0;

  for (const [entryName, rawEntry] of Object.entries(parsed)) {
    if (snippets.length >= MAX_SNIPPETS_PER_PACK) {
      skippedCount++;
      continue;
    }
    if (typeof rawEntry !== 'object' || rawEntry === null || Array.isArray(rawEntry)) {
      skippedCount++;
      continue;
    }
    const rec = rawEntry as Record<string, unknown>;
    const rawPrefix = rec.prefix;
    const rawBody = rec.body;
    if (
      (typeof rawPrefix !== 'string' && !Array.isArray(rawPrefix)) ||
      (typeof rawBody !== 'string' && !Array.isArray(rawBody))
    ) {
      skippedCount++;
      continue;
    }

    const prefixes = normalizeSnippetPrefixes(
      Array.isArray(rawPrefix) ? rawPrefix.map(String) : String(rawPrefix),
    ).filter((pref) => SAFE_SNIPPET_PREFIX_REGEX.test(pref));
    if (prefixes.length === 0) {
      skippedCount++;
      continue;
    }

    const bodyLines = Array.isArray(rawBody) ? rawBody.map(String) : String(rawBody);
    const rawScope = typeof rec.scope === 'string' ? rec.scope : undefined;
    const scope = rawScope
      ? [...new Set(rawScope.split(',').map(normalizeLanguageAlias).filter(Boolean))]
      : undefined;
    if (scope) {
      for (const lang of scope) discoveredLanguages.add(lang);
    }

    const description =
      typeof rec.description === 'string' && rec.description.trim().length > 0
        ? rec.description.trim().slice(0, 600)
        : undefined;
    const isFileTemplate = rec.isFileTemplate === true ? true : undefined;
    const parsedImports = Array.isArray(rec.imports)
      ? z.array(snippetImportSpecSchema).max(MAX_SNIPPET_IMPORTS).safeParse(rec.imports)
      : null;
    const imports =
      parsedImports?.success && parsedImports.data.length > 0 ? parsedImports.data : undefined;

    const baseId = `${options.packId}.${slugifyKey(entryName, index)}`;
    const uniqueId = usedIds.has(baseId) ? `${baseId}-${index}` : baseId;
    usedIds.add(uniqueId);

    snippets.push({
      id: uniqueId,
      prefix: prefixes.length === 1 ? (prefixes[0] ?? 'snippet') : [...prefixes],
      body: bodyLines,
      detail: entryName.trim().slice(0, 120) || prefixes[0],
      ...(description ? { description } : {}),
      ...(scope && scope.length > 0 ? { scope } : {}),
      ...(isFileTemplate ? { isFileTemplate } : {}),
      ...(imports ? { imports } : {}),
      source: {
        origin: 'vscode-import',
        updatedAt: new Date().toISOString(),
      },
    });
    index++;
  }

  const languages = [...discoveredLanguages];
  const pack = snippetPackFileSchema.parse({
    schemaVersion: 2,
    id: options.packId,
    name: options.name,
    languages: languages.length > 0 ? languages : ['plaintext'],
    enabled: true,
    snippets,
  });

  const diagnostics = diagnoseSnippetPack(pack, []);
  return { pack, diagnostics, skippedCount };
}

export function exportToVsCodeSnippets(
  pack: Pick<SnippetPackFile, 'languages' | 'snippets'>,
): string {
  const out: Record<string, Record<string, unknown>> = {};
  for (const snippet of pack.snippets) {
    if (snippet.disabled) continue;
    const key =
      snippet.detail ?? snippet.id ?? normalizeSnippetPrefixes(snippet.prefix)[0] ?? 'Snippet';
    const uniqueKey = key in out && snippet.id ? `${key} (${snippet.id})` : key;
    const body = normalizeSnippetBody(snippet.body).split('\n');
    const scope = snippet.scope && snippet.scope.length > 0 ? snippet.scope : pack.languages;
    out[uniqueKey] = {
      prefix: snippet.prefix,
      scope: scope.join(','),
      body,
      ...(snippet.description ? { description: snippet.description } : {}),
      ...(snippet.isFileTemplate ? { isFileTemplate: true } : {}),
      ...(snippet.imports && snippet.imports.length > 0 ? { imports: snippet.imports } : {}),
    };
  }
  return JSON.stringify(out, null, 2);
}

/**
 * Escapes raw editor selection text (\, $, }) so it is safe to embed verbatim
 * as a TextMate snippet body before the user turns tokens into $1 / $2 tabstops.
 */
export function escapeSelectionForSnippetBody(selectionText: string): string {
  return selectionText.replace(/\\/gu, '\\\\').replace(/\$/gu, '\\$').replace(/\}/gu, '\\}');
}
