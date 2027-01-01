/**
 * @file 校验分屏时间线读取结果的会话与项目归属。
 * @implementation 仅采纳匹配目标身份且未撤权的快照，拒绝迟到、迁移或过期的结果。
 * @updated 2027-01-01T16:49:39+08:00
 */
import { ApiError } from '@/api/client';
import type { Snapshot } from '@/api/types';

export function scopedGridSnapshot(
  snapshot: Snapshot | undefined,
  error: unknown,
  projectId: string,
  sessionId: string,
) {
  if (error instanceof ApiError && [401, 403, 404, 409, 410].includes(error.status)) return;
  if (
    snapshot?.session.id === sessionId &&
    snapshot.session.projectId === projectId &&
    snapshot.project?.id === projectId
  ) {
    return snapshot;
  }
}
