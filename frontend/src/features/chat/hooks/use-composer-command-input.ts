/**
 * @file 区分桌面规划命令的临时输入与会话草稿。
 * @implementation 对活动命令模式和被识别为临时命令的文本维护独立状态，并在草稿发生外部变化时丢弃过期覆盖。
 * @updated 2026-11-30T02:49:00+08:00
 */
import { useState } from 'react';
import { isTransientCommandText, parsePlanCommand } from '../session-command-model';

export function useComposerCommandInput(
  getDraftText: () => string,
  enabled: boolean,
  activeCommand: 'plan' | null,
  writeDraft: (text: string) => void,
) {
  const [override, setOverride] = useState<{ text: string; previousDraft: string }>();
  const [modeText, setModeText] = useState<{ command: 'plan'; text: string }>();

  const draftText = getDraftText();
  const inMode = enabled && activeCommand !== null;
  const currentModeText = inMode && modeText?.command === activeCommand ? modeText.text : '';
  const slashOverride =
    !inMode && enabled && override?.previousDraft === draftText ? override : undefined;

  const text = inMode ? currentModeText : (slashOverride?.text ?? draftText);
  const trimmedStart = text.trimStart();
  const slashQuery =
    !inMode && enabled && trimmedStart.startsWith('/') && !/\s/.test(trimmedStart)
      ? trimmedStart.slice(1).toLowerCase()
      : null;

  const resolve = (value: string) => {
    if (!enabled) return null;
    if (inMode) return activeCommand && value.trim()
      ? { name: activeCommand, argument: value.trim() }
      : null;
    return parsePlanCommand(value);
  };

  return {
    text,
    inMode,
    activeCommand: inMode ? activeCommand : null,
    slashQuery,
    command: resolve(text),
    resolve,
    transient: Boolean(inMode || slashOverride),
    blocksAttachments(pastedText: string) {
      return Boolean(inMode || slashOverride || (enabled && parsePlanCommand(pastedText)));
    },
    clear() {
      setOverride(undefined);
      setModeText(undefined);
    },
    change(next: string) {
      if (inMode && activeCommand) {
        setModeText({ command: activeCommand, text: next });
        return;
      }
      if (enabled && isTransientCommandText(next)) {
        setOverride({ text: next, previousDraft: getDraftText() });
        return;
      }
      setOverride(undefined);
      if (next || !slashOverride) writeDraft(next);
    },
  };
}
