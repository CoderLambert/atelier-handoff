/**
 * @file 呈现侧聊标签、历史入口和新建控件。
 * @implementation 区分关标签与删除，关标签后把键盘焦点交还邻近标签或历史入口。
 * @updated 2026-12-29T22:40:00-08:00
 */
import { useRef, type RefObject } from 'react';
import { History, Plus, X } from 'lucide-react';
import type { SideChatInfo } from '@shared/sessions/side-chat';
import { Button } from '@components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@components/ui/dropdown-menu';
import { TabsList, TabsTrigger } from '@components/ui/tabs';
import { useUiTranslation } from '@/i18n';
import { useSideChatTitle } from './use-side-chat-title';
import { AppTooltip } from '@components/ui/tooltip';

export function SideChatTabBar({
  threads,
  openIds,
  selectedId,
  pending,
  canCreate,
  onOpen,
  onClose,
  onCreate,
  historyRef,
}: {
  threads: readonly SideChatInfo[];
  openIds: readonly string[];
  selectedId?: string;
  pending: boolean;
  canCreate: boolean;
  onOpen: (id: string) => void;
  onClose: (id: string) => void;
  onCreate: (empty?: true) => void;
  historyRef: RefObject<HTMLButtonElement | null>;
}) {
  const { t } = useUiTranslation('chat');
  const titleOf = useSideChatTitle();
  const tabsRef = useRef<HTMLDivElement>(null);

  function close(id: string) {
    const index = openIds.indexOf(id);
    const focusId = id === selectedId ? (openIds[index + 1] ?? openIds[index - 1]) : selectedId;
    onClose(id);
    requestAnimationFrame(() => {
      const tab =
        focusId &&
        tabsRef.current?.querySelector<HTMLElement>(`[data-thread-id="${CSS.escape(focusId)}"]`);
      (tab || historyRef.current)?.focus();
    });
  }
  const openThreads = openIds.flatMap(
    (id) => threads.find((thread) => thread.sessionId === id) ?? [],
  );
  const closedThreads = threads.filter((thread) => !openIds.includes(thread.sessionId));
  return (
    <div className="side-chat-tab-bar">
      {openThreads.length > 0 && (
        <TabsList ref={tabsRef} aria-label={t('sideChat.tabs')} className="side-chat-tab-list">
          {openThreads.map((thread) => {
            const { sessionId } = thread;
            const title = titleOf(thread);
            return (
              <div key={sessionId} className="side-chat-tab">
                <TabsTrigger
                  title={title}
                  data-thread-id={sessionId}
                  value={sessionId}
                  className="min-w-0 px-2"
                >
                  <span className="truncate">{title}</span>
                </TabsTrigger>
                <AppTooltip content={t('sideChat.closeTab', { title })}>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label={t('sideChat.closeTab', { title })}
                    onClick={() => close(sessionId)}
                  >
                    <X aria-hidden="true" />
                  </Button>
                </AppTooltip>
              </div>
            );
          })}
        </TabsList>
      )}
      <div className="ml-auto flex shrink-0 gap-1">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <AppTooltip content={t('sideChat.new')}>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                disabled={pending || !canCreate}
                aria-label={t('sideChat.new')}
              >
                <Plus aria-hidden="true" />
              </Button>
            </AppTooltip>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => onCreate()}>
              {t('sideChat.newLatest')}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => onCreate(true)}>
              {t('sideChat.newBlank')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <AppTooltip content={t('sideChat.history')}>
              <Button
                ref={historyRef}
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={t('sideChat.history')}
              >
                <History aria-hidden="true" />
              </Button>
            </AppTooltip>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="max-h-72 max-w-72 overflow-auto">
            {closedThreads.length === 0 ? (
              <DropdownMenuItem disabled>{t('sideChat.noHistory')}</DropdownMenuItem>
            ) : (
              closedThreads.map((thread) => (
                <DropdownMenuItem key={thread.sessionId} onSelect={() => onOpen(thread.sessionId)}>
                  <span className="truncate">{titleOf(thread)}</span>
                </DropdownMenuItem>
              ))
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}
