/**
 * @file 通用可复用代码片段包扩展工厂（内置片段包与外部插件 snippet-pack 共享同一引擎）。
 * @implementation 按语言注册 Monaco CompletionItemProvider，支持多前缀别名、单条片段 scope 过滤、展开预览与官方注释文档渲染，并在停用时完整释放全部 Provider。
 * @updated 2026-12-29T21:20:00-08:00
 */
import type * as Monaco from 'monaco-editor';
import type { PluginSnippetItem, PluginSnippetPackContribution } from '@shared/editor-extensions';
import type { MonacoClientExtension, MonacoExtensionActivationContext } from '../types';
import { buildSnippetDocumentation } from './documentation';

interface CompiledSnippetEntry {
  readonly prefix: string;
  readonly prefixLower: string;
  readonly isPrimaryPrefix: boolean;
  readonly insertText: string;
  readonly detail: string;
  readonly snippet: PluginSnippetItem;
  readonly scopeSet: ReadonlySet<string> | null;
}

function compileSnippetEntries(
  pack: PluginSnippetPackContribution,
): readonly CompiledSnippetEntry[] {
  const entries: CompiledSnippetEntry[] = [];
  for (const snippet of pack.snippets) {
    const prefixes = Array.isArray(snippet.prefix) ? snippet.prefix : [snippet.prefix];
    const insertText = Array.isArray(snippet.body) ? snippet.body.join('\n') : snippet.body;
    const detail = snippet.detail ?? snippet.category ?? pack.name;
    const scopeSet = snippet.scope && snippet.scope.length > 0 ? new Set(snippet.scope) : null;

    const seenForItem = new Set<string>();
    for (let i = 0; i < prefixes.length; i++) {
      const rawPrefix = prefixes[i];
      if (!rawPrefix) continue;
      const prefixLower = rawPrefix.toLowerCase();
      if (seenForItem.has(prefixLower)) continue;
      seenForItem.add(prefixLower);
      entries.push({
        prefix: rawPrefix,
        prefixLower,
        isPrimaryPrefix: i === 0,
        insertText,
        detail,
        snippet,
        scopeSet,
      });
    }
  }
  return entries;
}

function matchesPrefixQuery(entry: CompiledSnippetEntry, queryLower: string): boolean {
  if (!queryLower) return true;
  return entry.prefixLower.startsWith(queryLower);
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
      const disposables = uniqueLanguages.map((language) => {
        const languageEntries = compiled.filter(
          (entry) => entry.scopeSet === null || entry.scopeSet.has(language),
        );

        return ctx.monaco.languages.registerCompletionItemProvider(language, {
          provideCompletionItems(model, position) {
            if (languageEntries.length === 0) return null;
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
                documentation: buildSnippetDocumentation(entry.snippet, pack, activeLanguage),
                insertText: entry.insertText,
                insertTextRules: insertAsSnippetRule,
                sortText: `2_snip_${primaryRank}_${entry.prefixLower}`,
                range,
              };
            });

            return { suggestions };
          },
        });
      });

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
