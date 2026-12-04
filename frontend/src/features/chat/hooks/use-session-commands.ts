/**
 * @file 提交版本化会话规划模式、显式规划目标与上下文压缩命令。
 * @implementation 仅从快照派生模式；请求锁隔离进行中的操作，规划与压缩重试均复用幂等键。
 * @updated 2026-12-05T01:40:00+08:00
 */
import { useRef, useState } from 'react';
import { composerTextLimit } from '@shared/sessions/message-quotes';
import {
  compactFocusLimit,
  type PlanMode,
  type SessionCommandName,
  type SessionPlanMode,
} from '@shared/sessions/session-commands';
import type { Draft } from '@shared/types';
import { useCompactSession } from '@/use-query/sessions/use-compact-session';
import { useSetPlanMode } from '@/use-query/sessions/use-set-plan-mode';
import { useStartPlan } from '@/use-query/sessions/use-start-plan';
import { planCommandIntent, targetPlanMode } from '../commands/model';

type CommandBarError =
  | { command: SessionCommandName; status: 'tooLong' }
  | { command: SessionCommandName; status: 'error'; cause: unknown };

export function useSessionCommands({
  sessionId,
  planMode,
  startBlocked,
  modeBlocked,
  getDraft,
}: {
  sessionId: string;
  planMode?: SessionPlanMode;
  startBlocked: boolean;
  modeBlocked: boolean;
  getDraft: () => Draft;
}) {
  const [commandError, setCommandError] = useState<CommandBarError>();
  const lock = useRef(false);
  const planAttempt = useRef<{ fingerprint: string; key: string } | undefined>(undefined);
  const start = useStartPlan(sessionId);
  const compact = useCompactSession(sessionId);
  const update = useSetPlanMode(sessionId);
  const target = targetPlanMode(planMode);

  async function submit(argument: string, name: SessionCommandName = 'plan') {
    if (lock.current) return false;
    if (name === 'compact') {
      if (startBlocked) return false;
      const focus = argument.trim();
      if (focus.length > compactFocusLimit) {
        setCommandError({ command: 'compact', status: 'tooLong' });
        return false;
      }
      lock.current = true;
      setCommandError(undefined);
      try {
        await compact.mutateAsync({
          ...(focus ? { focus } : {}),
          idempotencyKey: crypto.randomUUID(),
        });
        return true;
      } catch (cause) {
        setCommandError({ command: 'compact', status: 'error', cause });
        return false;
      } finally {
        lock.current = false;
      }
    }
    const intent = planCommandIntent(argument);
    if (intent.kind === 'mode' ? modeBlocked : startBlocked) return false;
    if (intent.kind === 'start' && intent.text.length > composerTextLimit) {
      setCommandError({ command: 'plan', status: 'tooLong' });
      return false;
    }
    lock.current = true;
    setCommandError(undefined);
    try {
      if (intent.kind === 'mode') {
        await update.mutateAsync({ mode: intent.mode, expectedVersion: planMode?.version ?? null });
      } else {
        const { model, effort } = getDraft();
        const body = { text: intent.text, model, effort };
        const fingerprint = JSON.stringify(body);
        const key =
          planAttempt.current?.fingerprint === fingerprint
            ? planAttempt.current.key
            : crypto.randomUUID();
        planAttempt.current = { fingerprint, key };
        await start.mutateAsync({ ...body, idempotencyKey: key });
        planAttempt.current = undefined;
      }
      return true;
    } catch (cause) {
      setCommandError({ command: 'plan', status: 'error', cause });
      return false;
    } finally {
      lock.current = false;
    }
  }

  return {
    planMode,
    target,
    commandError,
    startBlocked,
    modeBlocked,
    compactPending: compact.isPending,
    planPending: start.isPending || update.isPending || compact.isPending,
    canSubmit(argument: string, name: SessionCommandName = 'plan') {
      if (name === 'compact') return !startBlocked;
      return !(planCommandIntent(argument).kind === 'mode' ? modeBlocked : startBlocked);
    },
    setMode(mode: PlanMode) {
      return submit(mode === 'off' ? 'off' : '');
    },
    clearError: () => setCommandError(undefined),
    submit,
  };
}
