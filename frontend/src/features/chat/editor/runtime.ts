/**
 * @file 管理会话编辑器的 Lexical 实例、编辑命令和纯文本读写。
 * @implementation 维护文档、选区和原子引用，支持点名高亮、输入法组合与失焦选区恢复。
 * @updated 2027-01-02T00:58:00+08:00
 */
import { createEmptyHistoryState, registerHistory } from '@lexical/history';
import { registerPlainText } from '@lexical/plain-text';
import {
  $createParagraphNode,
  $getNearestNodeFromDOMNode,
  $getRoot,
  $hasUpdateTag,
  $isLineBreakNode,
  BEFORE_INPUT_COMMAND,
  CLEAR_HISTORY_COMMAND,
  COMMAND_PRIORITY_HIGH,
  COMPOSITION_END_TAG,
  COPY_COMMAND,
  createEditor,
  CUT_COMMAND,
  DROP_COMMAND,
  HISTORY_MERGE_TAG,
  HISTORY_PUSH_TAG,
  INSERT_LINE_BREAK_COMMAND,
  PASTE_COMMAND,
  RootNode,
  SKIP_DOM_SELECTION_TAG,
  type LexicalEditor,
} from 'lexical';
import { $createComposerReferenceNode, ComposerReferenceNode } from './reference-node';
import {
  $projectComposerText,
  $selectComposerSpan,
  $textNodes,
  boundedText,
  canonicalText,
} from './text-projection';
import { agentMentions } from '@features/extensions';
import { createComposerTextHighlight } from './text-highlight';
import type {
  ComposerEditorHandle,
  ComposerEditorHighlightRange,
  ComposerEditorReference,
  ComposerEditorSelection,
  ComposerEditorSnapshot,
} from './types';

const EXTERNAL_SYNC_TAG = 'atelier-draft-sync';

function validReferences(text: string, references: readonly ComposerEditorReference[]) {
  let offset = 0;
  return references.filter(({ start, end, kind, text: literal }) => {
    if (
      !Number.isInteger(start) ||
      !Number.isInteger(end) ||
      start < offset ||
      end <= start ||
      end > text.length ||
      (kind !== 'quote' && literal.includes('\n')) ||
      text.slice(start, end) !== literal
    )
      return false;
    offset = end;
    return true;
  });
}

function $writeText(text: string, references: readonly ComposerEditorReference[]) {
  const paragraph = $createParagraphNode();
  let offset = 0;
  for (const reference of references) {
    paragraph.append(
      ...$textNodes(text.slice(offset, reference.start)),
      $createComposerReferenceNode(reference),
    );
    offset = reference.end;
  }
  paragraph.append(...$textNodes(text.slice(offset)));
  $getRoot().clear().append(paragraph);
}

function sameReferences(
  a: readonly ComposerEditorReference[],
  b: readonly ComposerEditorReference[],
) {
  return (
    a.length === b.length &&
    a.every((reference, index) => {
      const previous = b[index];
      return (
        previous &&
        reference.start === previous.start &&
        reference.end === previous.end &&
        reference.text === previous.text &&
        reference.kind === previous.kind &&
        reference.id === previous.id &&
        reference.version === previous.version &&
        reference.binding?.slug === previous.binding?.slug &&
        reference.binding?.id === previous.binding?.id &&
        reference.binding?.source === previous.binding?.source &&
        reference.binding?.version === previous.binding?.version
      );
    })
  );
}

function sameSelection(a: ComposerEditorSelection, b: ComposerEditorSelection) {
  return a.start === b.start && a.end === b.end;
}

function $expandReferenceSelection(
  projection: ReturnType<typeof $projectComposerText>,
  selection: ComposerEditorSelection,
) {
  let { start, end } = selection;
  for (const reference of projection.references) {
    if (start === end && reference.start < start && start < reference.end) {
      start = end = start - reference.start < reference.end - end ? reference.start : reference.end;
    } else if (start < reference.end && end > reference.start) {
      start = Math.min(start, reference.start);
      end = Math.max(end, reference.end);
    }
  }
  return { start, end };
}

