/**
 * @file 在 Lexical 树和会话纯文本之间映射 UTF-16 坐标。
 * @implementation 显式保留软换行和块间单换行；行内引用只能从边界编辑。
 * @updated 2027-01-01T00:49:23+08:00
 */
import {
  $createLineBreakNode,
  $createRangeSelection,
  $createTextNode,
  $getRoot,
  $getSelection,
  $isElementNode,
  $isLineBreakNode,
  $isRangeSelection,
  $isTextNode,
  $setSelection,
  type ElementNode,
  type NodeKey,
  type PointType,
} from 'lexical';
import { ComposerReferenceNode } from './reference-node';
import type { ComposerEditorReference, ComposerEditorSelection } from './types';

type Point = Pick<PointType, 'key' | 'offset' | 'type'>;

export function canonicalText(text: string): string {
  return text.replace(/\r\n?/g, '\n');
}

export function boundedText(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text;
  const prefix = text.slice(0, Math.max(0, maxLength));
  // Do not persist half of an emoji when the UTF-16 budget cuts its pair.
  return /[\uD800-\uDBFF]$/u.test(prefix) ? prefix.slice(0, -1) : prefix;
}

export function $textNodes(text: string) {
  return text
    .split('\n')
    .flatMap((line, index) => [
      ...(index === 0 ? [] : [$createLineBreakNode()]),
      ...(line ? [$createTextNode(line)] : []),
    ]);
}

export function $projectComposerText() {
  const root = $getRoot();
  const chunks: string[] = [];
  const references: ComposerEditorReference[] = [];
  const elementOffsets = new Map<NodeKey, number[]>();
  const textOffsets = new Map<NodeKey, number>();
  const spans: { key: NodeKey; start: number; end: number }[] = [];
  const boundaries = new Map<number, Point>();
  let offset = 0;

  function append(text: string) {
    chunks.push(text);
    offset += text.length;
  }

  function walk(parent: ElementNode) {
    const key = parent.getKey();
    const children = parent.getChildren();
    const offsets: number[] = [];
    elementOffsets.set(key, offsets);
    for (const [index, child] of children.entries()) {
      if (parent === root && index > 0) append('\n');
      offsets.push(offset);
      boundaries.set(offset, { key, offset: index, type: 'element' });
      if ($isElementNode(child)) {
        walk(child);
      } else if ($isTextNode(child)) {
        const text = child.getTextContent();
        const start = offset;
        const nodeKey = child.getKey();
        textOffsets.set(nodeKey, start);
        append(text);
        if (child instanceof ComposerReferenceNode) {
          references.push({
            start,
            end: offset,
            text,
            kind: child.kind,
            ...(child.binding && { binding: child.binding }),
            ...(child.referenceId === undefined ? {} : { id: child.referenceId }),
            ...(child.referenceVersion === undefined ? {} : { version: child.referenceVersion }),
          });
        } else {
          spans.push({ key: nodeKey, start, end: offset });
        }
      } else if ($isLineBreakNode(child)) {
        append('\n');
      }
    }
    offsets.push(offset);
    // Prefer a paragraph position at a document edge over the root position.
    if (parent !== root || !boundaries.has(offset))
      boundaries.set(offset, { key, offset: children.length, type: 'element' });
  }
  walk(root);

  const offsetOf = (point: PointType) =>
    point.type === 'text'
      ? (textOffsets.get(point.key) ?? 0) + point.offset
      : (elementOffsets.get(point.key)?.[point.offset] ?? offset);
  const pointOf = (position: number): Point | undefined => {
    const span = spans.find(({ start, end }) => position >= start && position <= end);
    if (span) return { key: span.key, offset: position - span.start, type: 'text' };
    return boundaries.get(position);
  };

  const selection = $getSelection();
  const anchor = $isRangeSelection(selection) ? offsetOf(selection.anchor) : undefined;
  const focus = $isRangeSelection(selection) ? offsetOf(selection.focus) : undefined;
  return {
    text: chunks.join(''),
    references,
    selection:
      anchor === undefined || focus === undefined
        ? null
        : { start: Math.min(anchor, focus), end: Math.max(anchor, focus) },
    pointOf,
  };
}

export function $selectComposerSpan(
  projection: ReturnType<typeof $projectComposerText>,
  { start, end }: ComposerEditorSelection,
) {
  const anchor = projection.pointOf(start);
  const focus = projection.pointOf(end);
  if (!anchor || !focus) return;
  const selection = $createRangeSelection();
  selection.anchor.set(anchor.key, anchor.offset, anchor.type);
  selection.focus.set(focus.key, focus.offset, focus.type);
  $setSelection(selection);
  return selection;
}
