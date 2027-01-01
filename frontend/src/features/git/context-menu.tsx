/**
 * @file 提供通用右键上下文菜单组件与屏幕边缘防截断计算。
 * @implementation 挂载到 body 顶层，支持二级子菜单展开、视口边缘翻转、hover 防抖与键盘关闭，首层菜单打开时聚焦可用项并在 Escape 后还原焦点。
 * @updated 2027-01-01T01:00:00+08:00
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronRight } from 'lucide-react';
import { computeContextMenuCoords } from './coords';
import { AppTooltip } from '@components/ui/tooltip';

export { computeContextMenuCoords };

export interface GitContextMenuItem {
  label: string;
  hint?: string;
  icon?: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
  disabled?: boolean;
  danger?: boolean;
  divider?: boolean;
  children?: GitContextMenuItem[];
  onClick?: () => void;
}

export interface GitContextMenuProps {
  x: number;
  y: number;
  items: GitContextMenuItem[];
  onClose: () => void;
}

interface SubmenuState {
  index: number;
  anchorRect: DOMRect;
  items: GitContextMenuItem[];
  triggerEl: HTMLElement;
  focusFirst: boolean;
}

function SubmenuPanel({
  panelRef,
  anchorRect,
  items,
  focusFirst,
  onCloseAll,
  onCancelClose,
  onScheduleClose,
}: {
  panelRef: React.RefObject<HTMLDivElement | null>;
  anchorRect: DOMRect;
  items: GitContextMenuItem[];
  focusFirst: boolean;
  onCloseAll: () => void;
  onCancelClose: () => void;
  onScheduleClose: () => void;
}) {
  const [pos, setPos] = useState<{ left: number; top: number; visible: boolean }>({
    left: anchorRect.right,
    top: anchorRect.top,
    visible: false,
  });

  useLayoutEffect(() => {
    if (!panelRef.current) return;
    const rect = panelRef.current.getBoundingClientRect();
    const padding = 8;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const fitsRight = anchorRect.right + rect.width + padding <= vw;
    const left = fitsRight
      ? anchorRect.right - 2
      : Math.max(padding, anchorRect.left - rect.width + 2);
    const top = Math.max(padding, Math.min(anchorRect.top - 4, vh - rect.height - padding));
    setPos({ left, top, visible: true });
  }, [anchorRect, panelRef]);

  useEffect(() => {
    if (!focusFirst || !pos.visible || !panelRef.current) return;
    const firstEnabled = panelRef.current.querySelector<HTMLButtonElement>(
      'button[role="menuitem"]:not(:disabled)',
    );
    firstEnabled?.focus();
  }, [focusFirst, pos.visible, panelRef]);

  return (
    <div
      ref={panelRef}
      role="menu"
      className="git-context-menu git-context-submenu"
      style={{
        left: `${pos.left}px`,
        top: `${pos.top}px`,
        opacity: pos.visible ? 1 : 0,
        pointerEvents: pos.visible ? 'auto' : 'none',
      }}
      onMouseEnter={onCancelClose}
      onMouseLeave={onScheduleClose}
    >
      {items.map((child, childIdx) => {
        if (child.divider) {
          return (
            <div
              key={`sub-divider-${childIdx}`}
              className="git-context-menu-divider"
              role="separator"
            />
          );
        }
        const ChildIcon = child.icon;
        return (
          <AppTooltip key={`${child.label}-${childIdx}`} content={child.hint} side="top">
            <button
              type="button"
              role="menuitem"
              className={`git-context-menu-item ${child.danger ? 'danger' : ''}`}
              disabled={child.disabled}

              onClick={() => {
                onCloseAll();
                child.onClick?.();
              }}
            >
              {ChildIcon && <ChildIcon className="w-3.5 h-3.5 shrink-0" aria-hidden={true} />}
              <span className="truncate flex-1">{child.label}</span>
            </button>
          </AppTooltip>
        );
      })}
    </div>
  );
}

export function GitContextMenu({ x, y, items, onClose }: GitContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const active = document.activeElement;
    if (active instanceof HTMLElement && !menuRef.current?.contains(active))
      triggerRef.current = active;
    menuRef.current
      ?.querySelector<HTMLElement>('button[role="menuitem"]:not(:disabled)')
      ?.focus({ preventScroll: true });
  }, [x, y]);
  const submenuRef = useRef<HTMLDivElement>(null);
  const closeTimerRef = useRef<number | null>(null);
  const [submenu, setSubmenu] = useState<SubmenuState | null>(null);
  const [coords, setCoords] = useState<{ left: number; top: number; visible: boolean }>({
    left: x,
    top: y,
    visible: false,
  });

  const cancelSubmenuClose = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const scheduleSubmenuClose = useCallback(() => {
    cancelSubmenuClose();
    closeTimerRef.current = window.setTimeout(() => {
      setSubmenu(null);
      closeTimerRef.current = null;
    }, 120);
  }, [cancelSubmenuClose]);

  useEffect(() => () => cancelSubmenuClose(), [cancelSubmenuClose]);

  useLayoutEffect(() => {
    if (!menuRef.current) return;
    const rect = menuRef.current.getBoundingClientRect();
    const { left, top } = computeContextMenuCoords(
      x,
      y,
      rect.width,
      rect.height,
      window.innerWidth,
      window.innerHeight,
    );
    setCoords({ left, top, visible: true });
  }, [x, y]);

  useEffect(() => {
    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (menuRef.current && !menuRef.current.contains(target)) {
        if (submenuRef.current && submenuRef.current.contains(target)) return;
        onClose();
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        triggerRef.current?.focus({ preventScroll: true });
      } else if (e.key === 'ArrowLeft' && submenu) {
        e.preventDefault();
        const trigger = submenu.triggerEl;
        setSubmenu(null);
        trigger.focus();
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose, submenu]);

  if (typeof document === 'undefined') return null;

  const openSubmenuFor = (
    index: number,
    children: GitContextMenuItem[],
    el: HTMLElement,
    focusFirst = false,
  ) => {
    cancelSubmenuClose();
    setSubmenu({
      index,
      anchorRect: el.getBoundingClientRect(),
      items: children,
      triggerEl: el,
      focusFirst,
    });
  };

  return createPortal(
    <>
      <div
        ref={menuRef}
        role="menu"
        className="git-context-menu"
        onMouseLeave={scheduleSubmenuClose}
        style={{
          left: `${coords.left}px`,
          top: `${coords.top}px`,
          opacity: coords.visible ? 1 : 0,
          pointerEvents: coords.visible ? 'auto' : 'none',
        }}
      >
        {items.map((item, index) => {
          if (item.divider) {
            return (
              <div key={`divider-${index}`} className="git-context-menu-divider" role="separator" />
            );
          }
          const Icon = item.icon;
          const hasChildren = Boolean(item.children && item.children.length > 0);
          const isOpen = submenu?.index === index;

          return (
            <AppTooltip key={`${item.label}-${index}`} content={item.hint} side="top">
              <button
                type="button"
                role="menuitem"
                aria-haspopup={hasChildren ? 'menu' : undefined}
                aria-expanded={hasChildren ? isOpen : undefined}
                className={`git-context-menu-item ${item.danger ? 'danger' : ''} ${
                  isOpen ? 'submenu-open' : ''
                }`}
                disabled={item.disabled}

                onMouseEnter={(e) => {
                  if (hasChildren && item.children && !item.disabled) {
                    openSubmenuFor(index, item.children, e.currentTarget);
                  } else {
                    scheduleSubmenuClose();
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowRight' && hasChildren && item.children && !item.disabled) {
                    e.preventDefault();
                    openSubmenuFor(index, item.children, e.currentTarget, true);
                  }
                }}
                onClick={(e) => {
                  if (hasChildren && item.children && !item.disabled) {
                    openSubmenuFor(index, item.children, e.currentTarget);
                    return;
                  }
                  onClose();
                  item.onClick?.();
                }}
              >
                {Icon && <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden={true} />}
                <span className="truncate flex-1">{item.label}</span>
                {hasChildren && (
                  <ChevronRight className="w-3.5 h-3.5 shrink-0 opacity-70" aria-hidden={true} />
                )}
              </button>
            </AppTooltip>
          );
        })}
      </div>
      {submenu && (
        <SubmenuPanel
          panelRef={submenuRef}
          anchorRect={submenu.anchorRect}
          items={submenu.items}
          focusFirst={submenu.focusFirst}
          onCloseAll={onClose}
          onCancelClose={cancelSubmenuClose}
          onScheduleClose={scheduleSubmenuClose}
        />
      )}
    </>,
    document.body,
  );
}
