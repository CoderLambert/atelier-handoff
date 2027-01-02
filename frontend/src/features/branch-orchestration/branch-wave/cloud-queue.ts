/**
 * @file 计算云任务队列的可发射项与可释放后台页。
 * @implementation 优先恢复原标签丢失的预填任务，核对点击时版本、依赖和实时标签容量。
 * @updated 2027-01-02T14:09:40+08:00
 */
import { recoverablePrefillTab, type BranchTaskCard } from '@shared/branch-orchestration';
import type { DesktopBrowserState } from '@shared/desktop/browser';

type Waiting = Pick<BranchTaskCard, 'id' | 'updatedAt'> & { restoreTabId?: string };
export function missingPrefills(
  tasks: readonly Pick<
    BranchTaskCard,
    'id' | 'updatedAt' | 'status' | 'executor' | 'cloudBinding' | 'pendingApproval'
  >[],
  tabs: readonly { id: string }[],
  mode: 'auto-send' | 'prefill',
): Waiting[] {
  if (mode !== 'prefill') return [];
  return tasks.flatMap((task) => {
    const restoreTabId = recoverablePrefillTab(task);
    return restoreTabId && !tabs.some((tab) => tab.id === restoreTabId)
      ? [{ id: task.id, updatedAt: task.updatedAt, restoreTabId }]
      : [];
  });
}

export function planCloudQueue(
  tasks: readonly Pick<
    BranchTaskCard,
    | 'id'
    | 'updatedAt'
    | 'status'
    | 'executor'
    | 'dependsOnTaskIds'
    | 'cloudBinding'
    | 'pendingApproval'
  >[],
  waiting: readonly Waiting[],
  launched: ReadonlyMap<string, string>,
  browser: Pick<DesktopBrowserState, 'tabs' | 'activeTabId'>,
  limit: number,
) {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const pending = waiting.filter((v) => {
    const task = byId.get(v.id);
    return (
      task &&
      task.executor === 'cloud-web' &&
      task.updatedAt === v.updatedAt &&
      !task.cloudBinding?.submissionUnconfirmed &&
      (v.restoreTabId
        ? recoverablePrefillTab(task) === v.restoreTabId &&
          !browser.tabs.some((tab) => tab.id === v.restoreTabId)
        : ['draft', 'failed', 'fallback_clipboard', 'needs_human_auth'].includes(task.status))
    );
  });
  const ready = pending.filter((v) =>
    byId
      .get(v.id)
      ?.dependsOnTaskIds.every((id) => ['verified', 'merged'].includes(byId.get(id)?.status ?? '')),
  );
  const occupied = tasks.filter(
    (task) =>
      task.executor === 'cloud-web' &&
      !pending.some((v) => v.id === task.id) &&
      ![
        'draft',
        'conflict_blocked',
        'failed',
        'fallback_clipboard',
        'needs_human_auth',
        'verified',
        'merged',
        'closed',
      ].includes(task.status),
  ).length;
  const release = tasks.flatMap((task) => {
    const { tabId, sessionUrl, submissionUnconfirmed } = task.cloudBinding ?? {};
    if (
      !tabId ||
      !sessionUrl ||
      submissionUnconfirmed ||
      task.pendingApproval ||
      launched.get(task.id) !== tabId ||
      !['verified', 'merged'].includes(task.status) ||
      browser.activeTabId === tabId
    )
      return [];
    return browser.tabs.some((tab) => tab.id === tabId && tab.url === sessionUrl && !tab.control)
      ? [{ tabId, sessionUrl }]
      : [];
  });
  const count = Math.max(0, Math.min(limit - occupied, 8 - browser.tabs.length));
  return { pending, release, occupied, batch: ready.slice(0, count), blocked: ready.length === 0 };
}
