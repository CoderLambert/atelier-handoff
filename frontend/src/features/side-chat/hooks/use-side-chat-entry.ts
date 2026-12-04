/**
 * @file 协调侧聊面板首次打开、恢复和显式新建。
 * @implementation 确认服务端列表后进入当前父会话的侧聊；保留显式锚点和可重试的创建请求。
 * @updated 2026-11-30T01:29:00+08:00
 */
import { useEffect, useEffectEvent, useRef } from 'react';
import type { SideChatInfo } from '@shared/sessions/side-chat';
import {
  useCreateSideChat,
  type CreateSideChatInput,
} from '@/use-query/side-chats/use-create-side-chat';
import { useListSideChats } from '@/use-query/side-chats/use-list-side-chats';
import type { SideChatPanelProps } from '../types';
import { useSideChatTabs } from '../use-side-chat-tabs';

const emptyThreads: SideChatInfo[] = [];

export function useSideChatEntry({
  parent,
  instance,
  anchor,
  onAnchorConsumed,
}: Pick<SideChatPanelProps, 'parent' | 'instance' | 'anchor' | 'onAnchorConsumed'>) {
  const { projectId } = instance.target;
  const list = useListSideChats(parent.id, projectId);
  const threads = list.data?.threads ?? emptyThreads;
  const tabs = useSideChatTabs(parent.id, threads);
  const selected = threads.find(({ sessionId }) => sessionId === tabs.selectedId);
  const create = useCreateSideChat(parent.id);
  const locked = useRef(false);
  const entered = useRef(false);
  const canCreate = parent.status === 'active';
  const anchorForParent = anchor?.parentId === parent.id ? anchor : undefined;
  const ready = list.isSuccess && !list.isFetching && !create.isPending;

  async function createThread(input: CreateSideChatInput) {
    if (locked.current) return;
    locked.current = true;
    try {
      const { thread } = await create.mutateAsync({ ...input, projectId });
      tabs.open(thread.sessionId);
    } catch {
      // The mutation exposes the error and original request for retry.
    } finally {
      locked.current = false;
    }
  }

  const enter = useEffectEvent(() => {
    if (locked.current) return;
    if (anchorForParent && canCreate) {
      entered.current = true;
      void createThread({
        anchorMessageId: anchorForParent.anchorMessageId,
        idempotencyKey: anchorForParent.idempotencyKey,
      });
      onAnchorConsumed(anchorForParent.idempotencyKey);
      return;
    }
    if (entered.current || (!canCreate && !threads.length)) return;
    entered.current = true;
    if (selected) return;
    const latest = threads[0];
    if (latest) tabs.open(latest.sessionId);
    else if (canCreate && !create.error)
      void createThread({ idempotencyKey: crypto.randomUUID(), reuseExisting: true });
  });

  useEffect(() => {
    // Activity suspends effects while the dock is collapsed; entering again may restore history.
    return () => {
      entered.current = false;
    };
  }, []);
  useEffect(() => {
    if (ready) enter();
  }, [ready, anchorForParent, canCreate]);

  function start(empty?: true) {
    entered.current = true;
    void createThread({ idempotencyKey: crypto.randomUUID(), ...(empty ? { empty } : {}) });
  }

  function retry() {
    if (create.variables) void createThread(create.variables);
  }

  return { list, threads, tabs, selected, canCreate, create, start, retry };
}
