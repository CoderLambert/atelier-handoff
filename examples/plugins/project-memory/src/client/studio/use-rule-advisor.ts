/**
 * @file 规则表单本地预检、保存复查和聊天草稿操作。
 * @implementation 按草稿与项目快照隔离请求，只有当前表单的显式保存动作可以进入已有写入流程。
 * @updated 2026-12-31T23:37:00+08:00
 */
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { AtelierHostSDK } from '@atelier/plugin-sdk';
import { useMemoryLocale } from '../suggestion-copy';
import { reviewPrompt, ruleAdviceSchema, type RuleAdvice, type MemoryState } from '../types';
import { ruleCopy } from './rule-copy';

interface RuleContext {
  sdk: AtelierHostSDK;
  projectId: string;
  state: MemoryState;
}

type Check = {
  advice?: RuleAdvice | null;
  checking?: boolean;
  submitting?: boolean;
  confirming?: boolean;
  changed?: boolean;
  chat?: 'pending' | 'switchBack' | 'failed' | 'appended';
};

export function useRuleAdvisor(
  { sdk, projectId, state }: RuleContext,
  editingId: string | null,
  title: string,
  content: string,
  enabled: boolean,
) {
  const locale = useMemoryLocale();
  const copy = ruleCopy[locale];
  const draft = useMemo(
    () =>
      enabled && title.trim() && content.trim()
        ? {
            ...(editingId ? { id: editingId } : {}),
            title: title.trim(),
            content: content.trim(),
          }
        : null,
    [enabled, editingId, title, content],
  );
  const sequence = useRef(0);
  const origin = useMemo(() => ({ draft, state, projectId }), [draft, state, projectId]);
  const [snapshot, setSnapshot] = useState<{ origin: typeof origin; result: Check }>();
  const result: Check = snapshot?.origin === origin ? snapshot.result : {};
  const setResult = useCallback((result: Check) => setSnapshot({ origin, result }), [origin]);
  const { advice, confirming, checking, chat } = result;
  const collision =
    state.items.some(
      (item) =>
        item.id !== editingId &&
        item.title.toLowerCase() === title.trim().slice(0, 140).toLowerCase(),
    ) || advice?.matches.some((match) => match.relation === 'same-title');
  const blocked = collision
    ? copy.collision
    : !editingId && (state.error || state.loading)
      ? copy.unknown
      : null;

  const check = useCallback(
    async (save?: () => void, previous?: RuleAdvice | null) => {
      if (!draft) return;
      const request = ++sequence.current;
      setResult({
        checking: true,
        submitting: Boolean(save),
        advice: previous,
        confirming: previous !== undefined,
      });
      let next: RuleAdvice | null;
      try {
        next = ruleAdviceSchema.parse(
          await sdk.worker.call('memory.checkRule', draft, { projectId }),
        );
      } catch {
        next = null;
      }
      if (request !== sequence.current) return;
      const changed = previous !== undefined && JSON.stringify(next) !== JSON.stringify(previous);
      const needsReview = !next || next.partial || next.matches.length > 0;
      const sameTitle = next?.matches.some((match) => match.relation === 'same-title');
      if (save && !sameTitle && !changed && (previous !== undefined || !needsReview)) {
        setResult({ advice: next });
        save();
        return;
      }
      setResult({ advice: next, confirming: Boolean(save), changed });
    },
    [draft, projectId, sdk, setResult],
  );

  const invalidate = useCallback(() => ++sequence.current, []);
  useLayoutEffect(() => {
    const current = invalidate();
    if (!draft) return;
    const timer = setTimeout(() => {
      if (sequence.current === current) void check();
    }, 350);
    return () => {
      clearTimeout(timer);
      invalidate();
    };
  }, [check, draft, state, invalidate]);

  const privacy = content.length > 2000 ? copy.long : advice?.sensitive ? copy.sensitive : null;
  const canReview = Boolean(
    draft && advice?.matches.length && !privacy && !checking && chat !== 'pending',
  );
  async function review() {
    if (!canReview || !advice || !draft) return;
    const request = sequence.current;
    try {
      if (sdk.context.getActiveProjectId() !== projectId) {
        setResult({ ...result, chat: 'switchBack' });
        return;
      }
      setResult({ ...result, chat: 'pending' });
      const fresh = ruleAdviceSchema.parse(
        await sdk.worker.call('memory.checkRule', draft, { projectId }),
      );
      if (request !== sequence.current) return;
      if (JSON.stringify(fresh) !== JSON.stringify(advice)) {
        setResult({ advice: fresh, changed: true });
        return;
      }
      if (sdk.context.getActiveProjectId() !== projectId) {
        setResult({ ...result, chat: 'switchBack' });
        return;
      }
      const response = await sdk.workbench.chat.insertToComposer({
        text: reviewPrompt(draft.content, advice, locale),
        mode: 'append',
        focus: true,
        submit: false,
      });
      if (request === sequence.current)
        setResult({ ...result, chat: response.ok ? 'appended' : 'failed' });
    } catch {
      if (request === sequence.current) setResult({ ...result, chat: 'failed' });
    }
  }

  function submit(save: () => void, confirm = false) {
    if (!draft) return save();
    if (blocked || (confirming && !confirm)) return;
    void check(save, confirm ? advice : undefined);
  }

  return {
    copy,
    ...result,
    blocked,
    privacy,
    canReview,
    review,
    submit,
    canCheck: Boolean(draft && !checking),
    check: () => void check(),
    edit: () => {
      sequence.current++;
      setResult({ advice });
    },
  };
}
