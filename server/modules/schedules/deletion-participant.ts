/**
 * @file 协调会话删除时的定时任务目标解绑。
 * @implementation 在确认事务中解除实时目标并记录变更，提交后重新安排调度器的唤醒时间。
 * @updated 2026-11-30T00:00:00+08:00
 */
import type { Store } from '#server/store.js';
import type { SessionDeletionParticipant } from '#server/modules/sessions/index.js';
import { nextScheduleRevision } from './revision.js';

export function createScheduleDeletionParticipant(
  store: Pick<Store, 'repos' | 'event'>,
  onChanged?: () => void,
  clock = () => new Date(),
): SessionDeletionParticipant {
  const commands = store.repos.schedules;
  return {
    inspect(sessionId) {
      return commands.listDeletionTargets(sessionId).map((task) => ({
        kind: 'detach',
        code: task.targetMode === 'session' ? 'schedule_reselect' : 'schedule_recreate',
        sessionId,
        referenceId: task.id,
        revision: task.updatedAt,
      }));
    },
    detach(sessionId) {
      const now = clock();
      for (const task of commands.listDeletionTargets(sessionId)) {
        const updatedAt = nextScheduleRevision(task.updatedAt, now);
        const changed = commands.detachDeletedTarget(task, sessionId, updatedAt);
        if (changed) {
          store.event(
            `schedule-${changed.id}`,
            `schedule:${changed.projectId}`,
            'schedule.updated',
            {
              taskId: changed.id,
              projectId: changed.projectId,
            },
          );
        }
      }
    },
    afterCommit: onChanged,
  };
}
