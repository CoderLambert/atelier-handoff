/**
 * @file 区分桌面会话命令（/plan、/compact）的临时输入与会话草稿。
 * @implementation 切换模式、压缩上下文或提交规划命令不会覆盖当前草稿；外部草稿变化使旧覆盖失效，且回删普通斜杠输入（如 `/u` -> `/` -> ``）不会将旧斜杠文本误当作待恢复草稿。
 * @updated 2026-12-10T08:35:00-08:00
 */
import { useState } from 'react';
import { isTransientCommandText, parseComposerCommand } from '../commands/model';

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
) {
  const [override, setOverride] = useState<ComposerCommandOverride>();
  const draftText = getDraftText();
  const slashOverride = enabled && override?.previousDraft === draftText ? override : undefined;
  const text = slashOverride?.text ?? draftText;
  const resolve = (value: string) => (enabled ? parseComposerCommand(value) : null);

  return {
    text,
    command: resolve(text),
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
