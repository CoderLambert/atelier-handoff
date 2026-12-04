/**
 * @file 区分桌面会话命令（/plan、/compact）的临时输入与会话草稿。
 * @implementation 切换模式、压缩上下文或提交规划命令不会覆盖当前草稿；外部草稿变化使旧覆盖失效。
 * @updated 2026-12-05T00:30:00+08:00
 */
import { useState } from 'react';
import { isTransientCommandText, parseComposerCommand } from '../commands/model';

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
  const resolve = (value: string) => (enabled ? parseComposerCommand(value) : null);

  return {
    text,
    command: resolve(text),
    resolve,
    transient: Boolean(slashOverride),
    pickedPlan: slashOverride?.pickedPlan === true,
    pickPlan() {
      if (enabled) setOverride({ text: '/plan ', previousDraft: getDraftText(), pickedPlan: true });
    },
    pickCompact() {
      if (enabled)
        setOverride({ text: '/compact ', previousDraft: getDraftText(), pickedPlan: false });
    },
    blocksAttachments(pastedText: string) {
      return Boolean(slashOverride || (enabled && parseComposerCommand(pastedText)));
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
