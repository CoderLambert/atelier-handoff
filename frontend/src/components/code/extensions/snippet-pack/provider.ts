/**
 * @file 通用可复用代码片段包扩展工厂（内置片段包、外部插件与服务端四源合并快照共享同一引擎）。
 * @implementation 预编译代码片段展开预览与文档缓存，采用非词字符前缀扫描修复连字符/符号前缀截断，为含 imports 的片段同步计算原子 additionalTextEdits 与缺失导入文档提示，显式设置 filterText 与精确前缀 preselect，支持 isFileTemplate 空文件置顶降噪与 supportsSurround 选区包裹。
 * @updated 2026-12-30T05:20:00-08:00
 */
import type * as Monaco from 'monaco-editor';
import type { PluginSnippetItem, PluginSnippetPackContribution } from '@shared/editor-extensions';
import type { MonacoClientExtension, MonacoExtensionActivationContext } from '../types';
import { planSnippetAutoImports } from './auto-import';
import { buildSnippetDocumentation } from './documentation';
import { renderSnippetPreview } from './preview';
import { registerSnippetSurroundCodeActions, type SurroundSnippetEntry } from './surround-action';

const PREFIX_TOKEN_CHAR_REGEX = /[a-zA-Z0-9_@./!-]/u;
const FILE_TEMPLATE_MAX_NONEMPTY_LINES = 5;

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
  const snippets = pack.snippets ?? [];
  for (const snippet of snippets) {
    if (snippet.disabled) continue;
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

/**
 * Scans backward from cursor across prefix-safe characters ([a-zA-Z0-9_@./!-])
 * so hyphenated or symbol prefixes like `rfc-arrow`, `@api.get`, or `/proxy`
 * are replaced cleanly instead of being truncated by Monaco's default word boundary.
 */
export function resolveSnippetPrefixToken(
  model: Monaco.editor.ITextModel,
  position: Monaco.Position,
): { readonly token: string; readonly range: Monaco.IRange } {
  if (typeof model.getLineContent === 'function') {
    const lineText = model.getLineContent(position.lineNumber);
    const endOffset = Math.max(0, Math.min(position.column - 1, lineText.length));
    let startOffset = endOffset;
    while (startOffset > 0 && PREFIX_TOKEN_CHAR_REGEX.test(lineText[startOffset - 1] ?? '')) {
      startOffset--;
    }
    return {
      token: lineText.slice(startOffset, endOffset),
      range: {
        startLineNumber: position.lineNumber,
        endLineNumber: position.lineNumber,
        startColumn: startOffset + 1,
        endColumn: endOffset + 1,
      },
    };
  }
  const word = model.getWordUntilPosition(position);
  return {
    token: word.word,
    range: {
      startLineNumber: position.lineNumber,
      endLineNumber: position.lineNumber,
      startColumn: word.startColumn,
      endColumn: word.endColumn,
    },
  };
}

function isShortOrEmptyFile(model: Monaco.editor.ITextModel): boolean {
  if (typeof model.getLineCount !== 'function' || typeof model.getLineContent !== 'function') {
    return true;
  }
  const lineCount = model.getLineCount();
  let nonEmpty = 0;
  for (let i = 1; i <= lineCount; i++) {
    if (model.getLineContent(i).trim().length > 0) {
      nonEmpty++;
      if (nonEmpty > FILE_TEMPLATE_MAX_NONEMPTY_LINES) return false;
    }
  }
  return true;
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
      let activeEditor: Monaco.editor.IStandaloneCodeEditor | null = null;
      if (typeof ctx.onDidMountEditor === 'function') {
        disposables.push(
          ctx.onDidMountEditor((editor) => {
            activeEditor = editor;
            const focusDisposable =
              typeof editor.onDidFocusEditorText === 'function'
                ? editor.onDidFocusEditorText(() => {
                    activeEditor = editor;
                  })
                : null;
            return {
              dispose() {
                focusDisposable?.dispose();
                if (activeEditor === editor) activeEditor = null;
              },
            };
          }),
        );
      }

      for (const language of uniqueLanguages) {
        const languageEntries = compiled.filter(
          (entry) => entry.scopeSet === null || entry.scopeSet.has(language),
        );
        if (languageEntries.length === 0) continue;

        disposables.push(
          ctx.monaco.languages.registerCompletionItemProvider(language, {
            provideCompletionItems(model, position) {
              const { token, range } = resolveSnippetPrefixToken(model, position);
              const queryLower = token.toLowerCase();
              const shortFile = isShortOrEmptyFile(model);

              const matched = languageEntries.filter((entry) => {
                if (!matchesPrefixQuery(entry, queryLower)) return false;
                if (entry.snippet.isFileTemplate && !shortFile && queryLower.length === 0) {
                  return false;
                }
                return true;
              });
              if (matched.length === 0) return null;

              const activeLanguage =
                typeof model.getLanguageId === 'function' ? model.getLanguageId() : language;
              const needsSourceText = matched.some(
                (entry) => entry.snippet.imports && entry.snippet.imports.length > 0,
              );
              const sourceText =
                needsSourceText && typeof model.getValue === 'function' ? model.getValue() : '';

              const suggestions: Monaco.languages.CompletionItem[] = matched.map((entry) => {
                const primaryRank = entry.isPrimaryPrefix ? '0' : '1';
                const exactMatch = queryLower.length > 0 && entry.prefixLower === queryLower;
                const sortPrefix = entry.snippet.isFileTemplate
                  ? shortFile
                    ? '0_snip_tpl'
                    : queryLower.length > 0
                      ? '2_snip'
                      : '4_snip_tpl'
                  : '2_snip';

                const autoImportPlan =
                  entry.snippet.imports && entry.snippet.imports.length > 0
                    ? planSnippetAutoImports(sourceText, activeLanguage, entry.snippet.imports)
                    : null;
                const additionalTextEdits =
                  autoImportPlan && autoImportPlan.edits.length > 0
                    ? autoImportPlan.edits.map((edit) => ({
                        range: { ...edit.range },
                        text: edit.text,
                      }))
                    : undefined;
                const documentation =
                  autoImportPlan && autoImportPlan.missing.length > 0
                    ? buildSnippetDocumentation(
                        entry.snippet,
                        pack,
                        activeLanguage,
                        entry.previewCode,
                        autoImportPlan.missing,
                      )
                    : getCachedDocumentation(entry, pack, activeLanguage);

                return {
                  label: entry.prefix,
                  kind: snippetKind,
                  detail: entry.detail,
                  documentation,
                  filterText: entry.prefix,
                  ...(exactMatch ? { preselect: true } : {}),
                  ...(additionalTextEdits ? { additionalTextEdits } : {}),
                  insertText: entry.insertText,
                  insertTextRules: insertAsSnippetRule,
                  sortText: `${sortPrefix}_${primaryRank}_${entry.prefixLower}`,
                  range,
                };
              });

              return { suggestions };
            },
          }),
        );

        const surroundEntries: SurroundSnippetEntry[] = [];
        const seenSurround = new Set<string>();
        for (const entry of languageEntries) {
          if (!entry.snippet.supportsSurround || !entry.isPrimaryPrefix) continue;
          const sid = entry.snippet.id ?? entry.prefix;
          if (seenSurround.has(sid)) continue;
          seenSurround.add(sid);
          surroundEntries.push({
            id: sid,
            label: entry.detail,
            insertText: entry.insertText,
            snippet: entry.snippet,
          });
        }
        if (surroundEntries.length > 0) {
          disposables.push(
            registerSnippetSurroundCodeActions(
              ctx.monaco,
              qualifiedId,
              language,
              surroundEntries,
              () => activeEditor,
            ),
          );
        }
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
