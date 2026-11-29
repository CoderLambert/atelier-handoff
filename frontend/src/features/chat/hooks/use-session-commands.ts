/**
 * @file 管理会话命令的模式切换、旁问结果浮卡与规划提交。
 * @implementation 复用主输入框作为命令输入源，旁问结果以独立浮卡呈现；规划重试复用相同请求的幂等键。
 * @updated 2026-11-29T18:30:00+08:00
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { composerTextLimit } from '@shared/message-quotes';
import {
  sideQuestionSchema,
  type SessionCommandName,
  type SideAnswer,
} from '@shared/session-commands';
import type { Draft } from '@shared/types';
import { useAskSideQuestion } from '@/use-query/sessions/use-ask-side-question';
import { useStartPlan } from '@/use-query/sessions/use-start-plan';

export type SideCardState =
  | { status: 'pending' | 'cancelled' | 'tooLong' }
  | { status: 'error'; cause: unknown }
  | { status: 'answered'; value: SideAnswer };

export type SideCard = {
  question: string;
  state: SideCardState;
  id: number;
};

export type CommandBarError = { status: 'tooLong' } | { status: 'error'; cause: unknown };

export function useSessionCommands({
  sessionId,
  enabled,
  planBlocked,
  sideBlocked,
  getDraft,
  onReturnFocus,
}: {
  sessionId: string;
  enabled: boolean;
  planBlocked: boolean;
  sideBlocked: boolean;
  getDraft: () => Draft;
  onReturnFocus: () => void;
}) {
  const [activeCommand, setActiveCommand] = useState<SessionCommandName | null>(null);
  const [sideCard, setSideCard] = useState<SideCard>();
  const [commandError, setCommandError] = useState<CommandBarError>();
  const sideRequest = useRef<AbortController | undefined>(undefined);
  const planRequest = useRef(false);
  const planAttempt = useRef<{ fingerprint: string; key: string } | undefined>(undefined);
  const sideSequence = useRef(0);
  const { mutateAsync: startPlan, isPending: planPending } = useStartPlan(sessionId);
  const { mutateAsync: ask, reset: resetAsk } = useAskSideQuestion(sessionId);

  const abortSide = useCallback(() => {
    const current = sideRequest.current;
    if (!current) return;
    sideRequest.current = undefined;
    current.abort();
    resetAsk();
  }, [resetAsk]);

  useEffect(() => abortSide, [abortSide]);
  useEffect(() => {
    if (enabled && !sideBlocked) return;
    abortSide();
    if (!enabled) {
      setActiveCommand(null);
      setSideCard(undefined);
      setCommandError(undefined);
      return;
    }
    setActiveCommand((prev) => (prev === 'btw' ? null : prev));
    setSideCard(undefined);
  }, [abortSide, enabled, sideBlocked]);

  const activate = useCallback(
    (name: SessionCommandName) => {
      if (!enabled || planRequest.current) return false;
      if (name === 'btw' && (sideBlocked || sideRequest.current)) return false;
      setCommandError(undefined);
      setActiveCommand((current) => (current === name ? null : name));
      onReturnFocus();
      return true;
    },
    [enabled, onReturnFocus, sideBlocked],
  );

  const deactivate = useCallback(() => {
    setActiveCommand(null);
    setCommandError(undefined);
  }, []);

  const clearError = useCallback(() => {
    setCommandError(undefined);
  }, []);

  const submit = useCallback(
    async (name: SessionCommandName, text: string): Promise<boolean> => {
      if (!enabled || planRequest.current) return false;
      const argument = text.trim();
      if (!argument) return false;

      if (name === 'btw') {
        if (sideBlocked || sideRequest.current) return false;
        const input = sideQuestionSchema.safeParse({ question: argument });
        if (!input.success) {
          setCommandError({ status: 'tooLong' });
          return false;
        }
        abortSide();
        const id = ++sideSequence.current;
        const controller = new AbortController();
        sideRequest.current = controller;
        setCommandError(undefined);
        setActiveCommand(null);
        setSideCard({ question: argument, state: { status: 'pending' }, id });
        void (async () => {
          try {
            const value = await ask({ ...input.data, signal: controller.signal });
            if (sideRequest.current === controller) {
              setSideCard((current) =>
                current?.id === id ? { ...current, state: { status: 'answered', value } } : current,
              );
            }
          } catch (cause) {
            if (sideRequest.current === controller) {
              setSideCard((current) =>
                current?.id === id ? { ...current, state: { status: 'error', cause } } : current,
              );
            }
          } finally {
            if (sideRequest.current === controller) {
              sideRequest.current = undefined;
              resetAsk();
            }
          }
        })();
        return true;
      }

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
    [abortSide, ask, enabled, getDraft, planBlocked, resetAsk, sideBlocked, startPlan],
  );

  const stopSide = useCallback(() => {
    if (!sideCard || sideCard.state.status !== 'pending') return;
    abortSide();
    const id = sideCard.id;
    setSideCard((current) =>
      current?.id === id ? { ...current, state: { status: 'cancelled' } } : current,
    );
  }, [abortSide, sideCard]);

  const closeSide = useCallback(() => {
    abortSide();
    setSideCard(undefined);
    onReturnFocus();
  }, [abortSide, onReturnFocus]);

  return {
    activeCommand: enabled ? activeCommand : null,
    sideCard: enabled ? sideCard : undefined,
    commandError: enabled ? commandError : undefined,
    planBlocked,
    planPending,
    sideUnavailable: sideBlocked || sideCard?.state.status === 'pending',
    activate,
    deactivate,
    clearError,
    submit,
    stopSide,
    closeSide,
  };
}