function $copyText(event: ClipboardEvent, cut: boolean) {
  const projection = $projectComposerText();
  if (
    !event.clipboardData ||
    !projection.selection ||
    projection.selection.start === projection.selection.end
  )
    return false;
  const { start, end } = $expandReferenceSelection(projection, projection.selection);
  event.preventDefault();
  event.clipboardData.setData('text/plain', projection.text.slice(start, end));
  if (cut) $selectComposerSpan(projection, { start, end })?.removeText();
  return true;
}

function $pasteText(raw: string, limit: number) {
  const projection = $projectComposerText();
  if (!projection.selection || !raw) return;
  const range = $expandReferenceSelection(projection, projection.selection);
  const text = boundedText(
    canonicalText(raw),
    limit - projection.text.length + range.end - range.start,
  );
  if (text) $selectComposerSpan(projection, range)?.insertNodes($textNodes(text));
}

function $limitComposition(previous: string, limit: number) {
  const projection = $projectComposerText();
  const { text } = projection;
  if (text.length <= limit || text.length <= previous.length) return;
  // Keep both sides of the edit and limit only the native IME commit.
  let start = 0;
  while (start < previous.length && text[start] === previous[start]) start++;
  if (start && /[\uDC00-\uDFFF]/u.test(text.charAt(start))) start--;
  let suffix = 0;
  while (suffix < previous.length - start && text.at(-1 - suffix) === previous.at(-1 - suffix))
    suffix++;
  if (suffix && /[\uDC00-\uDFFF]/u.test(text.charAt(text.length - suffix))) suffix--;
  const end = text.length - suffix;
  const keep = boundedText(text.slice(start, end), limit - start - suffix);
  $selectComposerSpan(projection, { start: start + keep.length, end })?.removeText();
}

interface RuntimeOptions {
  text: string;
  references?: readonly ComposerEditorReference[];
  maxLength: () => number;
  onChange: (snapshot: ComposerEditorSnapshot) => void;
}

export interface ComposerEditorRuntime extends ComposerEditorHandle {
  readonly editor: LexicalEditor;
  attach(element: HTMLDivElement): () => void;
  setHighlightRange(findRange?: ComposerEditorHighlightRange): void;
}

