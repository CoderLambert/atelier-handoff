/**
 * @file 提供 Code Explorer IDE 列表键盘导航（↑/↓/Home/End/Enter/Escape）纯索引计算逻辑。
 * @implementation 支持空列表边界保护与环形上下移动，便于无 DOM 单元测试与多视图复用。
 * @updated 2026-12-29T23:25:00-08:00
 */

export interface ListNavigationResult {
  readonly action: 'move' | 'select' | 'escape' | 'none';
  readonly nextIndex: number;
}

export function resolveListNavigationKey(
  key: string,
  currentIndex: number,
  itemCount: number,
): ListNavigationResult {
  if (key === 'Escape') {
    return { action: 'escape', nextIndex: itemCount > 0 ? currentIndex : -1 };
  }
  if (itemCount <= 0) {
    return { action: 'none', nextIndex: -1 };
  }
  if (key === 'ArrowDown') {
    const next = currentIndex < 0 ? 0 : (currentIndex + 1) % itemCount;
    return { action: 'move', nextIndex: next };
  }
  if (key === 'ArrowUp') {
    const next = currentIndex <= 0 ? itemCount - 1 : currentIndex - 1;
    return { action: 'move', nextIndex: next };
  }
  if (key === 'Home') {
    return { action: 'move', nextIndex: 0 };
  }
  if (key === 'End') {
    return { action: 'move', nextIndex: itemCount - 1 };
  }
  if (key === 'Enter') {
    if (currentIndex >= 0 && currentIndex < itemCount) {
      return { action: 'select', nextIndex: currentIndex };
    }
    return { action: 'none', nextIndex: currentIndex };
  }
  return { action: 'none', nextIndex: currentIndex };
}
