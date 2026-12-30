/**
 * @file 提供侧栏会话操作菜单。
 * @implementation 使用 Radix 菜单限制弹层边界，在菜单关闭后交付置顶/上移/下移/取消固定排序、重命名、归档、恢复或删除动作，提供拖拽排序的无障碍替代路径。
 * @updated 2026-12-02T03:45:00-06:00
 */
import { useRef } from 'react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import {
  Archive,
  ArchiveRestore,
  ArrowDown,
  ArrowUp,
  Ellipsis,
  Pencil,
  Pin,
  PinOff,
  Trash2,
} from 'lucide-react';
import type { Session } from '@shared/types';
import { Button } from '@components/ui/button';
import { useUiTranslation } from '@/i18n';
import type { SessionAction } from '../types';
import { AppTooltip } from '@components/ui/tooltip';

export type { SessionAction } from '../types';

type MenuPendingAction = SessionAction | 'pin' | 'unpin' | 'move-up' | 'move-down';

/** Keep menus within the sidebar, clear the menu focus scope before opening a dialog. */
export function SidebarSessionMenu({
  session,
  onAction,
  boundary,
  pinned = false,
  canReorder = false,
  canMoveUp = false,
  canMoveDown = false,
  onPin,
  onUnpin,
  onMove,
}: {
  session: Session;
  onAction: (type: SessionAction, session: Session) => void;
  boundary: HTMLElement | null;
  pinned?: boolean;
  canReorder?: boolean;
  canMoveUp?: boolean;
  canMoveDown?: boolean;
  onPin?: () => void;
  onUnpin?: () => void;
  onMove?: (direction: 'up' | 'down') => void;
}) {
  const { t } = useUiTranslation('navigation');
  const pendingAction = useRef<MenuPendingAction | undefined>(undefined);
  const archived = session.status === 'archived';
  const ArchiveIcon = archived ? ArchiveRestore : Archive;
  const showOrderGroup = canReorder && Boolean(onPin || onUnpin || onMove);
  return (
    <DropdownMenu.Root modal={false}>
      <AppTooltip content={t('sessionMenu.manage', { title: session.title })} side="top">
        <DropdownMenu.Trigger asChild>
          <Button
            variant="ghost"
            size="icon-sm"
            className="sidebar-session-menu-trigger"
            aria-label={t('sessionMenu.manage', { title: session.title })}
          >
            <Ellipsis aria-hidden="true" />
          </Button>
        </DropdownMenu.Trigger>
      </AppTooltip>
      <DropdownMenu.Portal container={boundary}>
        <DropdownMenu.Content
          className="sidebar-session-menu"
          align="end"
          sideOffset={4}
          collisionBoundary={boundary}
          collisionPadding={6}
          hideWhenDetached
          loop
          onCloseAutoFocus={() => {
            const action = pendingAction.current;
            pendingAction.current = undefined;
            if (!action) return;
            if (action === 'pin') {
              queueMicrotask(() => onPin?.());
              return;
            }
            if (action === 'unpin') {
              queueMicrotask(() => onUnpin?.());
              return;
            }
            if (action === 'move-up') {
              queueMicrotask(() => onMove?.('up'));
              return;
            }
            if (action === 'move-down') {
              queueMicrotask(() => onMove?.('down'));
              return;
            }
            queueMicrotask(() => onAction(action, session));
          }}
        >
          {showOrderGroup ? (
            <>
              <DropdownMenu.Group>
                {pinned && onUnpin ? (
                  <DropdownMenu.Item
                    className="sidebar-session-menu-item"
                    onSelect={() => {
                      pendingAction.current = 'unpin';
                    }}
                  >
                    <PinOff aria-hidden="true" />
                    {t('sessionMenu.unpin')}
                  </DropdownMenu.Item>
                ) : onPin ? (
                  <DropdownMenu.Item
                    className="sidebar-session-menu-item"
                    onSelect={() => {
                      pendingAction.current = 'pin';
                    }}
                  >
                    <Pin aria-hidden="true" />
                    {t('sessionMenu.pin')}
                  </DropdownMenu.Item>
                ) : null}
                {onMove && canMoveUp ? (
                  <DropdownMenu.Item
                    className="sidebar-session-menu-item"
                    onSelect={() => {
                      pendingAction.current = 'move-up';
                    }}
                  >
                    <ArrowUp aria-hidden="true" />
                    {t('sessionMenu.moveUp')}
                  </DropdownMenu.Item>
                ) : null}
                {onMove && canMoveDown ? (
                  <DropdownMenu.Item
                    className="sidebar-session-menu-item"
                    onSelect={() => {
                      pendingAction.current = 'move-down';
                    }}
                  >
                    <ArrowDown aria-hidden="true" />
                    {t('sessionMenu.moveDown')}
                  </DropdownMenu.Item>
                ) : null}
              </DropdownMenu.Group>
              <DropdownMenu.Separator className="sidebar-session-menu-separator" />
            </>
          ) : null}
          <DropdownMenu.Group>
            <DropdownMenu.Item
              className="sidebar-session-menu-item"
              onSelect={() => {
                pendingAction.current = 'rename';
              }}
            >
              <Pencil aria-hidden="true" />
              {t('sessionMenu.rename')}
            </DropdownMenu.Item>
            <DropdownMenu.Item
              className="sidebar-session-menu-item"
              onSelect={() => {
                pendingAction.current = archived ? 'restore' : 'archive';
              }}
            >
              <ArchiveIcon aria-hidden="true" />
              {archived ? t('sessionMenu.restore') : t('sessionMenu.archive')}
            </DropdownMenu.Item>
          </DropdownMenu.Group>
          <DropdownMenu.Separator className="sidebar-session-menu-separator" />
          <DropdownMenu.Group>
            <DropdownMenu.Item
              className="sidebar-session-menu-item"
              data-variant="destructive"
              onSelect={() => {
                pendingAction.current = 'delete';
              }}
            >
              <Trash2 aria-hidden="true" />
              {t('sessionMenu.delete')}
            </DropdownMenu.Item>
          </DropdownMenu.Group>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
