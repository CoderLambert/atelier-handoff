/**
 * @file 在 Lexical 编辑器的现有文本范围上绘制命令与点名高亮。
 * @implementation 使用 CSS Custom Highlight，不修改文本节点、选区、撤销历史或引用。
 * @updated 2026-12-31T23:00:00+08:00
 */
import { getDOMTextNode, type LexicalEditor } from 'lexical';
import type { $projectComposerText } from './text-projection';
import type { ComposerEditorSelection } from './types';

export function createComposerTextHighlight(highlightName = 'atelier-composer-command') {
  const current: { highlight: Highlight; range: Range }[] = [];

  function clear() {
    for (const { highlight, range } of current) highlight.delete(range);
    current.length = 0;
  }

  function update(
    editor: LexicalEditor,
    projection: ReturnType<typeof $projectComposerText>,
    selections: readonly ComposerEditorSelection[],
  ) {
    clear();
    if (!selections.length) return;
    const document = editor.getRootElement()?.ownerDocument;
    const view = document?.defaultView;
    const registry = view?.CSS?.highlights;
    if (!document || !registry || !view.Highlight) return;

    for (const selection of selections) {
      if (selection.start >= selection.end) continue;
      const start = projection.pointOf(selection.start);
      const end = projection.pointOf(selection.end);
      if (start?.type !== 'text' || end?.type !== 'text') continue;
      const first = getDOMTextNode(editor.getElementByKey(start.key));
      const last = getDOMTextNode(editor.getElementByKey(end.key));
      if (!first || !last || start.offset > first.length || end.offset > last.length) continue;

      const range = document.createRange();
      range.setStart(first, start.offset);
      range.setEnd(last, end.offset);
      let highlight = registry.get(highlightName);
      if (!highlight) {
        highlight = new view.Highlight();
        registry.set(highlightName, highlight);
      }
      highlight.add(range);
      current.push({ highlight, range });
    }
  }

  return { clear, update };
}
