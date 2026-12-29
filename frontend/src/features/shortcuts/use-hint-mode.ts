/**
 * @file 封装智能实时 Hint 模式（f / Space f）的状态机、前缀匹配与环境自愈监听。
 * @implementation 从 ShortcutHost 中拆分出来以保持职责单一，统一管理扫描、输入消费、无匹配定时关闭及 scroll/resize/blur 自愈。
 * @updated 2026-12-29T09:40:00-08:00
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  executeHintTarget,
  filterHintsByPrefix,
  scanHintTargets,
  type HintResolvedTarget,
} from './hint-scanner';

export interface UseHintModeOptions {
  readonly enabled: boolean;
  readonly onBeforeOpen?: () => void;
  readonly onRestoreFocus?: () => void;
  readonly onClearOrigin?: () => void;
  readonly onConsumeKey: (event: KeyboardEvent) => void;
  readonly onCancelPendingRestore: () => void;
  readonly onCaptureOriginIfMissing: () => void;
}

export interface UseHintModeResult {
  readonly hintActive: boolean;
  readonly hintTargets: readonly HintResolvedTarget[];
  readonly hintPrefix: string;
  readonly hintNoMatch: boolean;
  readonly openHintMode: () => void;
  readonly closeHintMode: (restoreFocus?: boolean) => void;
  readonly handleHintKeyDown: (event: KeyboardEvent) => boolean;
}

export function useHintMode({
  enabled,
  onBeforeOpen,
  onRestoreFocus,
  onClearOrigin,
  onConsumeKey,
  onCancelPendingRestore,
  onCaptureOriginIfMissing,
}: UseHintModeOptions): UseHintModeResult {
  const [hintTargets, setHintTargets] = useState<readonly HintResolvedTarget[]>([]);
  const [hintActive, setHintActive] = useState(false);
  const [hintPrefix, setHintPrefix] = useState('');
  const [hintNoMatch, setHintNoMatch] = useState(false);
  const dismissTimerRef = useRef<number | null>(null);

  const stateRef = useRef({
    hintActive,
    hintTargets,
    hintPrefix,
    onBeforeOpen,
    onRestoreFocus,
    onClearOrigin,
    onConsumeKey,
    onCancelPendingRestore,
    onCaptureOriginIfMissing,
  });
  useLayoutEffect(() => {
    stateRef.current = {
      hintActive,
      hintTargets,
      hintPrefix,
      onBeforeOpen,
      onRestoreFocus,
      onClearOrigin,
      onConsumeKey,
      onCancelPendingRestore,
      onCaptureOriginIfMissing,
    };
  });

  const clearDismissTimer = useCallback(() => {
    if (dismissTimerRef.current !== null) {
      window.clearTimeout(dismissTimerRef.current);
      dismissTimerRef.current = null;
    }
  }, []);

  const closeHintMode = useCallback(
    (restoreFocus = false) => {
      const wasActive = stateRef.current.hintActive;
      clearDismissTimer();
      setHintActive(false);
      setHintPrefix('');
      setHintNoMatch(false);
      setHintTargets([]);
      if (!wasActive) return;
      if (restoreFocus) {
        stateRef.current.onRestoreFocus?.();
      } else {
        stateRef.current.onClearOrigin?.();
      }
    },
    [clearDismissTimer],
  );

  const openHintMode = useCallback(() => {
    stateRef.current.onCancelPendingRestore();
    clearDismissTimer();
    stateRef.current.onCaptureOriginIfMissing();
    stateRef.current.onBeforeOpen?.();
    const targets = scanHintTargets();
    setHintTargets(targets);
    setHintPrefix('');
    setHintNoMatch(targets.length === 0);
    setHintActive(true);
    if (targets.length === 0) {
      dismissTimerRef.current = window.setTimeout(() => {
        dismissTimerRef.current = null;
        closeHintMode(true);
      }, 480);
    }
  }, [clearDismissTimer, closeHintMode]);

  function handleHintKeyDown(event: KeyboardEvent): boolean {
    const state = stateRef.current;
    if (!state.hintActive) return false;

    if (event.key === 'Escape') {
      state.onConsumeKey(event);
      closeHintMode(true);
      return true;
    }
    if (event.key === 'Backspace') {
      state.onConsumeKey(event);
      if (state.hintPrefix.length > 0) {
        clearDismissTimer();
        setHintNoMatch(false);
        setHintPrefix(state.hintPrefix.slice(0, -1));
      } else {
        closeHintMode(true);
      }
      return true;
    }
    if (event.key.length === 1 && /^[a-zA-Z]$/.test(event.key)) {
      state.onConsumeKey(event);
      const nextPrefix = `${state.hintPrefix}${event.key.toLowerCase()}`;
      const filtered = filterHintsByPrefix(state.hintTargets, nextPrefix);
      if (filtered.exact) {
        const targetElement = filtered.exact.element;
        closeHintMode(false);
        executeHintTarget(targetElement);
      } else if (filtered.matches.length === 0) {
        clearDismissTimer();
        setHintPrefix(nextPrefix);
        setHintNoMatch(true);
        dismissTimerRef.current = window.setTimeout(() => {
          dismissTimerRef.current = null;
          closeHintMode(true);
        }, 420);
      } else {
        clearDismissTimer();
        setHintNoMatch(false);
        setHintPrefix(nextPrefix);
      }
      return true;
    }

    // Consume all other non-modifier keys (digits, arrows, Home/End, PageUp/PageDown,
    // punctuation, Enter, Space, Tab) while Hint overlay is active so nothing leaks through.
    if (!event.ctrlKey && !event.metaKey && !event.altKey) {
      state.onConsumeKey(event);
      return true;
    }
    return false;
  }

  useEffect(() => () => clearDismissTimer(), [clearDismissTimer]);

  useEffect(() => {
    if (!enabled) {
      closeHintMode(false);
    }
  }, [closeHintMode, enabled]);

  useEffect(() => {
    if (!hintActive) return;
    const cancel = () => {
      clearDismissTimer();
      setHintActive(false);
      setHintPrefix('');
      setHintNoMatch(false);
      setHintTargets([]);
      stateRef.current.onClearOrigin?.();
    };
    window.addEventListener('scroll', cancel, { passive: true, capture: true });
    window.addEventListener('resize', cancel, { passive: true });
    window.addEventListener('blur', cancel);
    return () => {
      window.removeEventListener('scroll', cancel, true);
      window.removeEventListener('resize', cancel);
      window.removeEventListener('blur', cancel);
    };
  }, [clearDismissTimer, hintActive]);

  return {
    hintActive,
    hintTargets,
    hintPrefix,
    hintNoMatch,
    openHintMode,
    closeHintMode,
    handleHintKeyDown,
  };
}
