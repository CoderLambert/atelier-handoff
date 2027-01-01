/**
 * @file 提供分屏树的有序遍历与局部替换。
 * @implementation 沿首栏到次栏遍历，替换时保留未修改分支，移除叶子时提升兄弟节点。
 * @updated 2027-01-01T00:24:15+08:00
 */
import type { GridNode, Pane } from './types';

export function nodes(root: GridNode): GridNode[] {
  const result: GridNode[] = [];
  function visit(node: GridNode) {
    result.push(node);
    if (node.kind === 'split') {
      visit(node.first);
      visit(node.second);
    }
  }
  visit(root);
  return result;
}

export function panes(root: GridNode) {
  return nodes(root).filter((node) => node.kind === 'pane');
}

export function mapPanes(root: GridNode, transform: (pane: Pane) => GridNode): GridNode {
  if (root.kind === 'pane') return transform(root);
  const first = mapPanes(root.first, transform);
  const second = mapPanes(root.second, transform);
  return first === root.first && second === root.second ? root : { ...root, first, second };
}

export function removePane(root: GridNode, id: string): GridNode {
  if (root.kind === 'pane') return root;
  if (root.first.id === id) return root.second;
  if (root.second.id === id) return root.first;
  return { ...root, first: removePane(root.first, id), second: removePane(root.second, id) };
}

export function createNodeIdAllocator(root: GridNode) {
  const used = new Set(nodes(root).map((n) => n.id));
  let counter = 0;
  return (prefix: 'p' | 's') => {
    let id: string;
    do {
      counter += 1;
      id = prefix + counter;
    } while (used.has(id));
    return id;
  };
}
