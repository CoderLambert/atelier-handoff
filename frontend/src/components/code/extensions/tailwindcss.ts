/**
 * @file Tailwind CSS v3/v4 前端 Monaco 扩展（CSSDataV1 指令注入 + 独立触发符补全与多行词法预过滤 + 文档色值装饰器）。
 * @implementation 使用 monaco-editor 0.58 顶层 monaco.css.cssDefaults 注入 v3/v4 @ 指令以消除假告警，支持多行 cva/cn 嵌套与动态 classFunctions 配置的独立 serverId='tailwindcss' CompletionItemProvider（含 completionItem/resolve 释义弹窗与色值预览）以及 DocumentColorProvider 行内色块预览。
 * @updated 2026-12-21T10:34:00-08:00
 */
import type * as Monaco from 'monaco-editor';
import type { PrunedMonaco } from '../monaco/monaco-runtime';
import { getLspCompletion, getLspDocumentColors, resolveLspCompletionItem } from '@/api/lsp';
import type { LspCompletionItem } from '@shared/lsp';
import {
  mapLspCompletionItemToMonaco,
  mapLspTextEditsToMonaco,
} from '../monaco-lsp-completion-mappers';
import { registerDelegatedCompletionServer } from '../monaco-lsp-bridge';
import type { MonacoClientExtension } from './types';

export const TAILWIND_TRIGGER_CHARACTERS: readonly string[] = [
  '"',
  "'",
  '`',
  ' ',
  '-',
  ':',
  '/',
  '[',
];

const TAILWIND_LANGUAGES: readonly string[] = [
  'html',
  'css',
  'scss',
  'less',
  'javascript',
  'javascriptreact',
  'typescript',
  'typescriptreact',
];

const CSS_LANGUAGES = new Set(['css', 'scss', 'less']);
const PREFILTER_TRIGGERS = new Set([' ', '-', ':', '[']);
const DEFAULT_CLASS_FUNCTIONS = new Set(['clsx', 'cn', 'cva', 'twMerge', 'twJoin', 'tw']);
const VALID_IDENTIFIER_RE = /^[A-Za-z_$][A-Za-z0-9_$]*(?:\.[A-Za-z_$][A-Za-z0-9_$]*)*$/u;

export const TAILWIND_V3_V4_CSS_DATA = {
  version: 1.1,
  atDirectives: [
    // Tailwind v3
    {
      name: '@tailwind',
      description: 'Tailwind CSS v3 directive to insert base, components, or utilities styles.',
    },
    {
      name: '@apply',
      description: 'Tailwind CSS directive to inline existing utility classes into custom CSS.',
    },
    {
      name: '@config',
      description: 'Tailwind CSS v3 directive to specify a custom config file path.',
    },
    {
      name: '@screen',
      description: 'Tailwind CSS v3 directive to create media queries referencing theme screens.',
    },
    // Tailwind v4
    {
      name: '@theme',
      description: 'Tailwind CSS v4 directive to define CSS theme variables.',
    },
    {
      name: '@utility',
      description: 'Tailwind CSS v4 directive to register a custom utility class.',
    },
    {
      name: '@variant',
      description: 'Tailwind CSS v4 directive to apply a variant inside custom CSS.',
    },
    {
      name: '@custom-variant',
      description: 'Tailwind CSS v4 directive to declare a custom variant selector.',
    },
    {
      name: '@source',
      description: 'Tailwind CSS v4 directive to explicitly include template source paths.',
    },
    {
      name: '@plugin',
      description: 'Tailwind CSS v4 directive to load a Tailwind CSS plugin.',
    },
    {
      name: '@reference',
      description: 'Tailwind CSS v4 directive to reference theme variables without emitting CSS.',
    },
  ],
} as const;

const CLASS_ATTR_PATTERN = /\b(?:class|className)\s*=\s*(?:\{\s*)?["'`][^"'`]*$/u;
const CSS_APPLY_PATTERN = /@apply\s+[^;{}]*$/u;

export function parseFrontendClassFunctions(raw: unknown): ReadonlySet<string> {
  if (typeof raw !== 'string') return DEFAULT_CLASS_FUNCTIONS;
  const parsed = raw
    .split(/[\s,]+/u)
    .map((item) => item.trim())
    .filter((item) => item.length > 0 && VALID_IDENTIFIER_RE.test(item));
  return parsed.length > 0 ? new Set(parsed) : DEFAULT_CLASS_FUNCTIONS;
}

/**
 * Single-pass forward lexical scanner that checks whether `text` ends inside an unclosed string
 * literal nested within a call to one of `classFunctions` (skipping line/block comments and escapes).
 */
function isInsideClassHelperCall(text: string, classFunctions: ReadonlySet<string>): boolean {
  let quote: string | null = null;
  let escaped = false;
  let inLineComment = false;
  let inBlockComment = false;
  const openCalls: string[] = [];

  for (let i = 0; i < text.length; i += 1) {
    const ch = text.charAt(i);
    const next = text.charAt(i + 1);

    if (inLineComment) {
      if (ch === '\n') inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i += 1;
      }
      continue;
    }
    if (quote !== null) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }

    if (ch === '/' && next === '/') {
      inLineComment = true;
      i += 1;
    } else if (ch === '/' && next === '*') {
      inBlockComment = true;
      i += 1;
    } else if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
    } else if (ch === '(') {
      let end = i;
      while (end > 0 && /\s/u.test(text.charAt(end - 1))) end -= 1;
      let start = end;
      while (start > 0 && /[A-Za-z0-9_$.]/u.test(text.charAt(start - 1))) start -= 1;
      openCalls.push(text.slice(start, end));
    } else if (ch === ')') {
      if (openCalls.length > 0) openCalls.pop();
    }
  }

  if (quote === null) return false;
  return openCalls.some((callee) => callee.length > 0 && classFunctions.has(callee));
}

