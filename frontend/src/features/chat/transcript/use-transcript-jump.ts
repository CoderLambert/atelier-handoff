/**
 * @file 协调提问定位与虚拟列表的挂载时机。
 * @implementation 只向当前会话提交最新定位请求，查询层加载缺失窗口。
 * @updated 2027-01-01T13:40:00+08:00
 */
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { useTranscriptWindow } from '@/use-query/sessions/transcript-context';
import type { TranscriptJump } from './virtual-thread';

export function useTranscriptJump(
  transcript: ReturnType<typeof useTranscriptWindow>,
  messageIndices: ReadonlyMap<string, number> | undefined,
) {
  const jumpSequence = useRef(0);
  const [jump, setJump] = useState<TranscriptJump>();
  const jumpToMessage = useCallback(
    async (request: TranscriptJump) => {
      if (!transcript) return false;
      const sequence = ++jumpSequence.current;
      if (
        !messageIndices?.has(request.messageId) &&
        !(await transcript.locate(request.messageId))
      ) {
        return false;
      }
      if (sequence !== jumpSequence.current) return false;
      setJump(request);
      return true;
    },
    [transcript, messageIndices],
  );
  const clearJump = useCallback(() => {
    jumpSequence.current += 1;
    setJump(undefined);
  }, []);
  return { jump, jumpToMessage, clearJump };
}

export function useFocusTranscriptMessage(
  messageId: string | undefined,
  windowed: boolean,
  scroll: { viewport: RefObject<HTMLDivElement | null>; pauseFollow: () => void },
  onJump: (request: TranscriptJump) => Promise<boolean>,
) {
  const { viewport, pauseFollow } = scroll;
  const focused = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!messageId || focused.current === messageId) {
      if (!messageId) focused.current = undefined;
      return;
    }
    const focus = (message: HTMLElement) => {
      message.tabIndex = -1;
      message.focus({ preventScroll: true });
    };
    if (windowed) {
      focused.current = messageId;
      pauseFollow();
      void onJump({ messageId, align: 'center', complete: focus });
    } else {
      const message = viewport.current?.querySelector<HTMLElement>(
        `[data-message-id="${CSS.escape(messageId)}"]`,
      );
      if (!message) return;
      focused.current = messageId;
      pauseFollow();
      focus(message);
      message.scrollIntoView({ block: 'center' });
    }
  }, [messageId, windowed, viewport, pauseFollow, onJump]);
}
