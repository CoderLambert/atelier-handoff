/**
 * @file 管理会话命令的临时输入、旁问取消和规划提交。
 * @implementation 按会话持有一个工作面板和一个旁问请求；规划重试复用相同请求的幂等键。
 * @updated 2026-11-29T16:30:00+08:00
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

type State =
  | { status: 'idle' | 'pending' | 'cancelled' | 'tooLong' }
  | { status: 'error'; cause: unknown }
  | { status: 'answered'; value: SideAnswer };
export type CommandPane = {
  name: SessionCommandName;
  text: string;
  state: State;
  focus: number;
};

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
  const [pane, setPane] = useState<CommandPane>();
  const sideRequest = useRef<AbortController | undefined>(undefined);
  const planRequest = useRef(false);
  const planAttempt = useRef<{ fingerprint: string; key: string } | undefined>(undefined);
  const focusSequence = useRef(0);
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
    setPane((previous) => (!enabled || previous?.name === 'btw' ? undefined : previous));
  }, [abortSide, enabled, sideBlocked]);

  const send = useCallback(
    async ({ name, text, focus }: CommandPane) => {
      if (!enabled || planRequest.current || sideRequest.current) return;
      const argument = text.trim();
      if (!argument) return;
      const update = (state: State) =>
        setPane((current) =>
          current?.name === name && current.focus === focus ? { ...current, state } : current,
        );
      if (name === 'btw') {
        if (sideBlocked) return;
        const input = sideQuestionSchema.safeParse({ question: argument });
        if (!input.success) return update({ status: 'tooLong' });
        const controller = new AbortController();
        sideRequest.current = controller;
        update({ status: 'pending' });
        try {
          const value = await ask({ ...input.data, signal: controller.signal });
          if (sideRequest.current === controller) update({ status: 'answered', value });
        } catch (cause) {
          if (sideRequest.current === controller) update({ status: 'error', cause });
        } finally {
          if (sideRequest.current === controller) {
            sideRequest.current = undefined;
            resetAsk();
          }
        }
        return;
      }
      if (planBlocked) return;
      if (argument.length > composerTextLimit) return update({ status: 'tooLong' });
      const { model, effort } = getDraft();
      const body = { text: argument, model, effort };
      const fingerprint = JSON.stringify(body);
      const key =
        planAttempt.current?.fingerprint === fingerprint
          ? planAttempt.current.key
          : crypto.randomUUID();
      planAttempt.current = { fingerprint, key };
      planRequest.current = true;
      update({ status: 'pending' });
      try {
        await startPlan({ ...body, idempotencyKey: key });
        planAttempt.current = undefined;
        setPane((current) =>
          current?.name === name && current.focus === focus ? undefined : current,
        );
      } catch (cause) {
        update({ status: 'error', cause });
      } finally {
        planRequest.current = false;
      }
    },
    [ask, enabled, getDraft, planBlocked, resetAsk, sideBlocked, startPlan],
  );

  const open = useCallback(
    ({ name, argument }: { name: SessionCommandName; argument: string }, seedOnly = false) => {
      if (!enabled || planRequest.current || (name === 'btw' && sideBlocked)) return false;
      if (sideRequest.current && name === 'btw') return false;
      abortSide();
      const next: CommandPane = {
        name,
        text: argument,
        state: { status: 'idle' },
        focus: ++focusSequence.current,
      };
      setPane(next);
      if (argument && !seedOnly) void send(next);
      return true;
    },
    [abortSide, enabled, send, sideBlocked],
  );

  return {
    pane: enabled ? pane : undefined,
    planPending,
    sideUnavailable: sideBlocked || (pane?.name === 'btw' && pane.state.status === 'pending'),
    open,
    change(text: string) {
      setPane((current) => current && { ...current, text, state: { status: 'idle' } });
    },
    submit() {
      if (pane) void send(pane);
    },
    stop() {
      if (pane?.name !== 'btw' || pane.state.status !== 'pending') return;
      abortSide();
      setPane((current) =>
        current?.focus === pane.focus ? { ...current, state: { status: 'cancelled' } } : current,
      );
    },
    clear() {
      abortSide();
      setPane(
        (current) =>
          current && {
            ...current,
            text: '',
            state: { status: 'idle' },
            focus: ++focusSequence.current,
          },
      );
    },
    close() {
      if (planRequest.current) return;
      abortSide();
      setPane(undefined);
      onReturnFocus();
    },
  };
}
