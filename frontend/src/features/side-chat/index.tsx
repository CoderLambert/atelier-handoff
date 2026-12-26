/**
 * @file 呈现按主会话挂载的侧边对话面板。
 * @implementation 显示自动进入的侧聊、标签切换和紧凑的加载与错误提示。
 * @updated 2026-12-26T12:20:00-06:00
 */
import { useRef } from 'react';
import { MessagesSquare } from 'lucide-react';
import { PanelLayoutButtons } from '@components/panel-layout-buttons';
import { Button } from '@components/ui/button';
import { Tabs, TabsContent } from '@components/ui/tabs';
import {
  isSideChatActionReady,
  usePanelActionHandlers,
} from '@/app/quick-actions/panel-action-runtime';
import { translateError, useUiTranslation } from '@/i18n';
import { useSideChatEntry } from './hooks/use-side-chat-entry';
import { SideChatTabBar } from './side-chat-tab-bar';
import { SideChatThread } from './side-chat-thread';
import type { SideChatPanelProps } from './types';
import './side-chat.css';

export default function SideChatPanel(props: SideChatPanelProps) {
  return <SideChatPanelContent key={props.instance.instanceId} {...props} />;
}

function SideChatPanelContent(props: SideChatPanelProps) {
  const { parent } = props;
  const historyTrigger = useRef<HTMLButtonElement>(null);
  const { t } = useUiTranslation('chat');
  const { list, threads, tabs, selected, canCreate, create, start, retry } =
    useSideChatEntry(props);
  const { run: runSideChatAction } = usePanelActionHandlers('atelier.side-chat', {
    projectId: props.instance.target.projectId,
    ready: isSideChatActionReady({
      listPending: list.isPending,
      createPending: create.isPending,
    }),
    handlers: {
      new: () => {
        if (canCreate && list.isSuccess) start();
      },
    },
  });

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
          onCreate={(empty) => (empty ? start(true) : runSideChatAction('new'))}
          historyRef={historyTrigger}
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
              <Button type="button" variant="outline" size="xs" onClick={retry}>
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
              getDeletionFallbackFocus={() => historyTrigger.current}
            />
          </TabsContent>
        ) : list.isSuccess && !create.isPending && !create.error ? (
          threads.length ? (
            <p className="side-chat-feedback">{t('sideChat.noOpenTabs')}</p>
          ) : !canCreate ? (
            <p className="side-chat-feedback">{t('sideChat.archivedSource')}</p>
          ) : null
        ) : null}
      </Tabs>
    </section>
  );
}
export type { SideChatAnchorIntent, SideChatPanelProps } from './types';
