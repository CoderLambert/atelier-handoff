/**
 * @file 提供内置 TODO/FIXME/HACK/NOTE 语义高亮装饰器扩展（builtin.todo-highlight）。
 * @implementation 扫描编辑器注释行内的标记词并渲染克制的语义胶囊装饰（严格走 --ui-* 主题令牌），内置防抖与行数上限，停用或卸载时完整 dispose 清理。
 * @updated 2026-12-21T06:31:00-08:00
 */
import type * as Monaco from 'monaco-editor';
import type { MonacoClientExtension, MonacoExtensionActivationContext } from './types';

export type TodoHighlightKind = 'todo' | 'fixme' | 'hack' | 'note';

export interface TodoHighlightMatch {
  readonly kind: TodoHighlightKind;
  readonly tag: string;
  readonly lineNumber: number;
  readonly startColumn: number;
  readonly endColumn: number;
}

const MAX_SCAN_LINES = 5000;
const DEBOUNCE_MS = 150;
const STYLE_ELEMENT_ID = 'atelier-todo-highlight-styles';

const TAG_TO_KIND: Readonly<Record<string, TodoHighlightKind>> = {
  TODO: 'todo',
  FIXME: 'fixme',
  BUG: 'fixme',
  HACK: 'hack',
  XXX: 'hack',
  NOTE: 'note',
};

const TAG_CLASS_NAME: Readonly<Record<TodoHighlightKind, string>> = {
  todo: 'atelier-todo-mark-todo',
  fixme: 'atelier-todo-mark-fixme',
  hack: 'atelier-todo-mark-hack',
  note: 'atelier-todo-mark-note',
};

// Matches comment-prefixed lines (//, #, /*, *, <!--) containing marker tags with word boundaries.
const COMMENT_MARKER_REGEX =
  /(?:\/\/|\/\*+|\*|#|<!--)\s*.*?\b(TODO|FIXME|BUG|HACK|XXX|NOTE)(?:\s*\([^)]*\))?(?::|\s|$)/giu;

// Fallback for inline trailing comments or plain text notes ending with colon.
const STRICT_TAG_REGEX = /\b(TODO|FIXME|BUG|HACK|XXX|NOTE)(?:\s*\([^)]*\))?:/gu;

export function scanTodoHighlights(text: string): readonly TodoHighlightMatch[] {
  const matches: TodoHighlightMatch[] = [];
  const lines = text.split(/\r?\n/u);
  const limit = Math.min(lines.length, MAX_SCAN_LINES);

  for (let i = 0; i < limit; i++) {
    const line = lines[i] ?? '';
    if (line.length > 2000) continue;
    const seenCols = new Set<number>();

    COMMENT_MARKER_REGEX.lastIndex = 0;
    let match: RegExpExecArray | null = COMMENT_MARKER_REGEX.exec(line);
    while (match !== null) {
      const rawTag = match[1];
      if (rawTag) {
        const tag = rawTag.toUpperCase();
        const kind = TAG_TO_KIND[tag];
        const tagOffset = match[0].toUpperCase().lastIndexOf(tag);
        const startIdx = match.index + Math.max(0, tagOffset);
        if (kind && !seenCols.has(startIdx)) {
          seenCols.add(startIdx);
          matches.push({
            kind,
            tag,
            lineNumber: i + 1,
            startColumn: startIdx + 1,
            endColumn: startIdx + tag.length + 1,
          });
        }
      }
      match = COMMENT_MARKER_REGEX.exec(line);
    }

    STRICT_TAG_REGEX.lastIndex = 0;
    let strictMatch: RegExpExecArray | null = STRICT_TAG_REGEX.exec(line);
    while (strictMatch !== null) {
      const rawTag = strictMatch[1];
      if (rawTag) {
        const tag = rawTag.toUpperCase();
        const kind = TAG_TO_KIND[tag];
        const startIdx = strictMatch.index;
        if (kind && !seenCols.has(startIdx)) {
          seenCols.add(startIdx);
          matches.push({
            kind,
            tag,
            lineNumber: i + 1,
            startColumn: startIdx + 1,
            endColumn: startIdx + tag.length + 1,
          });
        }
      }
      strictMatch = STRICT_TAG_REGEX.exec(line);
    }
  }

  return matches;
}

