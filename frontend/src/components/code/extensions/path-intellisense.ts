/**
 * @file 提供内置 Path IntelliSense 前端扩展（builtin.path-intellisense）。
 * @implementation 识别相对路径字符串（./ 与 ../）并调用宿主 /lsp/path-entries 接口补全项目目录与文件，支持按需热插拔与干净 dispose()。
 * @updated 2026-12-21T04:00:00-08:00
 */
import type * as Monaco from 'monaco-editor';
import type { LspPathEntry } from '@shared/lsp';
import { listLspPathEntries } from '@/api/lsp';
import type { MonacoClientExtension } from './types';

export const PATH_INTELLISENSE_EXTENSION_ID = 'builtin.path-intellisense';

const PATH_LANGUAGES = [
  'typescript',
  'javascript',
  'html',
  'css',
  'scss',
  'less',
  'json',
  'markdown',
] as const;

const JS_TS_LANGUAGES = new Set(['typescript', 'javascript']);
const STRIPPABLE_JS_TS_EXT_RE = /\.(?:[cm]?[jt]sx?)$/u;

export interface RelativePathMatch {
  readonly rawPath: string;
  readonly dirPrefix: string;
  readonly fragment: string;
  readonly isImportStatement: boolean;
}

const QUOTED_RELATIVE_PATH_RE = /(['"`])((?:\.\.?\/)[^'"`\s]*)$/u;
const IMPORT_CONTEXT_RE = /\b(?:import|export|from|require)\b/u;

export function extractRelativePathMatch(linePrefix: string): RelativePathMatch | null {
  const match = QUOTED_RELATIVE_PATH_RE.exec(linePrefix);
  if (!match) return null;
  const rawPath = match[2] ?? '';
  if (!rawPath) return null;
  const lastSlash = rawPath.lastIndexOf('/');
  if (lastSlash < 0) return null;

  const dirPrefix = rawPath.slice(0, lastSlash + 1);
  const fragment = rawPath.slice(lastSlash + 1);
  const beforeQuote = linePrefix.slice(0, match.index);
  const isImportStatement = IMPORT_CONTEXT_RE.test(beforeQuote);

  return {
    rawPath,
    dirPrefix,
    fragment,
    isImportStatement,
  };
}

export function formatPathInsertText(
  entry: LspPathEntry,
  languageId: string,
  isImportStatement: boolean,
  includeExtensionOnImport: boolean,
): string {
  if (entry.kind === 'directory') {
    return `${entry.name}/`;
  }
  if (isImportStatement && JS_TS_LANGUAGES.has(languageId) && !includeExtensionOnImport) {
    return entry.name.replace(STRIPPABLE_JS_TS_EXT_RE, '');
  }
  return entry.name;
}

export type PathEntriesFetcher = (
  projectId: string,
  request: { readonly fromPath: string; readonly dirPrefix: string },
  signal?: AbortSignal,
) => Promise<readonly LspPathEntry[]>;

export function createPathIntellisenseExtension(
  fetchEntries: PathEntriesFetcher = listLspPathEntries,
): MonacoClientExtension {
  return {
    id: PATH_INTELLISENSE_EXTENSION_ID,
    activate(ctx) {
      const { monaco } = ctx;
      const disposables: Monaco.IDisposable[] = [];

      for (const language of PATH_LANGUAGES) {
        const disposable = monaco.languages.registerCompletionItemProvider(language, {
          triggerCharacters: ['/', '.'],
          async provideCompletionItems(model, position, _context, token) {
            const modelCtx = ctx.getActiveModelContext(model);
            if (!modelCtx) return { suggestions: [] };

            const linePrefix = model.getValueInRange({
              startLineNumber: position.lineNumber,
              startColumn: 1,
              endLineNumber: position.lineNumber,
              endColumn: position.column,
            });
            const pathMatch = extractRelativePathMatch(linePrefix);
            if (!pathMatch) return { suggestions: [] };

            const abortController = new AbortController();
            const cancelSub = token.onCancellationRequested(() => {
              abortController.abort();
            });

            try {
              const entries = await fetchEntries(
                modelCtx.projectId,
                {
                  fromPath: modelCtx.filePath,
                  dirPrefix: pathMatch.dirPrefix,
                },
                abortController.signal,
              );
              if (token.isCancellationRequested) return { suggestions: [] };

              const settings = ctx.getSettings();
              const includeExtensionOnImport = settings.extensionOnImport === true;
              const startColumn = Math.max(1, position.column - pathMatch.fragment.length);
              const range: Monaco.IRange = {
                startLineNumber: position.lineNumber,
                startColumn,
                endLineNumber: position.lineNumber,
                endColumn: position.column,
              };

              const suggestions: Monaco.languages.CompletionItem[] = entries.map((entry, idx) => {
                const isDir = entry.kind === 'directory';
                const insertText = formatPathInsertText(
                  entry,
                  language,
                  pathMatch.isImportStatement,
                  includeExtensionOnImport,
                );
                return {
                  label: isDir ? `${entry.name}/` : entry.name,
                  kind: isDir
                    ? monaco.languages.CompletionItemKind.Folder
                    : monaco.languages.CompletionItemKind.File,
                  detail: `${pathMatch.dirPrefix}${entry.name}${isDir ? '/' : ''}`,
                  insertText,
                  range,
                  sortText: `${isDir ? '0' : '1'}_${String(idx).padStart(4, '0')}_${entry.name}`,
                  ...(isDir
                    ? {
                        command: {
                          id: 'editor.action.triggerSuggest',
                          title: 'Trigger Suggest',
                        },
                      }
                    : {}),
                };
              });

              return { suggestions };
            } catch {
              return { suggestions: [] };
            } finally {
              cancelSub.dispose();
            }
          },
        });
        disposables.push(disposable);
      }

      return {
        dispose() {
          for (const d of disposables) {
            d.dispose();
          }
        },
      };
    },
  };
}

export const pathIntellisenseExtension: MonacoClientExtension = createPathIntellisenseExtension();
