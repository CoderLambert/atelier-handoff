/**
 * @file 提供工作台快捷命令分发、统一 Vim Leader 状态机与 which-key / Rail KeyTips 导航层。
 * @implementation 捕获阶段处理全局组合键与激活态 Leader；冒泡阶段处理单键 Leader（Space/g/i/斜杠）与 Composer Esc 退焦，避免抢占局部面板按键；同步桌面端受限原生命令注册。
 * @updated 2026-12-29T06:45:00-08:00
 */
import { resolveDesktopShortcutsBridge } from '@/desktop-rpc/shortcuts';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  getShortcutBinding,
  matchShortcut,
  resolveShortcutBindings,
  shortcutInputFromKeyboardEvent,
  type ShortcutPlatform,
} from '@shared/shortcuts';
import { useUiTranslation } from '@/i18n';
import { useShortcutPreferences } from '@/use-query/settings/use-shortcut-preferences';
import { useShortcutCommandLabels, type ShortcutCommand } from './commands';
import { getRailKeyTipByKey, type RailKeyTipMap } from './rail-keytips';
import { RailKeytipLayer } from './rail-keytip-layer';
import {
  canTriggerSingleKeyLeader,
  createShortcutKeyGuard,
  isImeComposingKeyEvent,
  shouldAutoCancelLeaderForSystemModifier,
} from './shortcut-interaction';
import { setRuntimeShortcutPreferences } from './shortcut-preferences-runtime';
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

  function restoreOriginFocus() {
    if (origin.current?.isConnected) {
      origin.current.focus({ preventScroll: true });
    }
    origin.current = null;
  }

  function closeLeader(restoreFocus = true) {
    cancelPendingFocusRestore();
    setLeaderMode('closed');
    if (restoreFocus) {
      restoreRafRef.current = requestAnimationFrame(() => {
        restoreRafRef.current = null;
        restoreOriginFocus();
      });
    }
  }

  function runAfterClose(action: () => void) {
    cancelPendingFocusRestore();
    pending.current = { run: action, context: latest.current.contextKey };
    setLeaderMode('closed');
  }

  function toggleGoOverlay() {
    cancelPendingFocusRestore();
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
    () => [
      {
        id: 'group.go',
        key: 'g',
        label: t('whichKeyGroupGo'),
        isGroup: true,
        onSelect: () => setLeaderMode('go'),
      },
      {
        id: 'group.window',
        key: 'w',
        label: t('whichKeyGroupWindow'),
        isGroup: true,
        onSelect: () => setLeaderMode('window'),
      },
      {
        id: 'group.session',
        key: 's',
        label: t('whichKeyGroupSession'),
        isGroup: true,
        onSelect: () => setLeaderMode('session'),
      },
      {
        id: 'action.focusComposer',
        key: 'i',
        label: t('whichKeyFocusComposer'),
        disabled: !onFocusComposer,
        onSelect: () => {
          if (onFocusComposer) runAfterClose(onFocusComposer);
        },
      },
    ],
    [onFocusComposer, t],
  );

  const goItems = useMemo<WhichKeyItem[]>(() => {
    if (!railKeyTips) return [];
    return railKeyTips.ordered.map((tip) => ({
      id: tip.id,
      key: tip.key,
      label: tip.label,
      disabled: !tip.run,
      onSelect: () => {
        if (tip.run) runAfterClose(tip.run);
      },
    }));
  }, [railKeyTips]);

  const activeItems: readonly WhichKeyItem[] =
    leaderMode === 'root'
      ? rootItems
      : leaderMode === 'go'
        ? goItems
        : leaderMode === 'window'
          ? leaderWindowActions
          : leaderMode === 'session'
            ? leaderSessionActions
            : [];

  const latest = useRef({
    commands: allCommands,
    entries,
    preferences: preferences.data,
    leaderMode,
    open,
    contextKey,
    railKeyTips,
    leaderWindowActions,
    leaderSessionActions,
    onFocusComposer,
    onOpenGlobalSearch,
  });
  useLayoutEffect(() => {
    latest.current = {
      commands: allCommands,
      entries,
      preferences: preferences.data,
      leaderMode,
      open,
      contextKey,
      railKeyTips,
      leaderWindowActions,
      leaderSessionActions,
      onFocusComposer,
      onOpenGlobalSearch,
    };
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
      if (blockedAll && scopeBlocked(state.open, true)) return;

      const activePreferences = state.preferences;
      const direct = state.commands.find((command) => {
        if (blockedAll && command.id !== 'quickActions.open') return false;
        const binding = getShortcutBinding(activePreferences, command.id);
        return command.available && binding && matchShortcut(input, binding, platform);
      });
      if (direct) {
        keyGuard.consume(input.code);
        consume(event);
        executeRef.current(direct.id);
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
      if (
        state.open ||
        !keyGuard.accepts(input, performance.now()) ||
        !state.preferences?.enabled
      ) {
        return;
      }
      if (scopeBlocked(false, false)) return;

      // Composer Esc -> blur back to workspace only after inner popups/slash menus have passed.
      if (
        input.key === 'Escape' &&
        !input.ctrlKey &&
        !input.metaKey &&
        !input.altKey &&
        !input.shiftKey &&
        !isImeComposingKeyEvent(input) &&
        isComposerTarget(event.target) &&
        event.target instanceof HTMLElement
      ) {
        keyGuard.consume(input.code);
        consume(event);
        event.target.blur();
        return;
      }

      const leaderTrigger = canTriggerSingleKeyLeader(input, event.target, state.preferences);
      if (!leaderTrigger) return;
      if (leaderTrigger === ' ') {
        keyGuard.consume(input.code);
        consume(event);
        openRootOverlay();
        return;
      }
      if (leaderTrigger === 'g') {
        keyGuard.consume(input.code);
        consume(event);
        toggleGoOverlay();
        return;
      }
      if (leaderTrigger === 'i' && state.onFocusComposer) {
        keyGuard.consume(input.code);
        consume(event);
        state.onFocusComposer();
        return;
      }
      if (leaderTrigger === '/' && state.onOpenGlobalSearch) {
        keyGuard.consume(input.code);
        consume(event);
        state.onOpenGlobalSearch();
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
    document.addEventListener('keydown', onKeyDownCapture, true);
    document.addEventListener('keydown', onKeyDownBubble, false);
    document.addEventListener('keyup', onKeyUp, true);
    document.addEventListener('compositionstart', start, true);
    document.addEventListener('compositionend', end, true);
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('blur', reset);
    return () => {
      document.removeEventListener('keydown', onKeyDownCapture, true);
      document.removeEventListener('keydown', onKeyDownBubble, false);
      document.removeEventListener('keyup', onKeyUp, true);
      document.removeEventListener('compositionstart', start, true);
      document.removeEventListener('compositionend', end, true);
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('blur', reset);
      reset();
    };
  }, [platform]);

  const availability = JSON.stringify(allCommands.map(({ id, available }) => [id, available]));
  const nativeSync = useRef<() => void>(() => {});
  useLayoutEffect(() => nativeSync.current(), [preferences.data, availability, contextKey, open]);
  useEffect(() => {
    const bridge = resolveDesktopShortcutsBridge();
    if (!bridge) return;
    let registration: {
      revision: string;
      bindings: ReturnType<typeof resolveShortcutBindings>;
    } | null = null;
    let previous = '';
    let disposed = false;
    function synchronize() {
      if (disposed || !bridge) return;
      const state = latest.current;
      const allowed = new Set(
        state.commands.filter((command) => command.available).map(({ id }) => id),
      );
      const bindings =
        state.preferences?.enabled && !state.open && !scopeBlocked()
          ? resolveShortcutBindings(state.preferences).filter(({ commandId }) =>
              allowed.has(commandId),
            )
          : [];
      const signature = JSON.stringify([state.contextKey, bindings]);
      if (signature === previous) return;
      previous = signature;
      const next = { revision: crypto.randomUUID(), bindings };
      registration = next;
      void bridge.update(next).then(
        () => {},
        () => {
          if (!disposed && registration === next) {
            registration = null;
            previous = '';
          }
        },
      );
    }
    nativeSync.current = synchronize;
    const unsubscribe = bridge.onCommand((event) => {
      const state = latest.current;
      const binding = registration?.bindings.find(({ commandId }) => commandId === event.commandId);
      if (
        !registration ||
        event.revision !== registration.revision ||
        !binding ||
        !state.preferences?.enabled ||
        state.open ||
        scopeBlocked()
      )
        return;
      guard.current.consume(binding.binding.code);
      executeRef.current(event.commandId);
    });
    const observer = new MutationObserver(synchronize);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-state', 'data-shortcuts-recording', 'hidden', 'inert'],
    });
    document.addEventListener('focusin', synchronize);
    document.addEventListener('focusout', synchronize);
    synchronize();
    return () => {
      disposed = true;
      registration = null;
      nativeSync.current = () => {};
      observer.disconnect();
      unsubscribe();
      document.removeEventListener('focusin', synchronize);
      document.removeEventListener('focusout', synchronize);
      void bridge.update({ revision: crypto.randomUUID(), bindings: [] }).catch(() => {});
    };
  }, []);

  if (leaderMode === 'closed') {
    return null;
  }

  const liveMessage =
    leaderMode === 'go'
      ? t('whichKeyLiveGo')
      : leaderMode === 'window'
        ? t('whichKeyLiveWindow')
        : leaderMode === 'session'
          ? t('whichKeyLiveSession')
          : t('whichKeyLiveRoot');

  return (
    <>
      <div className="which-key-backdrop" aria-hidden="true" onClick={() => closeLeader(true)} />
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
  );
}
