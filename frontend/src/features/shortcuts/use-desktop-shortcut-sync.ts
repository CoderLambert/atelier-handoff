/**
 * @file 同步桌面端原生快捷键注册表并分发宿主侧回传的命令事件。
 * @implementation 通过桌面快捷键桥接监听 DOM 模态/录制属性与焦点变化，按当前可用命令和上下文去重同步原生绑定，并校验 revision 后执行。
 * @updated 2026-12-29T23:14:00+08:00
 */
import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { resolveShortcutBindings, type ShortcutPreferences } from '@shared/shortcuts';
import { resolveDesktopShortcutsBridge } from '@/desktop-rpc/shortcuts';
import type { ShortcutCommand } from './commands';
import type { createShortcutKeyGuard } from './shortcut-interaction';

export interface DesktopShortcutSyncState {
  commands: ShortcutCommand[];
  preferences: ShortcutPreferences | undefined;
  open: boolean;
  contextKey: string;
}

export interface UseDesktopShortcutSyncOptions {
  latestRef: RefObject<DesktopShortcutSyncState>;
  guardRef: RefObject<ReturnType<typeof createShortcutKeyGuard>>;
  executeRef: RefObject<(id: string) => void>;
  isScopeBlocked: () => boolean;
  preferences: ShortcutPreferences | undefined;
  availability: string;
  contextKey: string;
  open: boolean;
}

export function useDesktopShortcutSync({
  latestRef,
  guardRef,
  executeRef,
  isScopeBlocked,
  preferences,
  availability,
  contextKey,
  open,
}: UseDesktopShortcutSyncOptions) {
  const nativeSync = useRef<() => void>(() => {});
  const scopeBlockedRef = useRef(isScopeBlocked);
  useLayoutEffect(() => {
    scopeBlockedRef.current = isScopeBlocked;
  });

  useLayoutEffect(() => nativeSync.current(), [preferences, availability, contextKey, open]);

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
      const state = latestRef.current;
      const allowed = new Set(
        state.commands.filter((command) => command.available).map(({ id }) => id),
      );
      const bindings =
        state.preferences?.enabled && !state.open && !scopeBlockedRef.current()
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
      const state = latestRef.current;
      const binding = registration?.bindings.find(({ commandId }) => commandId === event.commandId);
      if (
        !registration ||
        event.revision !== registration.revision ||
        !binding ||
        !state.preferences?.enabled ||
        state.open ||
        scopeBlockedRef.current()
      ) {
        return;
      }
      guardRef.current.consume(binding.binding.code);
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
  }, [executeRef, guardRef, latestRef]);
}
