/**
 * @file 管理任意受控或外部订阅文本编辑器的增强和单次撤销。
 * @implementation 绑定编辑目标、原文和请求标识，通过 useSyncExternalStore 订阅外部草稿的窄化状态以兼容 React Compiler 并避免逐字重渲染，使用同步比较写入防止迟到结果覆盖草稿。
 * @updated 2027-01-01T17:28:00+08:00
 */
import { useCallback, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { textEnhancementRequest, type TextEnhancementRequest } from '@shared/text-enhancement';
import { useEnhanceText } from '@/use-query/text-enhancement/use-enhance-text';

const noopSubscribe = () => () => {};

type TextEnhancementOptions = {
  target: string;
  kind: TextEnhancementRequest['kind'];
  disabled?: boolean;
  // Compare against the editor's latest value and write synchronously if it still matches.
  onReplace: (expected: string, replacement: string) => boolean;
} & (
  | { text: string; getText?: never; subscribeText?: never }
  | { text?: never; getText: () => string; subscribeText?: (notify: () => void) => () => void }
);

interface AppliedEnhancement {
  target: string;
  kind: TextEnhancementOptions['kind'];
  original: string;
  result: string;
}

export function useTextEnhancement({
  target,
  kind,
  text,
  getText,
  subscribeText,
  disabled = false,
  onReplace,
}: TextEnhancementOptions) {
  const request = useRef<AbortController | undefined>(undefined);
  const replace = useRef(onReplace);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<{ cause: unknown }>();
  const [applied, setApplied] = useState<AppliedEnhancement>();
  const { mutateAsync } = useEnhanceText();

  useLayoutEffect(() => {
    replace.current = onReplace;
  }, [onReplace]);

  const cancel = useCallback(() => {
    const active = request.current;
    if (!active) return;
    request.current = undefined;
    active.abort();
    setPending(false);
  }, []);

  useLayoutEffect(() => {
    cancel();
    setError(undefined);
  }, [target, kind, text, disabled, cancel]);

  const subscribe = subscribeText ?? noopSubscribe;
  const canEnhance = useSyncExternalStore(subscribe, () => {
    if (disabled) return false;
    const currentText = getText ? getText() : text;
    return textEnhancementRequest.safeParse({ kind, text: currentText }).success;
  });
  const matchesApplied = useSyncExternalStore(subscribe, () => {
    if (!applied || applied.target !== target || applied.kind !== kind) return false;
    const currentText = getText ? getText() : text;
    return applied.result === currentText;
  });

  useLayoutEffect(() => {
    if (!matchesApplied) setApplied(undefined);
  }, [matchesApplied]);

  useLayoutEffect(
    () => () => {
      request.current?.abort();
      request.current = undefined;
    },
    [],
  );

  const canUndo = !disabled && !pending && matchesApplied;

  async function enhance() {
    const value = getText ? getText() : text;
    const input = { kind, text: value };
    if (disabled || request.current || !textEnhancementRequest.safeParse(input).success) return;
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    setError(undefined);
    try {
      const { text: result } = await mutateAsync({ input, signal: controller.signal });
      if (request.current !== controller) return;
      if (result !== value && replace.current(value, result)) {
        setApplied({ target, kind, original: value, result });
      }
      request.current = undefined;
      setPending(false);
    } catch (cause) {
      if (request.current !== controller) return;
      request.current = undefined;
      setPending(false);
      setError({ cause });
    }
  }

  function undo() {
    if (!canUndo || !applied || request.current) return;
    replace.current(applied.result, applied.original);
    setApplied(undefined);
    setError(undefined);
  }

  function invalidate() {
    cancel();
    if (applied) setApplied(undefined);
    if (error) setError(undefined);
  }

  return { pending, error, canEnhance, canUndo, enhance, cancel, undo, invalidate };
}
