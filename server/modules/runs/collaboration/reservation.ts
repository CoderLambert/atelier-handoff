/**
 * @file 在同一服务进程内交接委派运行的代次。
 * @implementation 仅接受落库事务中的运行对象，并反查真实回执、任务和目标代次。普通调用无法从请求构造预留。
 * @updated 2027-01-01T02:57:00+08:00
 */
import { AppError, type Run } from '#shared/types.js';
import type { Store } from '#server/store.js';
import type { Binding } from '../engines/router/types.js';
type Owner = Parameters<Store['interop']['delegation']>[0];

const reservations = new WeakMap<Run, Owner>();
export function reserve(run: Run, owner: Owner) {
  reservations.set(run, owner);
}
export function takeReservation(store: Store, run: Run, binding: Binding) {
  const owner = reservations.get(run);
  if (!owner) return;
  reservations.delete(run);
  if (
    owner.targetSessionId !== run.sessionId ||
    owner.projectId !== run.projectId ||
    binding.sessionId !== run.sessionId ||
    binding.generation !== owner.targetGeneration ||
    store.runReceipts.find(run.sessionId + ':delegation:' + owner.taskId)?.runId !== run.id ||
    store.interop.delegation(owner)?.status !== 'accepted'
  )
    throw new AppError('DELEGATION_CHANGED', '委派目标已变化。', 409);
  return binding;
}
