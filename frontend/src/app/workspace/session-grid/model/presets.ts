/**
 * @file 构造六种布局并在栏数变化时重排会话。
 * @implementation 按阅读顺序保留连续标签组，给新增栏让出标签，优先激活原焦点会话。
 * @updated 2027-01-01T00:24:15+08:00
 */
import { createNodeIdAllocator, panes } from './tree';
import type { GridLayout, GridNode, Pane, Preset } from './types';

const counts: Record<Preset, number> = { one: 1, two: 2, three: 3, lead: 3, four: 4, six: 6 };

export function applyPreset(grid: GridLayout, preset: Preset): GridLayout {
  const previous = panes(grid.root);
  const focused = previous.find((p) => p.id === grid.focus)?.active;
  const allocate = createNodeIdAllocator(grid.root);
  const tabs = previous.flatMap((p) => p.tabs);
  const count = counts[preset];
  let offset = 0;
  let position = 0;
  let focus = previous.slice(0, count).some((p) => p.id === grid.focus)
    ? grid.focus
    : (previous[0]?.id ?? grid.focus);

  function leaf(): Pane {
    const old = previous[position++];
    if (count === previous.length && old) return old;
    const remaining = count - position;
    // Keep existing group boundaries where possible, reserving a tab for each later pane.
    const available = tabs.length - offset;
    const capacity = Math.max(1, available - remaining);
    const preferred = Math.max(1, old?.tabs.length ?? 1);
    const size = remaining === 0 ? available : Math.min(available, capacity, preferred);
    const group = tabs.slice(offset, offset + size);
    offset += size;
    const id = old?.id ?? allocate('p');
    const active =
      focused && group.includes(focused)
        ? focused
        : old?.active && group.includes(old.active)
          ? old.active
          : (group[0] ?? null);
    if (focused && active === focused) focus = id;
    return { kind: 'pane', id, tabs: group, active };
  }
  function split(
    axis: 'horizontal' | 'vertical',
    first: GridNode,
    second: GridNode,
    ratio = 0.5,
  ): GridNode {
    return { kind: 'split', id: allocate('s'), axis, ratio, first, second };
  }
  const pair = () => split('horizontal', leaf(), leaf());
  const triple = () => split('horizontal', leaf(), pair(), 1 / 3);
  function build(): GridNode {
    switch (preset) {
      case 'one':
        return leaf();
      case 'two':
        return pair();
      case 'three':
        return triple();
      case 'lead':
        return split('horizontal', leaf(), split('vertical', leaf(), leaf()), 0.6);
      case 'four':
        return split('vertical', pair(), pair());
      case 'six':
        return split('vertical', triple(), triple());
    }
  }
  const root = build();
  return { ...grid, root, focus };
}
