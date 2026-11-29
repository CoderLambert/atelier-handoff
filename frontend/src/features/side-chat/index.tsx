/**
 * @file 呈现按主会话挂载的侧边对话面板。
 * @implementation 连接侧聊列表和标签偏好，消费消息锚点并以原请求 ID 重试创建。
 * @updated 2026-11-30T00:32+08:00
 */
import { useEffect, useEffectEvent, useRef } from 'react';
import { MessagesSquare } from 'lucide-react';
import type { SideChatInfo } from '@shared/side-chat';
import { PanelLayoutButtons } from '@/components/panel-layout-buttons';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent } from '@/components/ui/tabs';
import { translateError, useUiTranslation } from '@/i18n';
import {
  useCreateSideChat,
  type CreateSideChatInput,
} from '@/use-query/side-chats/use-create-side-chat';
import { useListSideChats } from '@/use-query/side-chats/use-list-side-chats';
import { SideChatTabBar } from './side-chat-tab-bar';
import { SideChatThread } from './side-chat-thread';
import { useSideChatTabs } from './use-side-chat-tabs';
import type { SideChatPanelProps } from './types';
import './side-chat.css';

const emptyThreads: SideChatInfo[] = [];

export default function SideChatPanel(props: SideChatPanelProps) {
  return <SideChatPanelContent key={props.instance.target.sessionId} {...props} />;
}

function SideChatPanelContent(props: SideChatPanelProps) {
  const { parent, anchor, onAnchorConsumed } = props;
  const { t } = useUiTranslation('chat');
  const list = useListSideChats(parent.id);
  const threads = list.data?.threads ?? emptyThreads;
  const tabs = useSideChatTabs(parent.id, threads);
  const selected = threads.find(({ sessionId }) => sessionId === tabs.selectedId);
  const create = useCreateSideChat(parent.id);
  const lock = useRef(false);
  const canCreate = parent.status !== 'archived';

  async function createThread(input: CreateSideChatInput) {
    if (lock.current) return;
    lock.current = true;
    try {
      const { thread } = await create.mutateAsync(input);
      tabs.open(thread.sessionId);
    } catch {
      // Keep the original request ID available for retry after an ambiguous failure.
    } finally {
      lock.current = false;
    }
  }

  const applyAnchor = useEffectEvent((input: CreateSideChatInput) => {
    void createThread(input);
    onAnchorConsumed(input.idempotencyKey);
  });
  useEffect(() => {
    if (canCreate && !create.isPending && anchor?.parentId === parent.id && list.isSuccess) {
      applyAnchor({
        anchorMessageId: anchor.anchorMessageId,
        idempotencyKey: anchor.idempotencyKey,
      });
    }
  }, [anchor, canCreate, create.isPending, list.isSuccess, parent.id]);

  function start(empty?: true) {
    void createThread({ idempotencyKey: crypto.randomUUID(), ...(empty ? { empty } : {}) });
  }

  return (
    <section className="side-chat-panel" aria-label={t('sideChat.title')}>
      <header className="side-chat-heading">
        <h2>
          <MessagesSquare aria-hidden="true" />
          {t('sideChat.title')}
        </h2>
        <PanelLayoutButtons
          layout={props}
          expandLabel={t('sideChat.expand')}
          dockLabel={t('sideChat.dock')}
          collapseLabel={t('sideChat.collapse')}
        />
      </header>
      <Tabs value={tabs.selectedId ?? ''} onValueChange={tabs.open} className="side-chat-content">
        <SideChatTabBar
          threads={threads}
          openIds={tabs.openIds}
          selectedId={tabs.selectedId}
          pending={create.isPending}
          canCreate={canCreate && list.isSuccess}
          onOpen={tabs.open}
          onClose={tabs.close}
          onCreate={start}
        />
        {create.isPending && (
          <p className="side-chat-feedback" role="status">
            {t('sideChat.creating')}
          </p>
        )}
        {create.error && (
          <div className="side-chat-feedback" role="alert">
            {translateError(create.error, t('sideChat.createFailed'))}{' '}
            {create.variables && (
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => {
                  if (create.variables) void createThread(create.variables);
                }}
              >
                {t('sideChat.retry')}
              </Button>
            )}
          </div>
        )}
        {list.isPending ? (
          <p className="side-chat-feedback" role="status">
            {t('sideChat.loading')}
          </p>
        ) : null}
        {list.isError && !list.data && (
          <div className="side-chat-feedback" role="alert">
            {translateError(list.error, t('sideChat.loadFailed'))}{' '}
            <Button type="button" variant="outline" size="xs" onClick={() => void list.refetch()}>
              {t('sideChat.retry')}
            </Button>
          </div>
        )}
        {selected ? (
          <TabsContent
            key={selected.sessionId}
            value={selected.sessionId}
            className="side-chat-thread"
          >
            <SideChatThread
              thread={selected}
              parent={parent}
              parentWorkspaceId={props.parentWorkspaceId}
              defaultModel={props.defaultModel}
              onOpenLink={props.onOpenLink}
              onOpenSession={props.onOpenSession}
            />
          </TabsContent>
        ) : (
          list.isSuccess && (
            <div className="side-chat-empty">
              <MessagesSquare aria-hidden="true" />
              <h3>{t('sideChat.emptyTitle')}</h3>
              <p>{t('sideChat.emptyHelp')}</p>
              {canCreate && (
                <Button type="button" size="sm" disabled={create.isPending} onClick={() => start()}>
                  {t('sideChat.newLatest')}
                </Button>
              )}
            </div>
          )
        )}
      </Tabs>
    </section>
  );
}
