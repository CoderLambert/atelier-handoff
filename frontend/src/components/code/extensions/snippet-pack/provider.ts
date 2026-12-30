/**
 * @file 通用可复用代码片段包扩展工厂（内置片段包与外部插件 snippet-pack 共享同一引擎）。
 * @implementation 预编译代码片段展开预览与文档缓存，按非空语言集合注册 Monaco CompletionItemProvider，支持多前缀别名、单条片段 scope 过滤与安全 dispose 隔离。
 * @updated 2026-12-29T21:25:00-08:00
 */
import type * as Monaco from 'monaco-editor';
import type { PluginSnippetItem, PluginSnippetPackContribution } from '@shared/editor-extensions';
import type { MonacoClientExtension, MonacoExtensionActivationContext } from '../types';
import { buildSnippetDocumentation } from './documentation';
import { renderSnippetPreview } from './preview';

interface CompiledSnippetEntry {
  readonly prefix: string;
  readonly prefixLower: string;
  readonly isPrimaryPrefix: boolean;
  readonly insertText: string;
  readonly previewCode: string;
  readonly detail: string;
  readonly snippet: PluginSnippetItem;
  readonly scopeSet: ReadonlySet<string> | null;
  readonly docCache: Map<string, Monaco.IMarkdownString>;
}

function compileSnippetEntries(
  pack: PluginSnippetPackContribution,
): readonly CompiledSnippetEntry[] {
  const entries: CompiledSnippetEntry[] = [];
  for (const snippet of pack.snippets) {
    const prefixes = Array.isArray(snippet.prefix) ? snippet.prefix : [snippet.prefix];
    const insertText = Array.isArray(snippet.body) ? snippet.body.join('\n') : snippet.body;
    const previewCode = renderSnippetPreview(insertText);
    const detail = snippet.detail ?? snippet.category ?? pack.name;
    const scopeSet = snippet.scope && snippet.scope.length > 0 ? new Set(snippet.scope) : null;
    const docCache = new Map<string, Monaco.IMarkdownString>();

    const seenForItem = new Set<string>();
    for (const rawPrefix of prefixes) {
      const trimmed = rawPrefix.trim();
      if (!trimmed) continue;
      const prefixLower = trimmed.toLowerCase();
      if (seenForItem.has(prefixLower)) continue;
      const isPrimaryPrefix = seenForItem.size === 0;
      seenForItem.add(prefixLower);
      entries.push({
        prefix: trimmed,
        prefixLower,
        isPrimaryPrefix,
        insertText,
        previewCode,
        detail,
        snippet,
        scopeSet,
        docCache,
      });
    }
  }
  return entries;
}

function matchesPrefixQuery(entry: CompiledSnippetEntry, queryLower: string): boolean {
  if (!queryLower) return true;
  return entry.prefixLower.startsWith(queryLower);
}

function getCachedDocumentation(
  entry: CompiledSnippetEntry,
  pack: PluginSnippetPackContribution,
  activeLanguage: string,
): Monaco.IMarkdownString {
  const cached = entry.docCache.get(activeLanguage);
  if (cached) return cached;
  const built = buildSnippetDocumentation(entry.snippet, pack, activeLanguage, entry.previewCode);
  entry.docCache.set(activeLanguage, built);
  return built;
}

/**
 * Creates a hot-pluggable MonacoClientExtension from a declarative PluginSnippetPackContribution.
 * Shared by both built-in packs (React/TS, future Vue/Nginx/Python/API packs) and external Tier 1 plugins.
 */
export function createSnippetPackExtension(
  qualifiedId: string,
  pack: PluginSnippetPackContribution,
): MonacoClientExtension {
  const compiled = compileSnippetEntries(pack);

  return {
    id: qualifiedId,
    activate(ctx: MonacoExtensionActivationContext): Monaco.IDisposable {
      if (typeof ctx.monaco.languages?.registerCompletionItemProvider !== 'function') {
        return { dispose() {} };
      }

      const snippetKind = ctx.monaco.languages.CompletionItemKind?.Snippet ?? 27;
      const insertAsSnippetRule =
        ctx.monaco.languages.CompletionItemInsertTextRule?.InsertAsSnippet ?? 4;

      const uniqueLanguages = [...new Set(pack.languages)];
      const disposables: Monaco.IDisposable[] = [];

      for (const language of uniqueLanguages) {
        const languageEntries = compiled.filter(
          (entry) => entry.scopeSet === null || entry.scopeSet.has(language),
        );
        if (languageEntries.length === 0) continue;

        disposables.push(
          ctx.monaco.languages.registerCompletionItemProvider(language, {
            provideCompletionItems(model, position) {
              const word = model.getWordUntilPosition(position);
              const range: Monaco.IRange = {
                startLineNumber: position.lineNumber,
                endLineNumber: position.lineNumber,
                startColumn: word.startColumn,
                endColumn: word.endColumn,
              };

              const queryLower = word.word.toLowerCase();
              const matched = languageEntries.filter((entry) =>
                matchesPrefixQuery(entry, queryLower),
              );
              if (matched.length === 0) return null;

              const activeLanguage =
                typeof model.getLanguageId === 'function' ? model.getLanguageId() : language;

              const suggestions: Monaco.languages.CompletionItem[] = matched.map((entry) => {
                const primaryRank = entry.isPrimaryPrefix ? '0' : '1';
                return {
                  label: entry.prefix,
                  kind: snippetKind,
                  detail: entry.detail,
                  documentation: getCachedDocumentation(entry, pack, activeLanguage),
                  insertText: entry.insertText,
                  insertTextRules: insertAsSnippetRule,
                  sortText: `2_snip_${primaryRank}_${entry.prefixLower}`,
                  range,
                };
              });

              return { suggestions };
            },
          }),
        );
      }

      return {
        dispose() {
          for (const d of disposables) {
            try {
              d.dispose();
            } catch {
              // Isolate provider disposal failures.
            }
          }
        },
      };
    },
  };
}
