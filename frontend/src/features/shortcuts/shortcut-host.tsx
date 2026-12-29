/**
 * @file 提供工作台快捷命令分发、统一 Vim Leader 状态机与 which-key / Rail KeyTips / Hint 导航层。
 * @implementation 捕获阶段处理全局组合键与激活态 Leader/Hint；冒泡阶段先调度 KeyScope 再处理单键 Leader/Hint（Space/g/i/斜杠/f）与 Composer Esc 退焦；桌面端同步委托给 useDesktopShortcutSync，Hint 状态机委托给 useHintMode。
 * @updated 2026-12-29T07:55:00-08:00
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  getShortcutBinding,
  matchShortcut,
  shortcutInputFromKeyboardEvent,
  type ShortcutPlatform,
} from '@shared/shortcuts';
import { useUiTranslation } from '@/i18n';
import { useShortcutPreferences } from '@/use-query/settings/use-shortcut-preferences';
import { useShortcutCommandLabels, type ShortcutCommand } from './commands';
import { HintLayer } from './hint-layer';
import {
  buildGoLeaderItems,
  buildRootLeaderItems,
  resolveActiveLeaderItems,
} from './leader-menu-items';
import { isBlackboxFocusTarget } from './hint-scanner';
import { dispatchKeyScopes } from './key-scope';
import { getRailKeyTipByKey, type RailKeyTipMap } from './rail-keytips';
import { RailKeytipLayer } from './rail-keytip-layer';
import {
  canTriggerSingleKeyLeader,
  createShortcutKeyGuard,
  isImeComposingKeyEvent,
  resolveShortcutFocusZone,
  shouldAutoCancelLeaderForSystemModifier,
} from './shortcut-interaction';
import { setRuntimeShortcutPreferences } from './shortcut-preferences-runtime';
import { useDesktopShortcutSync } from './use-desktop-shortcut-sync';
import { useHintMode } from './use-hint-mode';
import { WhichKeyBar, type LeaderMenuState, type WhichKeyItem } from './which-key-bar';
import './shortcuts.css';

export function shortcutPlatform(): ShortcutPlatform {
  return /Mac|iPhone|iPad/.test(navigator.platform) ? 'mac' : 'other';
}

function scopeBlocked(allowNavigator = false, allowQuickActions = false): boolean {
  if (document.activeElement?.closest('[data-shortcuts-block]')) return true;
  return Array.from(
    document.querySelectorAll(
      '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [role="menu"][data-state="open"], [role="listbox"][data-state="open"], [data-shortcuts-recording="true"]',
    ),
  ).some(
    (element) =>
      !(allowNavigator && element.closest('[data-shortcut-surface="navigator"]')) &&
      !(allowQuickActions && element.closest('[data-shortcut-surface="quick-actions"]')) &&
      element.getClientRects().length > 0,
  );
}

function isComposerTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest(
      '.composer-editor, [data-composer-input], .composer-input, .composer textarea, .chat-composer textarea',
    ),
  );
}

function consume(event: KeyboardEvent) {
  event.preventDefault();
  event.stopImmediatePropagation();
}

export interface ShortcutHostProps {
  commands: ShortcutCommand[];
  contextKey?: string;
  railKeyTips?: RailKeyTipMap;
  leaderWindowActions?: readonly WhichKeyItem[];
  leaderSessionActions?: readonly WhichKeyItem[];
  onFocusComposer?: () => void;
  onOpenGlobalSearch?: () => void;
}

export function ShortcutHost({
  commands,
  contextKey = '',
  railKeyTips,
  leaderWindowActions = [],
  leaderSessionActions = [],
  onFocusComposer,
  onOpenGlobalSearch,
}: ShortcutHostProps) {
  const { t } = useUiTranslation('shortcuts');
  const labels = useShortcutCommandLabels();
  const preferences = useShortcutPreferences();
  useEffect(() => {
    if (preferences.data) {
      setRuntimeShortcutPreferences(preferences.data);
    }
  }, [preferences.data]);

  const [leaderMode, setLeaderMode] = useState<LeaderMenuState>('closed');
  const open = leaderMode !== 'closed';
  const guard = useRef(createShortcutKeyGuard());
  const origin = useRef<HTMLElement | null>(null);
  const pending = useRef<{ run: () => void; context: string } | null>(null);
  const restoreRafRef = useRef<number | null>(null);
  const platform = shortcutPlatform();

  function cancelPendingFocusRestore() {
    if (restoreRafRef.current !== null) {
      cancelAnimationFrame(restoreRafRef.current);
      restoreRafRef.current = null;
    }
  }

  function restoreOriginFocus() {
    if (origin.current?.isConnected) {
      origin.current.focus({ preventScroll: true });
    }
    origin.current = null;
  }

  function scheduleRestoreOriginFocus() {
    cancelPendingFocusRestore();
    restoreRafRef.current = requestAnimationFrame(() => {
      restoreRafRef.current = null;
      restoreOriginFocus();
    });
  }

  const hintMode = useHintMode({
    enabled: Boolean(preferences.data?.enabled),
    onBeforeOpen: () => setLeaderMode('closed'),
    onRestoreFocus: scheduleRestoreOriginFocus,
    onClearOrigin: () => {
      origin.current = null;
    },
    onConsumeKey: (event) => {
      guard.current.consume(event.code);
      consume(event);
    },
    onCancelPendingRestore: cancelPendingFocusRestore,
    onCaptureOriginIfMissing: () => {
      if (!origin.current) {
        origin.current =
          document.activeElement instanceof HTMLElement ? document.activeElement : null;
      }
    },
  });

  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (leaderMode === 'closed') {
      document.documentElement.removeAttribute('data-leader-mode');
    } else {
      document.documentElement.setAttribute('data-leader-mode', leaderMode);
    }
    return () => {
      document.documentElement.removeAttribute('data-leader-mode');
    };
  }, [leaderMode]);

  useEffect(() => () => cancelPendingFocusRestore(), []);

  function closeLeader(restoreFocus = true) {
    cancelPendingFocusRestore();
    setLeaderMode('closed');
    if (restoreFocus) scheduleRestoreOriginFocus();
  }

  function runAfterClose(action: () => void) {
    cancelPendingFocusRestore();
    pending.current = { run: action, context: latest.current.contextKey };
    setLeaderMode('closed');
  }

  function toggleGoOverlay() {
    cancelPendingFocusRestore();
    hintMode.closeHintMode(false);
    if (latest.current.leaderMode !== 'closed') {
      closeLeader(true);
      return;
    }
    origin.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    pending.current = null;
    setLeaderMode('go');
  }

  function openRootOverlay() {
    cancelPendingFocusRestore();
    hintMode.closeHintMode(false);
    origin.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    pending.current = null;
    setLeaderMode('root');
  }

  const entries = commands.filter(
    (command) => command.id !== 'shortcuts.navigator' && command.id !== 'rail.quickJump',
  );

  const allCommands: ShortcutCommand[] = [
    {
      id: 'shortcuts.navigator',
      ...labels['shortcuts.navigator'],
      available: true,
      run: toggleGoOverlay,
    },
    {
      id: 'rail.quickJump',
      ...labels['rail.quickJump'],
      available: true,
      run: toggleGoOverlay,
    },
    ...entries,
  ];

  const rootItems = useMemo<WhichKeyItem[]>(
    () =>
      buildRootLeaderItems({
        t: (key) => t(key as Parameters<typeof t>[0]),
        onSelectGroup: setLeaderMode,
        onFocusComposer,
        onOpenHintMode: hintMode.openHintMode,
        runAfterClose,
      }),
    [hintMode.openHintMode, onFocusComposer, t],
  );

  const goItems = useMemo<WhichKeyItem[]>(
    () => buildGoLeaderItems(railKeyTips, runAfterClose),
    [railKeyTips],
  );

  const activeItems = resolveActiveLeaderItems({ mode: leaderMode, rootItems, goItems, windowItems: leaderWindowActions, sessionItems: leaderSessionActions });

  const latestSnapshot = {
    commands: allCommands,
    entries,
    preferences: preferences.data,
    leaderMode,
    open,
    hintMode,
    openRootOverlay,
    toggleGoOverlay,
    contextKey,
    railKeyTips,
    leaderWindowActions,
    leaderSessionActions,
    onFocusComposer,
    onOpenGlobalSearch,
  };
  const latest = useRef(latestSnapshot);
  useLayoutEffect(() => {
    latest.current = latestSnapshot;
  });

  function executeCommand(id: string) {
    const state = latest.current;
    const command = state.commands.find((entry) => entry.id === id && entry.available);
    if (!command || !state.preferences?.enabled) return;
    if (state.open && id !== 'shortcuts.navigator' && id !== 'rail.quickJump') {
      runAfterClose(command.run);
    } else {
      command.run();
    }
  }
  const executeRef = useRef(executeCommand);
  useLayoutEffect(() => {
    executeRef.current = executeCommand;
  });

  useEffect(() => {
    if (leaderMode !== 'closed') return;
    const action = pending.current;
    if (!action) return;
    pending.current = null;
    requestAnimationFrame(() => {
      const state = latest.current;
      if (action.context !== state.contextKey || !state.preferences?.enabled) return;
      action.run();
    });
  }, [leaderMode]);

  useEffect(() => {
    if (!preferences.data?.enabled) {
      cancelPendingFocusRestore();
      setLeaderMode('closed');
    }
  }, [preferences.data?.enabled]);

  useEffect(() => {
    const keyGuard = guard.current;

    function onKeyDownCapture(event: KeyboardEvent) {
      const input = shortcutInputFromKeyboardEvent(event);
      if (keyGuard.suppresses(input)) {
        consume(event);
        return;
      }
      const state = latest.current;
      if (!keyGuard.accepts(input, performance.now()) || !state.preferences?.enabled) return;

      if (
        (input.key === 'Escape' || input.key === 'Enter') &&
        !input.ctrlKey &&
        !input.metaKey &&
        !input.altKey &&
        !input.shiftKey &&
        event.target instanceof Element &&
        event.target.closest(
          '[data-shortcut-surface="switcher"], [data-shortcut-surface="quick-actions"]',
        )
      ) {
        keyGuard.consume(input.code);
        return;
      }

      const blockedAll = scopeBlocked(state.open, false);
      if (blockedAll && state.hintMode.hintActive) {
        state.hintMode.closeHintMode(false);
      }
      if (blockedAll && scopeBlocked(state.open, true)) return;

      const activePreferences = state.preferences;
      const direct = state.commands.find((command) => {
        if (blockedAll && command.id !== 'quickActions.open') return false;
        const binding = getShortcutBinding(activePreferences, command.id);
        return command.available && binding && matchShortcut(input, binding, platform);
      });
      if (direct) {
        if (state.hintMode.hintActive) state.hintMode.closeHintMode(false);
        keyGuard.consume(input.code);
        consume(event);
        executeRef.current(direct.id);
        return;
      }

      if (state.hintMode.hintActive) {
        if (shouldAutoCancelLeaderForSystemModifier(input)) {
          state.hintMode.closeHintMode(false);
          return;
        }
        if (input.ctrlKey || input.metaKey || input.altKey) return;
        state.hintMode.handleHintKeyDown(event);
        return;
      }

      if (!state.open) return;
      if (shouldAutoCancelLeaderForSystemModifier(input)) {
        cancelPendingFocusRestore();
        setLeaderMode('closed');
        return;
      }
      if (input.ctrlKey || input.metaKey || input.altKey) return;
      if (input.key === 'Escape') {
        keyGuard.consume(input.code);
        consume(event);
        closeLeader(true);
        return;
      }
      if (input.key === 'Backspace' && state.leaderMode !== 'root') {
        keyGuard.consume(input.code);
        consume(event);
        setLeaderMode('root');
        return;
      }
      if (input.key.length !== 1) return;
      const lower = input.key.toLowerCase();

      if (state.leaderMode === 'root') {
        if (lower === 'g' || lower === 'w' || lower === 's') {
          keyGuard.consume(input.code);
          consume(event);
          setLeaderMode(lower === 'g' ? 'go' : lower === 'w' ? 'window' : 'session');
          return;
        }
        if (lower === 'i' && state.onFocusComposer) {
          keyGuard.consume(input.code);
          consume(event);
          runAfterClose(state.onFocusComposer);
          return;
        }
        if (lower === 'f') {
          keyGuard.consume(input.code);
          consume(event);
          runAfterClose(state.hintMode.openHintMode);
          return;
        }
      } else if (state.leaderMode === 'go' && state.railKeyTips) {
        const tip = getRailKeyTipByKey(state.railKeyTips, lower);
        if (tip?.run) {
          keyGuard.consume(input.code);
          consume(event);
          runAfterClose(tip.run);
          return;
        }
      } else if (state.leaderMode === 'window' || state.leaderMode === 'session') {
        const pool =
          state.leaderMode === 'window' ? state.leaderWindowActions : state.leaderSessionActions;
        const match = pool.find(
          (item) => !item.disabled && item.key !== null && item.key.toLowerCase() === lower,
        );
        if (match) {
          keyGuard.consume(input.code);
          consume(event);
          runAfterClose(match.onSelect);
          return;
        }
      }
    }

    function onKeyDownBubble(event: KeyboardEvent) {
      if (event.defaultPrevented) return;
      const input = shortcutInputFromKeyboardEvent(event);
      const state = latest.current;
      if (state.open || state.hintMode.hintActive || !keyGuard.accepts(input, performance.now())) {
        return;
      }

      // Registered KeyScopes (e.g. Git Commit Detail f / / / j / k / v / [ / Esc) are NOT
      // gated by preferences.enabled so local panel navigation always works even if global
      // custom shortcuts are disabled or still loading.
      if (!scopeBlocked(false, false) && (dispatchKeyScopes(event) || event.defaultPrevented)) {
        keyGuard.consume(input.code);
        return;
      }

      if (!state.preferences?.enabled || scopeBlocked(false, false)) return;

      // Composer Esc -> blur back to workspace only after inner popups/slash menus have passed.
      if (
        isPlainSingleKey({ ...input, repeat: false }, 'escape') &&
        !isImeComposingKeyEvent(input) &&
        isComposerTarget(event.target) &&
        event.target instanceof HTMLElement
      ) {
        keyGuard.consume(input.code);
        consume(event);
        event.target.blur();
        return;
      }

      // Bubble-phase single-key `f` -> Smart Live Hint mode (CapsLock-safe, outside inputs/blackbox).
      if (
        isPlainSingleKey(input, 'f') &&
        state.preferences.singleKeyLeaderEnabled !== false &&
        !isBlackboxFocusTarget(event.target)
      ) {
        const zone = resolveShortcutFocusZone(event.target);
        if (zone === 'workspace' || zone === 'interactive-control') {
          keyGuard.consume(input.code);
          consume(event);
          state.hintMode.openHintMode();
          return;
        }
      }

      const leaderTrigger = canTriggerSingleKeyLeader(input, event.target, state.preferences);
      const leaderHandler =
        leaderTrigger === ' '
          ? state.openRootOverlay
          : leaderTrigger === 'g'
            ? state.toggleGoOverlay
            : leaderTrigger === 'i'
              ? state.onFocusComposer
              : leaderTrigger === '/'
                ? state.onOpenGlobalSearch
                : undefined;
      if (leaderHandler) {
        keyGuard.consume(input.code);
        consume(event);
        leaderHandler();
      }
    }

    function onKeyUp(event: KeyboardEvent) {
      if (keyGuard.release(event.code)) consume(event);
    }
    const start = () => keyGuard.compositionStart();
    const end = () => keyGuard.compositionEnd(performance.now());
    const reset = () => keyGuard.reset();
    const visibility = () => {
      if (document.visibilityState !== 'visible') reset();
    };
    const ac = new AbortController();
    const { signal } = ac;
    document.addEventListener('keydown', onKeyDownCapture, { capture: true, signal });
    document.addEventListener('keydown', onKeyDownBubble, { signal });
    document.addEventListener('keyup', onKeyUp, { capture: true, signal });
    document.addEventListener('compositionstart', start, { capture: true, signal });
    document.addEventListener('compositionend', end, { capture: true, signal });
    document.addEventListener('visibilitychange', visibility, { signal });
    window.addEventListener('blur', reset, { signal });
    return () => {
      ac.abort();
      reset();
    };
  }, [platform]);

  const availability = JSON.stringify(allCommands.map(({ id, available }) => [id, available]));
  useDesktopShortcutSync({
    latestRef: latest,
    guardRef: guard,
    executeRef,
    isScopeBlocked: () => scopeBlocked(),
    preferences: preferences.data,
    availability,
    contextKey,
    open,
  });

  if (leaderMode === 'closed' && !hintMode.hintActive) {
    return null;
  }

  const liveMessage = resolveLeaderLiveMessage(leaderMode, (key) =>
    t(key as Parameters<typeof t>[0]),
  );

  return (
    <>
      {leaderMode !== 'closed' ? (
        <>
          <div
            className="which-key-backdrop"
            aria-hidden="true"
            onClick={() => closeLeader(true)}
          />
          <WhichKeyBar
            mode={leaderMode}
            items={activeItems}
            liveMessage={liveMessage}
            onBack={() => setLeaderMode('root')}
            onClose={() => closeLeader(true)}
          />
          {railKeyTips ? (
            <RailKeytipLayer visible={leaderMode === 'go'} tips={railKeyTips.ordered} />
          ) : null}
        </>
      ) : null}
      <HintLayer visible={hintMode.hintActive} hints={hintMode.hintTargets} prefix={hintMode.hintPrefix} noMatch={hintMode.hintNoMatch} />
    </>
  );
}
