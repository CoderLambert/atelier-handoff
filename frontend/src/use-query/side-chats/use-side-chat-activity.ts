/**
 * @file 聚合侧聊是否仍有运行、队列或待审批。
 * @implementation 从当前侧聊快照派生模式切换、转正和输入栏所需的忙碌状态。
 * @updated 2026-11-30T00:32+08:00
 */
import { activeStatuses } from '@shared/types';
import type { Snapshot } from '@/api/types';

export function hasSideChatActivity(snapshot: Snapshot) {
  return (
    snapshot.runs.some((run) => activeStatuses.includes(run.status)) ||
    Boolean(snapshot.messageQueue?.items.length) ||
    snapshot.permissions.some(({ status }) => status === 'pending')
  );
}
