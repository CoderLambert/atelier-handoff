/**
 * @file 文件树与置顶列表的 pointerdown 预取守卫。
 * @implementation 仅在主键按下且无修饰键时触发只读文件预取，避免右键菜单或 Ctrl/Cmd/Shift 多选产生无效请求。
 * @updated 2026-12-28T14:06:00-08:00
 */
import type { PointerEvent as ReactPointerEvent } from 'react';
import type { CodeExplorerActions } from '../types';

export function prefetchOnPrimaryPointerDown(
  event: ReactPointerEvent<HTMLElement>,
  filePath: string,
  projectId: string | null,
  actions: CodeExplorerActions,
): void {
  if (event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
    actions.prefetchFileContent?.(filePath, projectId);
  }
}
