/**
 * @file 在 Lexical 编辑器的现有文本范围上绘制命令高亮。
 * @implementation 使用 CSS Custom Highlight，不修改文本节点、选区、撤销历史或引用。
 * @updated 2026-11-30T10:20:00+08:00
 */
import { getDOMTextNode, type LexicalEditor } from 'lexical';
import type { $projectComposerText } from './text-projection';
import type { ComposerEditorSelection } from './types';

const highlightName = 'atelier-composer-command';

export function createComposerTextHighlight() {
  let current: { highlight: Highlight; range: Range } | undefined;

  function clear() {
    if (current) current.highlight.delete(current.range);
    current = undefined;
  }

  function update(
    editor: LexicalEditor,
    projection: ReturnType<typeof $projectComposerText>,
    selection: ComposerEditorSelection | null,
  ) {
    clear();
    if (!selection || selection.start >= selection.end) return;
    const document = editor.getRootElement()?.ownerDocument;
    const view = document?.defaultView;
    const registry = view?.CSS?.highlights;
    if (!document || !registry || !view.Highlight) return;

    const start = projection.pointOf(selection.start);
    const end = projection.pointOf(selection.end);
    if (start?.type !== 'text' || end?.type !== 'text') return;
    const first = getDOMTextNode(editor.getElementByKey(start.key));
    const last = getDOMTextNode(editor.getElementByKey(end.key));
    if (!first || !last || start.offset > first.length || end.offset > last.length) return;

    const range = document.createRange();
    range.setStart(first, start.offset);
    range.setEnd(last, end.offset);
    let highlight = registry.get(highlightName);
    if (!highlight) {
      highlight = new view.Highlight();
      registry.set(highlightName, highlight);
    }
    highlight.add(range);
    current = { highlight, range };
  }

  return { clear, update };
}
