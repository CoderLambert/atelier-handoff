/**
 * @file 提供 Emmet 的 Tab 快捷键展开（单光标 Snippet 插入与多光标原子展开）动作注册。
 * @implementation 按当前光标语义解析缩写，单光标优先复用 Monaco snippetController2，多光标以单次 executeEdits 原子写入。
 * @updated 2026-12-26T09:46:00-06:00
 */
import type * as Monaco from 'monaco-editor';
import type { PrunedMonaco } from '@components/code/monaco/monaco-runtime';
import {
  detectEmbeddedBlockContext,
  isInSuppressedContext,
  isInsideCssDeclarationBlock,
} from './context-scanner';
import {
  expandEmmetAbbreviation,
  extractEmmet,
  indentMultilineText,
  resolveModelIndent,
  stripSnippetPlaceholders,
  type EmmetExtensionSettings,
} from './expander';
import { isLikelyJsxTextContext } from './jsx-context';
import { isHtmlOrSfcModel, isJsxCapableModel } from './jsx-normalize';

interface SnippetControllerLike {
  insert?: (template: string, opts?: { overwriteBefore?: number; overwriteAfter?: number }) => void;
}

function getSnippetController(editor: Monaco.editor.ICodeEditor): SnippetControllerLike | null {
  const contrib = editor.getContribution('snippetController2');
  if (!contrib || typeof contrib !== 'object') return null;
  return contrib as SnippetControllerLike;
}

interface ResolvedTabExpansion {
  readonly position: Monaco.Position;
  readonly startColumn: number;
  readonly endColumn: number;
  readonly expanded: string;
  readonly lineText: string;
}

function resolveTabExpansionAtPosition(
  model: Monaco.editor.ITextModel,
  position: Monaco.Position,
  settings: EmmetExtensionSettings,
): ResolvedTabExpansion | null {
  const lang = model.getLanguageId();
  let isStyle = lang === 'css' || lang === 'scss' || lang === 'less';
  let styleLanguage: string = lang;
  const isHtmlLike = isHtmlOrSfcModel(model);
  let isMarkup = isHtmlLike || isJsxCapableModel(model);
  if (!isStyle && !isMarkup) return null;

  if (isHtmlLike) {
    const embedded = detectEmbeddedBlockContext(model, position);
    if (embedded.mode === 'script') return null;
    if (embedded.mode === 'style') {
      isStyle = true;
      isMarkup = false;
      styleLanguage = embedded.styleLanguage;
    }
  }

  const allowStyleLineComments = styleLanguage === 'scss' || styleLanguage === 'less';
  if (
    isStyle &&
    !isInsideCssDeclarationBlock(model, position, { allowLineComments: allowStyleLineComments })
  ) {
    return null;
  }

  const lineText = model.getLineContent(position.lineNumber);
  const extracted = extractEmmet(lineText, position.column, isStyle);
  const isJsx = isMarkup && !isHtmlLike;
  if (
    !extracted ||
    isInSuppressedContext(model, position.lineNumber, extracted.startColumn, {
      isJsx,
      isStyle,
      allowLineComments: isStyle && allowStyleLineComments,
    })
  ) {
    return null;
  }

  const allowBareKnownTag = isJsx
    ? isLikelyJsxTextContext(model, position.lineNumber, extracted.startColumn)
    : true;

  const expanded = expandEmmetAbbreviation(extracted.token, {
    isJsx,
    isStyle,
    language: isStyle ? styleLanguage : lang,
    indent: resolveModelIndent(model),
    defaultLang: settings.defaultLang,
    allowBareKnownTag,
  });
  if (!expanded) return null;

  return {
    position,
    startColumn: extracted.startColumn,
    endColumn: extracted.endColumn,
    expanded,
    lineText,
  };
}

