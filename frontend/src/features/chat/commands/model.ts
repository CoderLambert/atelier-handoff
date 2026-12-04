/**
 * @file 定义桌面会话输入的命令判定与方案评审条件。
 * @implementation 区分模式切换、显式规划目标、上下文压缩与临时命令输入，定位 `/plan` 与 `/compact` 的文本范围并校验旧提案归属。
 * @updated 2026-12-05T00:30:00+08:00
 */
import {
  parseSessionCommand,
  type PlanMode,
  type SessionCommandName,
  type SessionPlanMode,
} from '@shared/sessions/session-commands';
import type { Draft, Run } from '@shared/types';

export function planCommandIntent(
  argument: string,
): { kind: 'mode'; mode: PlanMode } | { kind: 'start'; text: string } {
  const text = argument.trim();
  if (!text || text.toLowerCase() === 'off') return { kind: 'mode', mode: text ? 'off' : 'on' };
  return { kind: 'start', text };
}

export function targetPlanMode(state?: SessionPlanMode): PlanMode {
  return state?.pending ?? state?.mode ?? 'off';
}

export function hasNonPlanInput(draft: Draft) {
  return Boolean(
    draft.attachmentIds.length ||
    draft.contextPaths.length ||
    draft.extensionSelections?.length ||
    draft.composerReferences?.some(({ kind }) => kind === 'command' || kind === 'skill'),
  );
}

export function parsePlanCommand(text: string): { name: 'plan'; argument: string } | null {
  const parsed = parseSessionCommand(text);
  return parsed?.name === 'plan' ? { name: 'plan', argument: parsed.argument } : null;
}

export function parseComposerCommand(
  text: string,
): { name: SessionCommandName; argument: string } | null {
  return parseSessionCommand(text);
}

export function planCommandSpan(text: string) {
  const command = parseComposerCommand(text);
  if (!command) return null;
  const start = text.length - text.trimStart().length;
  return { start, end: start + 1 + command.name.length };
}

export function isTransientCommandText(text: string) {
  const start = text.trimStart();
  return (
    Boolean(parseComposerCommand(start)) ||
    (start.startsWith('/') && ('/plan'.startsWith(start) || '/compact'.startsWith(start)))
  );
}

export function isCurrentProposal(run: Run, latestRunId?: string, agentRevisionId?: string) {
  return run.id === latestRunId && run.agent?.revisionId === agentRevisionId;
}
