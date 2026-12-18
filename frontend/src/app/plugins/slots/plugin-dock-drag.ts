/**
 * @file 提供插件面板快捷键（Alt / Shift）+ 鼠标拖拽或把手直拖停靠手势控制器。
 * @implementation 监听 pointermove/pointerup/Escape，内置 6px 死区防误触，实时命中 [data-plugin-dock-stage] 的左/右/底三区热区并驱动 PluginLayoutStore 停靠状态。
 * @updated 2026-12-18T15:00:00+08:00
 */
import type { PointerEvent as ReactPointerEvent } from 'react';
import {
  pluginLayoutStore,
  resolveDockDropZone,
  SIDE_DOCK_MIN_VIEWPORT_WIDTH,
  type PluginDockPosition,
} from './plugin-layout-store';

const DRAG_DEADZONE_PX = 6;

export interface StartPluginDockDragOptions {
  readonly label: string;
  readonly requireModifier?: boolean;
}

function hitTestStageDropZone(clientX: number, clientY: number): PluginDockPosition | null {
  const stage = document.querySelector<HTMLElement>('[data-plugin-dock-stage]');
  if (!stage) return null;
  const target = resolveDockDropZone(stage.getBoundingClientRect(), clientX, clientY);
  if (target && target !== 'bottom' && window.innerWidth < SIDE_DOCK_MIN_VIEWPORT_WIDTH) {
    return 'bottom';
  }
  return target;
}

export function startPluginDockDragGesture(
  event: ReactPointerEvent<HTMLElement>,
  options: StartPluginDockDragOptions,
): boolean {
  if (event.button !== 0) return false;
  const requireModifier = options.requireModifier ?? false;
  if (requireModifier && !event.altKey && !event.shiftKey) {
    return false;
  }

  // Prevent text selection while dragging with modifier or grip handle.
  event.preventDefault();

  const startX = event.clientX;
  const startY = event.clientY;
  let dragging = false;
  const prevUserSelect = document.body.style.userSelect;
  const prevCursor = document.body.style.cursor;

  const suppressNextClick = (clickEvent: MouseEvent) => {
    clickEvent.preventDefault();
    clickEvent.stopPropagation();
  };

  const cleanup = (didDrag: boolean) => {
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', onPointerCancel);
    window.removeEventListener('keydown', onKeyDown);
    if (didDrag) {
      document.body.style.userSelect = prevUserSelect;
      document.body.style.cursor = prevCursor;
      window.addEventListener('click', suppressNextClick, { capture: true, once: true });
      window.setTimeout(() => {
        window.removeEventListener('click', suppressNextClick, { capture: true });
      }, 150);
    }
  };

  const onPointerMove = (moveEvent: PointerEvent) => {
    const dx = moveEvent.clientX - startX;
    const dy = moveEvent.clientY - startY;
    if (!dragging) {
      if (Math.hypot(dx, dy) < DRAG_DEADZONE_PX) return;
      dragging = true;
      document.body.style.userSelect = 'none';
      document.body.style.cursor = 'grabbing';
      pluginLayoutStore.startDockDrag({
        label: options.label,
        clientX: moveEvent.clientX,
        clientY: moveEvent.clientY,
        target: hitTestStageDropZone(moveEvent.clientX, moveEvent.clientY),
      });
      return;
    }

    pluginLayoutStore.updateDockDrag({
      clientX: moveEvent.clientX,
      clientY: moveEvent.clientY,
      target: hitTestStageDropZone(moveEvent.clientX, moveEvent.clientY),
    });
  };

  const onPointerUp = () => {
    const didDrag = dragging;
    cleanup(didDrag);
    if (didDrag) {
      pluginLayoutStore.commitDockDrag();
    }
  };

  const onPointerCancel = () => {
    const didDrag = dragging;
    cleanup(didDrag);
    if (didDrag) {
      pluginLayoutStore.cancelDockDrag();
    }
  };

  const onKeyDown = (keyEvent: KeyboardEvent) => {
    if (keyEvent.key !== 'Escape') return;
    keyEvent.preventDefault();
    const didDrag = dragging;
    cleanup(didDrag);
    pluginLayoutStore.cancelDockDrag();
  };

  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerCancel);
  window.addEventListener('keydown', onKeyDown);
  return true;
}
