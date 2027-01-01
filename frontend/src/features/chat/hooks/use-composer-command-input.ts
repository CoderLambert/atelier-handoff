/**
 * @file 区分桌面会话命令（/plan、/compact）的临时输入与会话草稿。
 * @implementation 切换模式、压缩上下文或提交规划命令不会覆盖当前草稿；通过 useSyncExternalStore 窄化订阅草稿状态，兼容 React Compiler 且避免普通输入触发重渲染。
 * @updated 2027-01-01T17:28:00+08:00
 */
import { useState, useSyncExternalStore } from 'react';
import { isTransientCommandText, parseComposerCommand } from '../commands/model';

const noopSubscribe = () => () => {};

export interface ComposerCommandOverride {
  text: string;
  previousDraft: string;
  pickedPlan: boolean;
  restorePreviousDraft: boolean;
}

export function shouldRestoreDraftOnCommandExit(draftText: string): boolean {
  return !draftText.trimStart().startsWith('/');
}

export function nextComposerCommandState(
  slashOverride: ComposerCommandOverride | undefined,
  currentDraft: string,
  next: string,
  enabled: boolean,
): { override: ComposerCommandOverride | undefined; writeDraft?: string } {
  if (enabled && (slashOverride?.pickedPlan || isTransientCommandText(next))) {
    const restorePreviousDraft = slashOverride
      ? slashOverride.restorePreviousDraft
      : shouldRestoreDraftOnCommandExit(currentDraft);
    return {
      override: {
        text: next,
        previousDraft: currentDraft,
        pickedPlan: slashOverride?.pickedPlan ?? false,
        restorePreviousDraft,
      },
    };
  }
  return {
    override: undefined,
    writeDraft: next || !slashOverride || !slashOverride.restorePreviousDraft ? next : undefined,
  };
}

export function useComposerCommandInput(
  getDraftText: () => string,
  enabled: boolean,
  writeDraft: (text: string) => void,
  subscribeDraft?: (notify: () => void) => () => void,
) {
  const [override, setOverride] = useState<ComposerCommandOverride>();
  const subscribe = subscribeDraft ?? noopSubscribe;
  const overrideMatchesDraft = useSyncExternalStore(subscribe, () =>
    Boolean(enabled && override && override.previousDraft === getDraftText()),
  );
  const slashOverride = overrideMatchesDraft ? override : undefined;
  const draftCommandText = useSyncExternalStore(subscribe, () => {
    if (!enabled || slashOverride) return null;
    const value = getDraftText();
    return parseComposerCommand(value) ? value : null;
  });
  const text = slashOverride?.text ?? draftCommandText ?? '';
  const resolve = (value: string) => (enabled ? parseComposerCommand(value) : null);

  return {
    text,
    command: slashOverride
      ? resolve(slashOverride.text)
      : draftCommandText !== null
        ? resolve(draftCommandText)
        : null,
    resolve,
    transient: Boolean(slashOverride),
    pickedPlan: slashOverride?.pickedPlan === true,
    pickPlan() {
      if (!enabled) return;
      const currentDraft = getDraftText();
      setOverride({
        text: '/plan ',
        previousDraft: currentDraft,
        pickedPlan: true,
        restorePreviousDraft: slashOverride
          ? slashOverride.restorePreviousDraft
          : shouldRestoreDraftOnCommandExit(currentDraft),
      });
    },
    pickCompact() {
      if (!enabled) return;
      const currentDraft = getDraftText();
      setOverride({
        text: '/compact ',
        previousDraft: currentDraft,
        pickedPlan: false,
        restorePreviousDraft: slashOverride
          ? slashOverride.restorePreviousDraft
          : shouldRestoreDraftOnCommandExit(currentDraft),
      });
    },
    blocksAttachments(pastedText: string) {
      return Boolean(slashOverride || (enabled && parseComposerCommand(pastedText)));
    },
    clear() {
      const shouldClearDraft = slashOverride?.restorePreviousDraft === false;
      setOverride(undefined);
      if (shouldClearDraft) writeDraft('');
    },
    change(next: string) {
      const transition = nextComposerCommandState(slashOverride, getDraftText(), next, enabled);
      setOverride(transition.override);
      if (transition.writeDraft !== undefined) writeDraft(transition.writeDraft);
    },
  };
}
