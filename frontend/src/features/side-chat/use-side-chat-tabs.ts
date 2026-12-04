/**
 * @file 将侧聊标签偏好连接到 React。
 * @implementation 订阅外部本地存储，开关标签时使用最新偏好，不修改会话数据。
 * @updated 2026-11-30T00:32+08:00
 */
import { useCallback, useSyncExternalStore } from 'react';
import type { SideChatInfo } from '@shared/sessions/side-chat';
import {
  closeSideChatTab,
  openSideChatTab,
  parseSideChatTabs,
  restoreSideChatTabs,
  sideChatTabsSnapshot,
  subscribeSideChatTabs,
  writeSideChatTabs,
} from './tab-state';

export function useSideChatTabs(parentId: string, threads: readonly SideChatInfo[]) {
  const subscribe = useCallback(
    (listen: () => void) => subscribeSideChatTabs(parentId, listen),
    [parentId],
  );
  const getSnapshot = useCallback(() => sideChatTabsSnapshot(parentId), [parentId]);
  const raw = useSyncExternalStore(subscribe, getSnapshot, () => undefined);
  const tabs = restoreSideChatTabs(parseSideChatTabs(raw), threads);
  const open = useCallback(
    (id: string) => {
      // Create may finish while the panel is unmounted; preserve the current stored selection.
      const current = parseSideChatTabs(getSnapshot()) ?? restoreSideChatTabs(undefined, threads);
      writeSideChatTabs(parentId, openSideChatTab(current, id));
    },
    [getSnapshot, parentId, threads],
  );
  const close = useCallback(
    (id: string) => {
      const current = restoreSideChatTabs(parseSideChatTabs(getSnapshot()), threads);
      writeSideChatTabs(parentId, closeSideChatTab(current, id));
    },
    [getSnapshot, parentId, threads],
  );
  return { ...tabs, open, close };
}
