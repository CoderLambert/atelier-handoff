/**
 * @file 定义桌面会话输入的命令判定与方案评审条件。
 * @implementation 将顶层命令与常规草稿分开，使用运行快照判断方案能否实施。
 * @updated 2026-11-29T16:30:00+08:00
 */
import { parseSessionCommand } from '@shared/session-commands';
import type { Run } from '@shared/types';

export function parsePlanCommand(text: string): { name: 'plan'; argument: string } | null {
  const parsed = parseSessionCommand(text);
  return parsed?.name === 'plan' ? { name: 'plan', argument: parsed.argument } : null;
}

export function isTransientCommandText(text: string) {
  const start = text.trimStart();
  return (
    Boolean(parsePlanCommand(start)) ||
    (start.startsWith('/') && '/plan'.startsWith(start))
  );
}

export function isCurrentProposal(run: Run, latestRunId?: string, agentRevisionId?: string) {
  return run.id === latestRunId && run.agent?.revisionId === agentRevisionId;
}