export function createComposerEditorRuntime(options: RuntimeOptions): ComposerEditorRuntime {
  const editor = createEditor({ namespace: 'AtelierComposer', nodes: [ComposerReferenceNode] });
  const history = createEmptyHistoryState();
  const listeners = new Set<(snapshot: ComposerEditorSnapshot) => void>();
  const initialText = canonicalText(options.text);
  let snapshot: ComposerEditorSnapshot = {
    text: initialText,
    start: initialText.length,
    end: initialText.length,
  };
  let references: readonly ComposerEditorReference[] = [];
  let element: HTMLDivElement | null = null;
  let composing = false;
  let pendingSync: (() => void) | undefined;
  let findHighlightRange: ComposerEditorHighlightRange | undefined;
  const highlight = createComposerTextHighlight();
  const roles = createComposerTextHighlight('atelier-composer-agent');

  function updateHighlight(projection: ReturnType<typeof $projectComposerText>) {
    if (!element) return;
    const command = findHighlightRange?.(projection.text);
    highlight.update(editor, projection, command ? [command] : []);
    roles.update(editor, projection, agentMentions(projection.text));
  }

  function refreshHighlight() {
    if (element && !composing && !editor.isComposing()) {
      updateHighlight(editor.getEditorState().read($projectComposerText));
    }
  }

  editor.update(
    () => {
      $writeText(initialText, validReferences(initialText, options.references ?? []));
      references = $projectComposerText().references;
    },
    { discrete: true },
  );
  history.current = { editor, editorState: editor.getEditorState() };

  function observe(
    { text, references: nextReferences, selection }: ReturnType<typeof $projectComposerText>,
    external: boolean,
  ) {
    const next = {
      text,
      start: Math.min(selection?.start ?? snapshot.start, text.length),
      end: Math.min(selection?.end ?? snapshot.end, text.length),
    };
    const changed = snapshot.text !== next.text || !sameReferences(references, nextReferences);
    if (!changed && sameSelection(next, snapshot)) return;
    if (element && !snapshot.text !== !text) element.dataset.empty = String(!text);
    snapshot = next;
    references = nextReferences;
    if (changed && !external) options.onChange(snapshot);
    for (const listener of listeners) listener(snapshot);
  }

  function updateFromExternal(
    text: string,
    selection?: ComposerEditorSelection,
    refs?: readonly ComposerEditorReference[],
  ) {
    const normalized = canonicalText(text);
    const textChanged = normalized !== snapshot.text;
    const nextReferences = refs === undefined ? undefined : validReferences(normalized, refs);
    const contentChanged =
      textChanged || (nextReferences !== undefined && !sameReferences(references, nextReferences));
    if (!contentChanged && (!selection || sameSelection(selection, snapshot))) return;
    if (composing || editor.isComposing()) {
      pendingSync = () => updateFromExternal(text, selection, refs);
      return;
    }
    const hasFocus = element !== null && element.ownerDocument.activeElement === element;
    editor.update(
      () => {
        if (contentChanged) {
          editor.dispatchCommand(CLEAR_HISTORY_COMMAND, undefined);
          $writeText(normalized, nextReferences ?? []);
        }
        const projection = $projectComposerText();
        const range =
          selection ??
          (textChanged ? { start: normalized.length, end: normalized.length } : snapshot);
        $selectComposerSpan(projection, $expandReferenceSelection(projection, range));
      },
      {
        discrete: true,
        tag: [EXTERNAL_SYNC_TAG, HISTORY_MERGE_TAG, ...(hasFocus ? [] : [SKIP_DOM_SELECTION_TAG])],
      },
    );
  }

  registerPlainText(editor);
  registerHistory(editor, history, 300, Date.now, undefined, 100);
  editor.registerNodeTransform(RootNode, () => {
    if ($hasUpdateTag(COMPOSITION_END_TAG) && !editor.isComposing()) {
      $limitComposition(snapshot.text, options.maxLength());
    }
  });
  editor.registerUpdateListener(({ editorState, tags, dirtyElements, dirtyLeaves }) => {
    if (composing || editor.isComposing()) return;
    const projection = editorState.read($projectComposerText);
    if (dirtyElements.size || dirtyLeaves.size) updateHighlight(projection);
    observe(projection, tags.has(EXTERNAL_SYNC_TAG));
  });
  editor.registerCommand(
    BEFORE_INPUT_COMMAND,
    (event) => {
      if (
        composing ||
        editor.isComposing() ||
        !event.data ||
        (event.inputType !== 'insertText' && event.inputType !== 'insertReplacementText')
      )
        return false;
      // Most typing can use Lexical's native path without a second document walk.
      if (snapshot.text.length + event.data.length <= options.maxLength()) return false;
      const projection = $projectComposerText();
      if (!projection.selection) return false;
      const { start, end } = $expandReferenceSelection(projection, projection.selection);
      if (projection.text.length - (end - start) + event.data.length <= options.maxLength())
        return false;
      event.preventDefault();
      $pasteText(event.data, options.maxLength());
      return true;
    },
    COMMAND_PRIORITY_HIGH,
  );
  editor.registerCommand(
    INSERT_LINE_BREAK_COMMAND,
    () => {
      if (composing || editor.isComposing() || snapshot.text.length < options.maxLength())
        return false;
      const { text, selection } = $projectComposerText();
      return (
        selection !== null && text.length - (selection.end - selection.start) >= options.maxLength()
      );
    },
    COMMAND_PRIORITY_HIGH,
  );
  editor.registerCommand(
    PASTE_COMMAND,
    (event) => {
      event.preventDefault();
      if ('clipboardData' in event && event.clipboardData) {
        $pasteText(event.clipboardData.getData('text/plain'), options.maxLength());
      }
      return true;
    },
    COMMAND_PRIORITY_HIGH,
  );
  editor.registerCommand(
    DROP_COMMAND,
    (event) => {
      // A native drop must not insert HTML or navigate the Electron window.
      event.preventDefault();
      return true;
    },
    COMMAND_PRIORITY_HIGH,
  );
  editor.registerCommand(
    COPY_COMMAND,
    (event) => !!event && 'clipboardData' in event && $copyText(event, false),
    COMMAND_PRIORITY_HIGH,
  );
  editor.registerCommand(
    CUT_COMMAND,
    (event) => !!event && 'clipboardData' in event && $copyText(event, true),
    COMMAND_PRIORITY_HIGH,
  );

  function flush() {
    // A captured action must see native edits that Lexical has queued in this task.
    if (!composing && !editor.isComposing()) editor.read(() => {});
  }

  function attach(root: HTMLDivElement) {
    element = root;
    root.dataset.empty = String(!snapshot.text);
    editor.setRootElement(root);
    refreshHighlight();
    const startComposition = () => {
      composing = true;
    };
    const finishComposition = () => {
      composing = false;
      queueMicrotask(() => {
        if (element !== root || composing || editor.isComposing()) return;
        flush(); // Commit the native composition before applying an external draft.
        const sync = pendingSync;
        pendingSync = undefined;
        if (sync) sync();
        refreshHighlight();
      });
    };
    const removeQuoteOnCloseClick = (event: MouseEvent) => {
      if (event.button !== 0 || !editor.isEditable() || composing || editor.isComposing()) return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      const quoteEl = target?.closest<HTMLElement>('[data-reference-kind="quote"]');
      if (!quoteEl || !root.contains(quoteEl)) return;
      const rect = quoteEl.getBoundingClientRect();
      const hitSize = 32;
      if (
        event.clientX < rect.right - hitSize ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.top + hitSize
      ) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      editor.update(
        () => {
          const node = $getNearestNodeFromDOMNode(quoteEl);
          if (!(node instanceof ComposerReferenceNode) || node.kind !== 'quote') return;
          for (let i = 0; i < 2; i++) {
            const next = node.getNextSibling();
            if (next && $isLineBreakNode(next)) next.remove();
            else break;
          }
          node.remove();
        },
        { discrete: true, tag: HISTORY_PUSH_TAG },
      );
      root.focus();
    };
    root.addEventListener('compositionstart', startComposition, true);
    root.addEventListener('compositionend', finishComposition, true);
    root.addEventListener('mousedown', removeQuoteOnCloseClick, true);
    return () => {
      root.removeEventListener('compositionstart', startComposition, true);
      root.removeEventListener('compositionend', finishComposition, true);
      root.removeEventListener('mousedown', removeQuoteOnCloseClick, true);
      highlight.clear();
      roles.clear();
      editor.setRootElement(null);
      element = null;
      composing = false;
      pendingSync = undefined;
    };
  }

  return {
    editor,
    attach,
    setHighlightRange(findRange) {
      findHighlightRange = findRange;
      if (findRange) refreshHighlight();
      else highlight.clear();
    },
    get element() {
      return element;
    },
    focus(caret) {
      const previous = snapshot;
      element?.focus();
      if (!caret || composing || editor.isComposing()) return;
      editor.update(
        () => {
          if (caret === 'restore') {
            const projection = $projectComposerText();
            if (projection.text === previous.text) $selectComposerSpan(projection, previous);
          } else $getRoot().selectEnd();
        },
        { discrete: true, tag: HISTORY_MERGE_TAG },
      );
    },
    flush,
    getSnapshot() {
      return snapshot;
    },
    getReferences() {
      return references;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setText: updateFromExternal,
    replaceSpan(start, end, raw, reference) {
      if (
        composing ||
        editor.isComposing() ||
        !Number.isInteger(start) ||
        !Number.isInteger(end) ||
        start < 0 ||
        end < start
      )
        return false;
      const text = canonicalText(raw);
      if (
        reference &&
        (!reference.text ||
          (reference.kind !== 'quote' && reference.text.includes('\n')) ||
          !text.startsWith(reference.text))
      )
        return false;
      let replaced = false;
      editor.update(
        () => {
          const projection = $projectComposerText();
          if (
            end > projection.text.length ||
            (reference &&
              projection.references.length >= 128 &&
              !projection.references.some((ref) => start <= ref.start && end >= ref.end)) ||
            (text && projection.text.length - (end - start) + text.length > options.maxLength())
          )
            return;
          const selection = $selectComposerSpan(projection, { start, end });
          if (!selection) return;
          if (reference) {
            selection.insertNodes([
              $createComposerReferenceNode(reference),
              ...$textNodes(text.slice(reference.text.length)),
            ]);
          } else if (text) {
            selection.insertNodes($textNodes(text));
          } else {
            selection.removeText();
          }
          replaced = true;
        },
        { discrete: true, tag: HISTORY_PUSH_TAG },
      );
      return replaced;
    },
  };
}