function ensureTodoHighlightStyles(): void {
  if (typeof document === 'undefined') return;
  if (document.getElementById(STYLE_ELEMENT_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ELEMENT_ID;
  style.textContent = [
    '.atelier-todo-mark-todo,',
    '.atelier-todo-mark-fixme,',
    '.atelier-todo-mark-hack,',
    '.atelier-todo-mark-note {',
    '  border-radius: 3px;',
    '  font-weight: 600;',
    '  padding: 0 2px;',
    '}',
    '.atelier-todo-mark-todo {',
    '  color: var(--ui-accent-foreground, var(--ui-foreground));',
    '  background-color: color-mix(in srgb, var(--ui-accent, var(--ui-primary)) 18%, transparent);',
    '}',
    '.atelier-todo-mark-fixme {',
    '  color: var(--ui-destructive, var(--ui-foreground));',
    '  background-color: color-mix(in srgb, var(--ui-destructive, var(--ui-foreground)) 16%, transparent);',
    '}',
    '.atelier-todo-mark-hack {',
    '  color: var(--ui-foreground);',
    '  background-color: color-mix(in srgb, var(--ui-muted-foreground) 22%, transparent);',
    '}',
    '.atelier-todo-mark-note {',
    '  color: var(--ui-primary, var(--ui-foreground));',
    '  background-color: color-mix(in srgb, var(--ui-primary, var(--ui-foreground)) 14%, transparent);',
    '}',
  ].join('\n');
  document.head.appendChild(style);
}

function removeTodoHighlightStyles(): void {
  if (typeof document === 'undefined') return;
  const el = document.getElementById(STYLE_ELEMENT_ID);
  el?.remove();
}

export const todoHighlightExtension: MonacoClientExtension = {
  id: 'builtin.todo-highlight',
  activate(ctx: MonacoExtensionActivationContext): Monaco.IDisposable {
    ensureTodoHighlightStyles();

    const mountSub = ctx.onDidMountEditor((editor) => {
      let decorationIds: string[] = [];
      let timer: ReturnType<typeof setTimeout> | undefined;
      let contentSub: Monaco.IDisposable | undefined;
      let disposed = false;

      const clearDecorations = () => {
        if (decorationIds.length > 0 && typeof editor.deltaDecorations === 'function') {
          decorationIds = editor.deltaDecorations(decorationIds, []);
        }
      };

      const applyDecorations = () => {
        if (disposed) return;
        const model = editor.getModel();
        if (!model || model.isDisposed()) {
          clearDecorations();
          return;
        }
        const lineCount =
          typeof model.getLineCount === 'function' ? model.getLineCount() : 0;
        if (lineCount > MAX_SCAN_LINES) {
          clearDecorations();
          return;
        }
        const text = model.getValue();
        const hits = scanTodoHighlights(text);
        if (typeof editor.deltaDecorations !== 'function') return;
        decorationIds = editor.deltaDecorations(
          decorationIds,
          hits.map((hit) => ({
            range: {
              startLineNumber: hit.lineNumber,
              startColumn: hit.startColumn,
              endLineNumber: hit.lineNumber,
              endColumn: hit.endColumn,
            },
            options: {
              inlineClassName: TAG_CLASS_NAME[hit.kind],
              stickiness:
                ctx.monaco.editor?.TrackedRangeStickiness?.NeverGrowsWhenTypingAtEdges ?? 1,
            },
          })),
        );
      };

      const scheduleApply = () => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(applyDecorations, DEBOUNCE_MS);
      };

      const bindModel = () => {
        contentSub?.dispose();
        contentSub = undefined;
        const model = editor.getModel();
        if (model && !model.isDisposed() && typeof model.onDidChangeContent === 'function') {
          contentSub = model.onDidChangeContent(scheduleApply);
        }
        applyDecorations();
      };

      const modelSub =
        typeof editor.onDidChangeModel === 'function'
          ? editor.onDidChangeModel(bindModel)
          : undefined;
      bindModel();

      return {
        dispose() {
          disposed = true;
          if (timer) clearTimeout(timer);
          contentSub?.dispose();
          modelSub?.dispose();
          clearDecorations();
        },
      };
    });

    return {
      dispose() {
        mountSub.dispose();
        removeTodoHighlightStyles();
      },
    };
  },
};
