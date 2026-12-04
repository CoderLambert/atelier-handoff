/**
 * @file 区分桌面规划命令的临时输入与会话草稿。
 * @implementation 切换模式或提交规划命令不会覆盖当前草稿；外部草稿变化使旧覆盖失效。
 * @updated 2026-11-30T03:27:00+08:00
 */
import { useState } from 'react';
import { isTransientCommandText, parsePlanCommand } from '../commands/model';

export function useComposerCommandInput(
  getDraftText: () => string,
  enabled: boolean,
  writeDraft: (text: string) => void,
) {
  const [override, setOverride] = useState<{
    text: string;
    previousDraft: string;
    pickedPlan: boolean;
  }>();
  const draftText = getDraftText();
  const slashOverride = enabled && override?.previousDraft === draftText ? override : undefined;
  const text = slashOverride?.text ?? draftText;
  const resolve = (value: string) => (enabled ? parsePlanCommand(value) : null);

  return {
    text,
    command: resolve(text),
    resolve,
    transient: Boolean(slashOverride),
    pickedPlan: slashOverride?.pickedPlan === true,
    pickPlan() {
      if (enabled) setOverride({ text: '/plan ', previousDraft: getDraftText(), pickedPlan: true });
    },
    blocksAttachments(pastedText: string) {
      return Boolean(slashOverride || (enabled && parsePlanCommand(pastedText)));
    },
    clear() {
      setOverride(undefined);
    },
    change(next: string) {
      if (enabled && (slashOverride?.pickedPlan || isTransientCommandText(next))) {
        setOverride({
          text: next,
          previousDraft: getDraftText(),
          pickedPlan: slashOverride?.pickedPlan ?? false,
        });
        return;
      }
      setOverride(undefined);
      if (next || !slashOverride) writeDraft(next);
    },
  };
}
