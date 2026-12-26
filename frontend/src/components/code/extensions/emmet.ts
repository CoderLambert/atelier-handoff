/**
 * @file 基于官方 emmet（emmetio/emmet，与 VS Code 内置 Emmet 同源）的 Monaco 扩展入口（builtin.emmet）。
 * @implementation 聚合补全提供者与编辑器挂载钩子，并将词法上下文扫描、JSX 规范化、缩写展开与 Tab 动作委托至 ./emmet/* 子模块。
 * @updated 2026-12-26T09:46:00-06:00
 */
import type * as Monaco from 'monaco-editor';
import { registerEmmetEditingActions } from './emmet-actions';
import {
  detectEmbeddedBlockContext,
  detectHtmlEmbeddedMode,
  isInSuppressedContext,
  isInsideCssDeclarationBlock,
  type EmbeddedBlockContext,
  type HtmlEmbeddedMode,
} from './emmet/context-scanner';
import {
  expandEmmetAbbreviation,
  extractEmmet,
  formatMarkupCompletionDetail,
  parseEmmetSettings,
  resolveModelIndent,
  stripSnippetPlaceholders,
  wrapSelectionWithEmmet,
} from './emmet/expander';
import { isLikelyJsxTextContext } from './emmet/jsx-context';
import { isHtmlOrSfcModel, isJsxCapableModel } from './emmet/jsx-normalize';
import { registerEmmetTabAction } from './emmet/tab-expansion';
import type { MonacoClientExtension } from './types';

export {
  detectEmbeddedBlockContext,
  detectHtmlEmbeddedMode,
  expandEmmetAbbreviation,
  isInSuppressedContext,
  isInsideCssDeclarationBlock,
  isLikelyJsxTextContext,
  resolveModelIndent,
  wrapSelectionWithEmmet,
  type EmbeddedBlockContext,
  type HtmlEmbeddedMode,
};

const MARKUP_LANGUAGES = ['html', 'typescript', 'javascript'] as const;
const STYLE_LANGUAGES = ['css', 'scss', 'less'] as const;
const MARKUP_TRIGGERS = [
  '>',
  '.',
  '#',
  '*',
  '+',
  '}',
  ']',
  ':',
  '^',
  ')',
  '$',
  '!',
  '0',
  '1',
  '2',
  '3',
  '4',
  '5',
  '6',
  '7',
  '8',
  '9',
] as const;
const STYLE_TRIGGERS = [
  ':',
  '-',
  '!',
  '%',
  '0',
  '1',
  '2',
  '3',
  '4',
  '5',
  '6',
  '7',
  '8',
  '9',
] as const;

