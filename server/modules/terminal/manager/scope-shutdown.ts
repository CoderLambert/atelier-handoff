/**
 * @file 封装人工终端按项目作用域的活跃进程统计与批量关闭/优雅停机逻辑。
 * @implementation 从 TerminalManager 拆出，独立处理范围匹配与并发停机汇总。
 * @updated 2026-12-26T07:45:00-06:00
 */
import { terminalHasActiveProcess } from '#shared/terminal.js';
import type { TerminalInstance } from '../terminal-instance.js';
import { closeTerminalEntry } from './io-lifecycle.js';
import type { TerminalActiveSummary, TerminalLifecycleHost, TerminalScopeFilter } from './types.js';

export function matchesTerminalScope(
  entry: TerminalInstance,
  filter?: TerminalScopeFilter,
): boolean {
  if (!filter) return true;
  if (filter.projectId && entry.record.projectId !== filter.projectId) return false;
  if (filter.shouldAffectProject && !filter.shouldAffectProject(entry.record.projectId)) {
    return false;
  }
  return true;
}

export function summarizeActiveTerminals(
  entries: ReadonlyMap<string, TerminalInstance>,
  filter?: TerminalScopeFilter,
): TerminalActiveSummary {
  const projectIds = new Set<string>();
  let activeCount = 0;
  for (const entry of entries.values()) {
    if (!matchesTerminalScope(entry, filter)) continue;
    if (!terminalHasActiveProcess(entry.record.state)) continue;
    activeCount += 1;
    projectIds.add(entry.record.projectId);
  }
  return { activeCount, projectIds: [...projectIds] };
}

export async function closeTerminalsByScope(
  entries: ReadonlyMap<string, TerminalInstance>,
  lifecycleHost: TerminalLifecycleHost,
  filter?: TerminalScopeFilter,
): Promise<{ closed: number; failed: string[] }> {
  const results = await Promise.all(
    [...entries.values()]
      .filter((entry) => matchesTerminalScope(entry, filter))
      .map((entry) => closeTerminalEntry(lifecycleHost, entry)),
  );
  return {
    closed: results.filter((item) => item.state === 'closed').length,
    failed: results
      .filter((item) => item.state === 'cleanup-failed')
      .map((item) => item.terminalId),
  };
}
