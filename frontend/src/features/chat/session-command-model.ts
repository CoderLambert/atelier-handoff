/**
 * @file 定义桌面会话输入的命令判定与方案评审条件。
 * @implementation 将顶层命令与常规草稿分开，使用运行快照判断方案能否实施。
 * @updated 2026-11-29T16:30:00+08:00
 */
import { parseSessionCommand, type PlanMode, type SessionPlanMode } from '@shared/session-commands';
import type { Draft, Run } from '@shared/types';

export function planCommandIntent(argument: string):
  | { kind: 'mode'; mode: PlanMode }
  | { kind: 'start'; text: string } {
  const text = argument.trim();
  if (!text || text.toLowerCase() === 'off') return { kind: 'mode', mode: text ? 'off' : 'on' };
  return { kind: 'start', text };
}

export function targetPlanMode(state?: SessionPlanMode): PlanMode {
  return state?.pending ?? state?.mode ?? 'off';
}

export function hasNonPlanInput(draft: Draft) {
  return Boolean(draft.attachmentIds.length || draft.contextPaths.length || draft.extensionSelections?.length || draft.composerReferences?.some(({ kind }) => kind === 'command' || kind === 'skill'));
}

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