export function isTailwindCompletionContext(
  windowTextBeforeCursor: string,
  languageId: string,
  triggerCharacter?: string,
  classFunctions: ReadonlySet<string> = DEFAULT_CLASS_FUNCTIONS,
): boolean {
  if (!triggerCharacter || !PREFILTER_TRIGGERS.has(triggerCharacter)) {
    return true;
  }
  if (CSS_LANGUAGES.has(languageId)) {
    return CSS_APPLY_PATTERN.test(windowTextBeforeCursor);
  }
  return (
    CLASS_ATTR_PATTERN.test(windowTextBeforeCursor) ||
    isInsideClassHelperCall(windowTextBeforeCursor, classFunctions)
  );
}

const MAX_LOOKBACK_LINES = 64;

function getLookbackText(model: Monaco.editor.ITextModel, position: Monaco.Position): string {
  const startLine = Math.max(1, position.lineNumber - MAX_LOOKBACK_LINES + 1);
  return model.getValueInRange({
    startLineNumber: startLine,
    startColumn: 1,
    endLineNumber: position.lineNumber,
    endColumn: position.column,
  });
}

interface CssDefaultsLike {
  readonly options?: {
    readonly data?: {
      readonly useDefaultDataProvider?: boolean;
      readonly dataProviders?: Record<string, unknown>;
    };
  };
  setOptions?: (options: {
    data?: {
      useDefaultDataProvider?: boolean;
      dataProviders?: Record<string, unknown>;
    };
  }) => void;
}

const tailwindItemMeta = new WeakMap<
  Monaco.languages.CompletionItem,
  { readonly item: LspCompletionItem; readonly projectId: string; readonly path: string }
>();

function getCssDefaults(monaco: PrunedMonaco): CssDefaultsLike | null {
  if (!('css' in monaco)) return null;
  const cssNs: unknown = monaco.css;
  if (!cssNs || typeof cssNs !== 'object' || !('cssDefaults' in cssNs)) return null;
  const defaults = (cssNs as { readonly cssDefaults?: unknown }).cssDefaults;
  if (!defaults || typeof defaults !== 'object') return null;
  return defaults as CssDefaultsLike;
}

