/**
 * @file 管理 Code Explorer 工具栏发给当前编辑器的一次性动作请求。
 * @implementation 每次点击创建独立请求，目标改变时在渲染子树前丢弃；同一目标加载期间保留请求对象，供 Monaco 挂载时消费。
 * @updated 2027-01-01T19:40:00+08:00
 */
import { useCallback, useRef, useState } from 'react';
import type { AtelierHostCodeEditorProps } from '@atelier/plugin-sdk';

type EditorActionRequest = NonNullable<AtelierHostCodeEditorProps['editorActionRequest']>;

export function useEditorActionRequest(target: string | null, ready: boolean) {
  const seq = useRef(0);
  const [pending, setPending] = useState<{ target: string; request: EditorActionRequest } | null>(
    null,
  );
  const triggerEditorAction = useCallback(
    (action: EditorActionRequest['action']) => {
      if (!target) return;
      seq.current += 1;
      setPending({ target, request: { action, seq: seq.current } });
    },
    [target],
  );

  // A render is not an acknowledgement: the host may still be loading Monaco under Suspense.
  if (pending && pending.target !== target) setPending(null);
  return {
    triggerEditorAction,
    editorActionRequest: ready && pending?.target === target ? pending.request : undefined,
  };
}
