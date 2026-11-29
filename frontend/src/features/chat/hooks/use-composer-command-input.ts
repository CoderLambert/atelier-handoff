/**
 * @file 将桌面命令输入与会话草稿分开。
 * @implementation 激活命令模式或输入斜杠前缀时仅保留组件临时文本；退出或提交后无损恢复原草稿。
 * @updated 2026-11-29T18:30:00+08:00
 */
import { useState } from 'react';
import { parseSessionCommand, type SessionCommandName } from '@shared/session-commands';
import { isTransientCommandText } from '../session-command-model';

export function useComposerCommandInput(
  draftText: string,
  enabled: boolean,
  activeCommand: SessionCommandName | null,
  writeDraft: (text: string) => void,
) {
  const [override, setOverride] = useState<{ text: string; previousDraft: string }>();
  const [modeText, setModeText] = useState<{ command: SessionCommandName; text: string }>();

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

  const parsedInline = !inMode && enabled ? parseSessionCommand(text) : null;
  const resolvedCommand = inMode
    ? activeCommand && currentModeText.trim()
      ? { name: activeCommand, argument: currentModeText.trim() }
      : null
    : parsedInline;

  return {
    text,
    inMode,
    activeCommand: inMode ? activeCommand : null,
    slashQuery,
    command: resolvedCommand,
    transient: Boolean(inMode || slashOverride),
    blocksAttachments(pastedText: string) {
      return Boolean(inMode || slashOverride || (enabled && parseSessionCommand(pastedText)));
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
        setOverride({ text: next, previousDraft: draftText });
        return;
      }
      setOverride(undefined);
      if (next || !slashOverride) writeDraft(next);
    },
  };
}
