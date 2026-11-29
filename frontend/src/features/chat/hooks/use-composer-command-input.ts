/**
 * @file 将桌面命令输入与会话草稿分开。
 * @implementation 识别命令及前缀时只保留组件状态；普通输入仍由现有草稿通道保存。
 * @updated 2026-11-29T16:30:00+08:00
 */
import { useState } from 'react';
import { parseSessionCommand } from '@shared/session-commands';
import { isTransientCommandText } from '../session-command-model';

export function useComposerCommandInput(
  draftText: string,
  enabled: boolean,
  writeDraft: (text: string) => void,
) {
  const [override, setOverride] = useState<{ text: string; previousDraft: string }>();
  const transient = enabled && override?.previousDraft === draftText ? override : undefined;
  const text = transient?.text ?? draftText;
  return {
    text,
    command: enabled ? parseSessionCommand(text) : null,
    transient: Boolean(transient),
    blocksAttachments(pastedText: string) {
      return Boolean(transient || (enabled && parseSessionCommand(pastedText)));
    },
    clear() {
      setOverride(undefined);
    },
    change(next: string) {
      if (enabled && isTransientCommandText(next)) {
        setOverride({ text: next, previousDraft: draftText });
        return;
      }
      setOverride(undefined);
      if (next || !transient) writeDraft(next);
    },
  };
}