export function registerEmmetTabAction(params: {
  readonly monaco: PrunedMonaco;
  readonly editor: Monaco.editor.IStandaloneCodeEditor;
  readonly getSettings: () => EmmetExtensionSettings;
}): Monaco.IDisposable {
  const { monaco, editor, getSettings } = params;
  return editor.addAction({
    id: 'atelier.emmet.expandAbbreviation',
    label: 'Emmet: Expand Abbreviation',
    keybindings: [monaco.KeyCode.Tab],
    precondition:
      'editorTextFocus && !editorTabMovesFocus && !editorHasSelection && !inSnippetMode && !suggestWidgetVisible && !inlineSuggestionVisible',
    run(ed) {
      const settings = getSettings();
      const model = ed.getModel();
      const selections = ed.getSelections() ?? (ed.getSelection() ? [ed.getSelection()] : []);
      const validSelections = selections.filter((s): s is Monaco.Selection => Boolean(s));
      if (
        !settings.triggerExpansionOnTab ||
        !model ||
        validSelections.length === 0 ||
        validSelections.some((s) => !s.isEmpty())
      ) {
        ed.trigger('emmet', 'tab', null);
        return;
      }

      // Multi-cursor atomic expansion (single undo step).
      if (validSelections.length > 1) {
        const resolved: ResolvedTabExpansion[] = [];
        const seenRanges = new Set<string>();
        for (const sel of validSelections) {
          const item = resolveTabExpansionAtPosition(model, sel.getPosition(), settings);
          if (!item) {
            ed.trigger('emmet', 'tab', null);
            return;
          }
          const key = `${item.position.lineNumber}:${item.startColumn}:${item.endColumn}`;
          if (!seenRanges.has(key)) {
            seenRanges.add(key);
            resolved.push(item);
          }
        }
        resolved.sort(
          (a, b) => a.position.lineNumber - b.position.lineNumber || a.startColumn - b.startColumn,
        );
        for (let idx = 1; idx < resolved.length; idx += 1) {
          const prev = resolved[idx - 1];
          const curr = resolved[idx];
          if (
            prev &&
            curr &&
            prev.position.lineNumber === curr.position.lineNumber &&
            prev.endColumn > curr.startColumn
          ) {
            ed.trigger('emmet', 'tab', null);
            return;
          }
        }
        const edits: Monaco.editor.IIdentifiedSingleEditOperation[] = resolved.map((item) => {
          const leadingIndent = /^\s*/u.exec(item.lineText)?.[0] ?? '';
          const indented = indentMultilineText(item.expanded, leadingIndent);
          return {
            range: new monaco.Range(
              item.position.lineNumber,
              item.startColumn,
              item.position.lineNumber,
              item.endColumn,
            ),
            text: stripSnippetPlaceholders(indented),
            forceMoveMarkers: true,
          };
        });
        ed.executeEdits('atelier.emmet', edits);
        return;
      }

      const position = validSelections[0]?.getPosition();
      if (!position) {
        ed.trigger('emmet', 'tab', null);
        return;
      }
      const resolved = resolveTabExpansionAtPosition(model, position, settings);
      if (!resolved) {
        ed.trigger('emmet', 'tab', null);
        return;
      }

      const snippetController = getSnippetController(ed);
      if (snippetController?.insert) {
        const overwriteBefore = position.column - resolved.startColumn;
        const overwriteAfter = Math.max(0, resolved.endColumn - position.column);
        snippetController.insert(resolved.expanded, { overwriteBefore, overwriteAfter });
        return;
      }
      const leadingIndent = /^\s*/u.exec(resolved.lineText)?.[0] ?? '';
      const indented = indentMultilineText(resolved.expanded, leadingIndent);
      const range = new monaco.Range(
        position.lineNumber,
        resolved.startColumn,
        position.lineNumber,
        resolved.endColumn,
      );
      ed.executeEdits('atelier.emmet', [
        { range, text: stripSnippetPlaceholders(indented), forceMoveMarkers: true },
      ]);
    },
  });
}
