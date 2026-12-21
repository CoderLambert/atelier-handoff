/**
 * @file 提供内置 TODO/FIXME/HACK/NOTE 语义高亮装饰器扩展（builtin.todo-highlight）。
 * @implementation 线性扫描注释片段内的标记词并渲染克制的语义胶囊装饰（严格走 --ui-* 主题令牌），避免 ReDoS 与代码误报，内置引用计数样式管理与完整 dispose 清理。
 * @updated 2026-12-21T08:35:00-08:00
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
const MAX_LINE_LENGTH = 2000;
const DEBOUNCE_MS = 150;
const STYLE_ELEMENT_ID = 'atelier-todo-highlight-styles';

let activeStyleRefCount = 0;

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

// Linear, non-backtracking tag matcher applied strictly inside comment slices.
const COMMENT_TAG_REGEX =
  /\b(TODO|FIXME|BUG|HACK|XXX|NOTE)(?:\s*\([^)\r\n]{0,60}\))?(?::|\s|$)/giu;

/**
 * Finds the start index of a comment segment on a single line in O(N) time,
 * skipping string literals so URLs (`https://...`), hex colors (`#fff`), and
 * multiplication (`a * b`) do not trigger false-positive highlights.
 */
function findCommentStartIndex(line: string): number {
  const len = line.length;
  let i = 0;

  // Skip leading whitespace to detect line-leading JSDoc `*` or `#` comments.
  while (i < len && (line[i] === ' ' || line[i] === '\t')) {
    i++;
  }
  if (i >= len) return -1;
  if (line[i] === '*' && (i + 1 === len || line[i + 1] === ' ' || line[i + 1] === '\t')) {
    return i + 1;
  }
  if (line[i] === '#') {
    return i + 1;
  }

  let quote: string | null = null;
  for (; i < len; i++) {
    const ch = line[i];
    if (quote !== null) {
      if (ch === '\\') {
        i++;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }

    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
      continue;
    }

    if (ch === '/' && i + 1 < len) {
      const next = line[i + 1];
      if (next === '/' || next === '*') {
        return i + 2;
      }
    }
    if (ch === '<' && line.startsWith('<!--', i)) {
      return i + 4;
    }
    if (ch === '#' && (i === 0 || line[i - 1] === ' ' || line[i - 1] === '\t')) {
      return i + 1;
    }
  }

  return -1;
}

export function scanTodoHighlights(text: string): readonly TodoHighlightMatch[] {
  const matches: TodoHighlightMatch[] = [];
  const lines = text.split(/\r?\n/u);
  const limit = Math.min(lines.length, MAX_SCAN_LINES);

  for (let i = 0; i < limit; i++) {
    const line = lines[i] ?? '';
    if (line.length === 0 || line.length > MAX_LINE_LENGTH) continue;

    const commentStart = findCommentStartIndex(line);
    if (commentStart < 0 || commentStart >= line.length) continue;

    const commentSlice = line.slice(commentStart);
    COMMENT_TAG_REGEX.lastIndex = 0;
    let match: RegExpExecArray | null = COMMENT_TAG_REGEX.exec(commentSlice);
    while (match !== null) {
      const rawTag = match[1];
      if (rawTag) {
        const tag = rawTag.toUpperCase();
        const kind = TAG_TO_KIND[tag];
        // match[0] always starts at the exact tag boundary because of \b(TODO|...)
        const startIdx = commentStart + match.index;
        if (kind) {
          matches.push({
            kind,
            tag,
            lineNumber: i + 1,
            startColumn: startIdx + 1,
            endColumn: startIdx + rawTag.length + 1,
          });
        }
      }
      match = COMMENT_TAG_REGEX.exec(commentSlice);
    }
  }

  return matches;
}

function retainTodoHighlightStyles(): void {
  activeStyleRefCount += 1;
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

function releaseTodoHighlightStyles(): void {
  activeStyleRefCount = Math.max(0, activeStyleRefCount - 1);
  if (activeStyleRefCount > 0 || typeof document === 'undefined') return;
  document.getElementById(STYLE_ELEMENT_ID)?.remove();
}

export const todoHighlightExtension: MonacoClientExtension = {
  id: 'builtin.todo-highlight',
  activate(ctx: MonacoExtensionActivationContext): Monaco.IDisposable {
    retainTodoHighlightStyles();

    const mountSub = ctx.onDidMountEditor((editor) => {
      let decorations: Monaco.editor.IEditorDecorationsCollection | undefined;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let contentSub: Monaco.IDisposable | undefined;
      let disposed = false;

      const ensureCollection = (): Monaco.editor.IEditorDecorationsCollection | undefined => {
        if (decorations) return decorations;
        if (typeof editor.createDecorationsCollection !== 'function') return undefined;
        decorations = editor.createDecorationsCollection();
        return decorations;
      };

      const clearDecorations = () => {
        if (!decorations) return;
        try {
          decorations.clear();
        } catch {
          decorations = undefined;
        }
      };

      const applyDecorations = () => {
        if (disposed) return;
        const model = editor.getModel();
        if (!model || model.isDisposed()) {
          clearDecorations();
          return;
        }
        const lineCount = typeof model.getLineCount === 'function' ? model.getLineCount() : 0;
        if (lineCount > MAX_SCAN_LINES) {
          clearDecorations();
          return;
        }
        const collection = ensureCollection();
        if (!collection) return;
        const text = model.getValue();
        const hits = scanTodoHighlights(text);
        collection.set(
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
        releaseTodoHighlightStyles();
      },
    };
  },
};
