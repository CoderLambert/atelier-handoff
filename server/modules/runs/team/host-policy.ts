/**
 * @file 按父运行授权和工作区身份约束具名子任务宿主。
 * @implementation 只允许普通项目会话，并在执行和变更角色前核对当前会话、运行状态及工具权限。
 * @updated 2027-01-02T14:30:00+08:00
 */
import { AppError, type Run } from '#shared/types.js';
import type { Store } from '#server/store.js';
import { canResolveDelegation } from '../sdk/tool-options.js';

export function eligibleTeamRun(store: Store, run: Run, projectId: string): boolean {
  const session = store.get('sessions', run.sessionId);
  return (
    session.status === 'active' &&
    session.projectId === projectId &&
    !session.fork &&
    !session.creatingFork &&
    !session.inheritedMessages?.length &&
    session.planMode?.mode !== 'on' &&
    !run.livePlan &&
    !run.attachmentIds.length &&
    canResolveDelegation(run, session, projectId) &&
    !store.repos.tickets.findSessionRef(session.id) &&
    process.env.ATELIER_DISABLE_SUBAGENTS !== '1'
  );
}

export function teamDenied(): never {
  throw new AppError('TEAM_ACCESS_DENIED', '当前运行不能管理具名子任务。', 403);
}
