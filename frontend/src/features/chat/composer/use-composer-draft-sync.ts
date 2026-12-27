/**
 * @file 同步会话草稿或临时斜杠命令文本到 Lexical 编辑器实例，并提供语音转写文本拼接辅助函数。
 * @implementation 从 composer.tsx 抽离 useLayoutEffect 同步逻辑与转写拼接，避免受控与订阅模式下编辑器内容漂移。
 * @updated 2026-12-27T04:09:00-06:00
 */
import { useLayoutEffect } from 'react';
import type { Draft } from '@shared/types';
import type { ComposerEditorHandle } from '../editor';

export function appendVoiceTranscript(previousText: string, transcript: string): string {
  return previousText && !/\s$/.test(previousText)
    ? `${previousText} ${transcript}`
    : `${previousText}${transcript}`;
}

export function useComposerDraftSync({
  input,
  temporaryText,
  draft,
  getDraft,
  subscribeDraft,
}: {
  input: ComposerEditorHandle | null;
  temporaryText: string | null;
  draft: Draft;
  getDraft: () => Draft;
  subscribeDraft?: (notify: () => void) => () => void;
}) {
  const controlledText = subscribeDraft ? null : draft.text;
  const controlledReferences = subscribeDraft ? undefined : draft.composerReferences;

  useLayoutEffect(() => {
    if (!input) return;
    if (temporaryText !== null) {
      if (input.getSnapshot().text !== temporaryText) input.setText(temporaryText, undefined, []);
      return;
    }
    const sync = () => {
      const current = getDraft();
      input.setText(current.text, undefined, current.composerReferences ?? []);
    };
    sync();
    return subscribeDraft?.(sync);
  }, [temporaryText, controlledText, controlledReferences, getDraft, input, subscribeDraft]);
}
