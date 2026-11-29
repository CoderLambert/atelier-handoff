/**
 * @file 管理规划命令的模式切换与提交。
 * @implementation 复用主输入框；规划重试复用相同请求的幂等键。
 * @updated 2026-11-29T18:30:00+08:00
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { composerTextLimit } from '@shared/message-quotes';
import type { Draft } from '@shared/types';
import { useStartPlan } from '@/use-query/sessions/use-start-plan';

export type CommandBarError = { status: 'tooLong' } | { status: 'error'; cause: unknown };

export function useSessionCommands({
  sessionId,
  enabled,
  planBlocked,
  getDraft,
  onReturnFocus,
}: {
  sessionId: string;
  enabled: boolean;
  planBlocked: boolean;
  getDraft: () => Draft;
  onReturnFocus: () => void;
}) {
  const [activeCommand, setActiveCommand] = useState<'plan' | null>(null);
  const [commandError, setCommandError] = useState<CommandBarError>();
  const planRequest = useRef(false);
  const planAttempt = useRef<{ fingerprint: string; key: string } | undefined>(undefined);
  const { mutateAsync: startPlan, isPending: planPending } = useStartPlan(sessionId);

  useEffect(() => {
    if (enabled) return;
    setActiveCommand(null);
    setCommandError(undefined);
  }, [enabled]);

  const activate = useCallback(
    (name: 'plan') => {
      if (!enabled || planRequest.current) return false;
      setCommandError(undefined);
      setActiveCommand((current) => (current === name ? null : name));
      onReturnFocus();
      return true;
    },
    [enabled, onReturnFocus],
  );

  const deactivate = useCallback(() => {
    setActiveCommand(null);
    setCommandError(undefined);
  }, []);

  const clearError = useCallback(() => {
    setCommandError(undefined);
  }, []);

  const submit = useCallback(
    async (_name: 'plan', text: string): Promise<boolean> => {
      if (!enabled || planRequest.current) return false;
      const argument = text.trim();
      if (!argument) return false;

      if (planBlocked) return false;
      if (argument.length > composerTextLimit) {
        setCommandError({ status: 'tooLong' });
        return false;
      }
      const { model, effort } = getDraft();
      const body = { text: argument, model, effort };
      const fingerprint = JSON.stringify(body);
      const key =
        planAttempt.current?.fingerprint === fingerprint
          ? planAttempt.current.key
          : crypto.randomUUID();
      planAttempt.current = { fingerprint, key };
      planRequest.current = true;
      setCommandError(undefined);
      try {
        await startPlan({ ...body, idempotencyKey: key });
        planAttempt.current = undefined;
        setActiveCommand(null);
        return true;
      } catch (cause) {
        setCommandError({ status: 'error', cause });
        return false;
      } finally {
        planRequest.current = false;
      }
    },
    [enabled, getDraft, planBlocked, startPlan],
  );

  return {
    activeCommand: enabled ? activeCommand : null,
    commandError: enabled ? commandError : undefined,
    planBlocked,
    planPending,
    activate,
    deactivate,
    clearError,
    submit,
  };
}