export const emmetExtension: MonacoClientExtension = {
  id: 'builtin.emmet',
  activate({ monaco, getSettings, onDidChangeSettings, onDidMountEditor }) {
    const disposables: Monaco.IDisposable[] = [];
    let settings = parseEmmetSettings(getSettings());
    disposables.push(
      onDidChangeSettings((next) => {
        settings = parseEmmetSettings(next);
      }),
    );

    for (const lang of MARKUP_LANGUAGES) {
      disposables.push(
        monaco.languages.registerCompletionItemProvider(lang, {
          triggerCharacters: [...MARKUP_TRIGGERS],
          provideCompletionItems(model, position) {
            if (!settings.showAbbreviationSuggestions) return null;
            const isHtmlLike = isHtmlOrSfcModel(model);
            const isJsx = !isHtmlLike;
            if (isJsx && !isJsxCapableModel(model)) return null;

            let effectiveStyle = false;
            let styleLanguage: 'css' | 'scss' | 'less' = 'css';
            if (isHtmlLike) {
              const embedded = detectEmbeddedBlockContext(model, position);
              if (embedded.mode === 'script') return null;
              if (embedded.mode === 'style') {
                const allowStyleLineComments =
                  embedded.styleLanguage === 'scss' || embedded.styleLanguage === 'less';
                if (
                  !isInsideCssDeclarationBlock(model, position, {
                    allowLineComments: allowStyleLineComments,
                  })
                ) {
                  return null;
                }
                effectiveStyle = true;
                styleLanguage = embedded.styleLanguage;
              }
            }

            const lineText = model.getLineContent(position.lineNumber);
            const extracted = extractEmmet(lineText, position.column, effectiveStyle);
            if (!extracted) return null;
            if (
              isInSuppressedContext(model, position.lineNumber, extracted.startColumn, {
                isJsx,
                isStyle: effectiveStyle,
                allowLineComments:
                  effectiveStyle && (styleLanguage === 'scss' || styleLanguage === 'less'),
              })
            ) {
              return null;
            }

            const expanded = expandEmmetAbbreviation(extracted.token, {
              isJsx: isJsx && !effectiveStyle,
              isStyle: effectiveStyle,
              language: effectiveStyle ? styleLanguage : lang,
              indent: resolveModelIndent(model),
              defaultLang: settings.defaultLang,
            });
            if (!expanded) return null;

            const preview = stripSnippetPlaceholders(expanded);
            const docLang = effectiveStyle ? styleLanguage : isJsx ? 'tsx' : 'html';
            return {
              suggestions: [
                {
                  label: extracted.token,
                  kind: monaco.languages.CompletionItemKind.Snippet,
                  detail: effectiveStyle
                    ? `Emmet: ${preview}`
                    : formatMarkupCompletionDetail(preview),
                  documentation: {
                    value: `\`\`\`${docLang}\n${preview}\n\`\`\``,
                  },
                  filterText: extracted.token,
                  preselect: effectiveStyle || !isJsx || /[>#*+^()]/u.test(extracted.token),
                  insertText: expanded,
                  insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
                  sortText: `0_emmet_${extracted.token}`,
                  range: {
                    startLineNumber: position.lineNumber,
                    startColumn: extracted.startColumn,
                    endLineNumber: position.lineNumber,
                    endColumn: extracted.endColumn,
                  },
                },
              ],
            };
          },
        }),
      );
    }

    for (const lang of STYLE_LANGUAGES) {
      disposables.push(
        monaco.languages.registerCompletionItemProvider(lang, {
          triggerCharacters: [...STYLE_TRIGGERS],
          provideCompletionItems(model, position) {
            if (!settings.showAbbreviationSuggestions) return null;
            const allowStyleLineComments = lang === 'scss' || lang === 'less';
            if (
              !isInsideCssDeclarationBlock(model, position, {
                allowLineComments: allowStyleLineComments,
              })
            ) {
              return null;
            }
            const lineText = model.getLineContent(position.lineNumber);
            const extracted = extractEmmet(lineText, position.column, true);
            if (!extracted) return null;
            if (
              isInSuppressedContext(model, position.lineNumber, extracted.startColumn, {
                isJsx: false,
                isStyle: true,
                allowLineComments: allowStyleLineComments,
              })
            ) {
              return null;
            }
            const expanded = expandEmmetAbbreviation(extracted.token, {
              isJsx: false,
              isStyle: true,
              language: lang,
              indent: resolveModelIndent(model),
            });
            if (!expanded) return null;
            return {
              suggestions: [
                {
                  label: extracted.token,
                  kind: monaco.languages.CompletionItemKind.Snippet,
                  detail: `Emmet: ${stripSnippetPlaceholders(expanded)}`,
                  filterText: extracted.token,
                  preselect: true,
                  insertText: expanded,
                  insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
                  sortText: `0_emmet_${extracted.token}`,
                  range: {
                    startLineNumber: position.lineNumber,
                    startColumn: extracted.startColumn,
                    endLineNumber: position.lineNumber,
                    endColumn: extracted.endColumn,
                  },
                },
              ],
            };
          },
        }),
      );
    }

    const mountSub = onDidMountEditor((editor) => {
      const tabAction = registerEmmetTabAction({
        monaco,
        editor,
        getSettings: () => settings,
      });

      const editingActions = registerEmmetEditingActions({
        monaco,
        editor,
        wrapSelection: (model, selection, abbr) =>
          wrapSelectionWithEmmet(model, selection, abbr, settings.defaultLang),
      });

      return {
        dispose() {
          tabAction.dispose();
          editingActions.dispose();
        },
      };
    });
    disposables.push(mountSub);

    return {
      dispose() {
        for (const d of disposables) d.dispose();
        disposables.length = 0;
      },
    };
  },
};