export const tailwindCssExtension: MonacoClientExtension = {
  id: 'lsp.tailwindcss',
  activate(ctx) {
    const { monaco } = ctx;
    let activeClassFunctions: ReadonlySet<string> = parseFrontendClassFunctions(
      ctx.getSettings().classFunctions,
    );
    const settingsSub = ctx.onDidChangeSettings((nextSettings) => {
      activeClassFunctions = parseFrontendClassFunctions(nextSettings.classFunctions);
    });

    const cssDefaults = getCssDefaults(monaco);
    if (cssDefaults?.setOptions) {
      const existingData = cssDefaults.options?.data;
      cssDefaults.setOptions({
        data: {
          useDefaultDataProvider: existingData?.useDefaultDataProvider ?? true,
          dataProviders: {
            ...(existingData?.dataProviders ?? {}),
            tailwindcss: TAILWIND_V3_V4_CSS_DATA,
          },
        },
      });
    }

    const providerDisposable = monaco.languages.registerCompletionItemProvider(
      [...TAILWIND_LANGUAGES],
      {
        triggerCharacters: [...TAILWIND_TRIGGER_CHARACTERS],
        async provideCompletionItems(model, position, context, token) {
          const modelCtx = ctx.getActiveModelContext(model);
          if (!modelCtx) return null;

          const windowText = getLookbackText(model, position);
          if (
            !isTailwindCompletionContext(
              windowText,
              model.getLanguageId(),
              context.triggerCharacter,
              activeClassFunctions,
            )
          ) {
            return null;
          }

          const flush = (modelCtx as { readonly flushSyncNow?: () => Promise<void> }).flushSyncNow;
          if (flush) await flush();
          if (token.isCancellationRequested) return null;

          const ac = new AbortController();
          const tokenSub = token.onCancellationRequested(() => ac.abort());
          try {
            const list = await getLspCompletion(
              modelCtx.projectId,
              {
                path: modelCtx.filePath,
                line: position.lineNumber,
                column: position.column,
                serverId: 'tailwindcss',
                ...(context.triggerCharacter ? { triggerCharacter: context.triggerCharacter } : {}),
              },
              ac.signal,
            );
            if (!list || token.isCancellationRequested || list.items.length === 0) {
              return null;
            }
            const word = model.getWordUntilPosition(position);
            const fallbackRange = {
              startLineNumber: position.lineNumber,
              startColumn: word.startColumn,
              endLineNumber: position.lineNumber,
              endColumn: word.endColumn,
            };
            const suggestions = list.items.map((item: LspCompletionItem) => {
              const mapped = mapLspCompletionItemToMonaco(monaco, item, fallbackRange);
              tailwindItemMeta.set(mapped, {
                item,
                projectId: modelCtx.projectId,
                path: modelCtx.filePath,
              });
              return mapped;
            });
            return {
              suggestions,
              incomplete: list.isIncomplete,
            };
          } catch {
            return null;
          } finally {
            tokenSub.dispose();
          }
        },
        async resolveCompletionItem(item, token) {
          const meta = tailwindItemMeta.get(item);
          if (!meta || token.isCancellationRequested) {
            return item;
          }
          const ac = new AbortController();
          const tokenSub = token.onCancellationRequested(() => ac.abort());
          try {
            const resolved = await resolveLspCompletionItem(
              meta.projectId,
              { path: meta.path, item: meta.item },
              ac.signal,
            );
            if (token.isCancellationRequested) return item;
            const additionalTextEdits = mapLspTextEditsToMonaco(resolved.additionalTextEdits);
            return {
              ...item,
              ...(resolved.detail ? { detail: resolved.detail } : {}),
              ...(resolved.documentation
                ? { documentation: { value: resolved.documentation } }
                : {}),
              ...(additionalTextEdits ? { additionalTextEdits } : {}),
            };
          } catch {
            return item;
          } finally {
            tokenSub.dispose();
          }
        },
      },
    );

    const colorProviderDisposables: Monaco.IDisposable[] = [];
    if (typeof monaco.languages.registerColorProvider === 'function') {
      colorProviderDisposables.push(
        monaco.languages.registerColorProvider([...TAILWIND_LANGUAGES], {
          async provideDocumentColors(model, token) {
            const modelCtx = ctx.getActiveModelContext(model);
            if (!modelCtx || token.isCancellationRequested) return [];
            const flush = (modelCtx as { readonly flushSyncNow?: () => Promise<void> })
              .flushSyncNow;
            if (flush) await flush();
            if (token.isCancellationRequested) return [];

            const ac = new AbortController();
            const tokenSub = token.onCancellationRequested(() => ac.abort());
            try {
              const colors = await getLspDocumentColors(
                modelCtx.projectId,
                { path: modelCtx.filePath },
                ac.signal,
              );
              if (token.isCancellationRequested || colors.length === 0) return [];
              return colors.map((entry) => {
                const startLineNumber = Math.max(1, entry.range.line);
                const startColumn = Math.max(1, entry.range.column);
                const endLineNumber = Math.max(startLineNumber, entry.range.endLine);
                const rawEndColumn = Math.max(1, entry.range.endColumn);
                return {
                  range: {
                    startLineNumber,
                    startColumn,
                    endLineNumber,
                    endColumn:
                      endLineNumber === startLineNumber
                        ? Math.max(startColumn, rawEndColumn)
                        : rawEndColumn,
                  },
                  color: {
                    red: entry.color.red,
                    green: entry.color.green,
                    blue: entry.color.blue,
                    alpha: entry.color.alpha,
                  },
                };
              });
            } catch {
              return [];
            } finally {
              tokenSub.dispose();
            }
          },
          provideColorPresentations() {
            return [];
          },
        }),
      );
    }

    const delegatedCompletionDisposable = registerDelegatedCompletionServer('tailwindcss');

    return {
      dispose() {
        delegatedCompletionDisposable.dispose();
        settingsSub.dispose();
        providerDisposable.dispose();
        for (const d of colorProviderDisposables) {
          try {
            d.dispose();
          } catch {
            // Isolate color provider disposal failures.
          }
        }
        if (cssDefaults?.setOptions) {
          const existingData = cssDefaults.options?.data;
          const nextProviders = { ...(existingData?.dataProviders ?? {}) };
          delete nextProviders.tailwindcss;
          cssDefaults.setOptions({
            data: {
              useDefaultDataProvider: existingData?.useDefaultDataProvider ?? true,
              dataProviders: nextProviders,
            },
          });
        }
      },
    };
  },
};
