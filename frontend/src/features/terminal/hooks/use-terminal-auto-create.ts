/**
 * @file 编排终端面板的显式启动意图消费与空态自动创建状态机。
 * @implementation 监听可见性、会话作用域与运行时就绪状态，驱动 terminalAutoCreateReducer 在合法时机自动创建默认终端或聚焦已有终端。
 * @updated 2026-12-26T06:40:00-08:00
 */
import { useEffect, useEffectEvent, useRef, type MutableRefObject } from 'react';
import type { TerminalRecord } from '@shared/terminal';
import {
  selectTerminal,
  shouldAutoCreateTerminal,
  terminalAutoCreateReducer,
  type TerminalAutoCreateState,
} from '../terminal-ui-state';
import type {
  SplitTarget,
  TerminalLaunchIntent,
  TerminalScope,
} from './terminal-workspace-helpers';

export interface UseTerminalAutoCreateParams {
  readonly scope: TerminalScope;
  readonly launch?: TerminalLaunchIntent;
  readonly runtimeId?: string;
  readonly activeRuntime?: string;
  readonly autoScopeKey: string | null;
  readonly defaultProfileId?: string;
  readonly records: readonly TerminalRecord[];
  readonly selected?: TerminalRecord;
  readonly capabilities: {
    readonly isPending: boolean;
    readonly isError: boolean;
    readonly data?: { readonly supported: boolean; readonly reason: string };
  };
  readonly list: {
    readonly isPending: boolean;
    readonly isLoading: boolean;
    readonly isError: boolean;
    readonly data?: unknown;
  };
  readonly createPending: boolean;
  readonly pendingRef: MutableRefObject<boolean>;
  readonly autoCreateStateRef: MutableRefObject<TerminalAutoCreateState>;
  readonly isCurrentTarget: (intent: TerminalLaunchIntent) => boolean;
  readonly execute: (
    intent: TerminalLaunchIntent,
    trackAutoScopeKey?: string,
    splitTarget?: SplitTarget,
  ) => Promise<void>;
  readonly onRuntimeMismatch: () => void;
  readonly onRequestFocus: () => void;
}

export function useTerminalAutoCreate(params: UseTerminalAutoCreateParams): void {
  const {
    scope,
    launch,
    runtimeId,
    activeRuntime,
    autoScopeKey,
    defaultProfileId,
    records,
    selected,
    capabilities,
    list,
    createPending,
    pendingRef,
    autoCreateStateRef,
    isCurrentTarget,
    execute,
    onRuntimeMismatch,
    onRequestFocus,
  } = params;

  const visible = scope.visible === true;
  const autoCreateEnabled = scope.autoCreateWhenEmpty === true;
  const consumed = useRef<string | undefined>(undefined);
  const prevVisible = useRef(visible);
  const prevScopeKey = useRef<string | null>(autoScopeKey);

  const handleLaunchIntent = useEffectEvent((intent: TerminalLaunchIntent) => {
    if (intent.runtimeId !== runtimeId) {
      onRuntimeMismatch();
      return;
    }
    if (!isCurrentTarget(intent)) return;
    if (records.length) {
      if (selected) selectTerminal(intent.runtimeId, intent.sessionId, selected.terminalId);
      onRequestFocus();
    } else void execute(intent);
  });

  const runAutoCreate = useEffectEvent((intent: TerminalLaunchIntent, scopeKey: string) => {
    void execute(intent, scopeKey);
  });

  useEffect(() => {
    if (
      !launch ||
      consumed.current === launch.terminalId ||
      !list.data ||
      !capabilities.data ||
      activeRuntime !== runtimeId
    )
      return;
    consumed.current = launch.terminalId;
    handleLaunchIntent(launch);
  }, [launch, list.data, capabilities.data, runtimeId, activeRuntime]);

  useEffect(() => {
    if (prevVisible.current && !visible) {
      autoCreateStateRef.current = terminalAutoCreateReducer(autoCreateStateRef.current, {
        type: 'visibility-hidden',
      });
    }
    prevVisible.current = visible;

    if (prevScopeKey.current !== autoScopeKey) {
      autoCreateStateRef.current = terminalAutoCreateReducer(autoCreateStateRef.current, {
        type: 'scope-changed',
        scopeKey: autoScopeKey,
      });
      prevScopeKey.current = autoScopeKey;
    }

    if (launch || !runtimeId || !autoScopeKey) return;
    const capabilitiesAvailable =
      !capabilities.isPending &&
      !capabilities.isError &&
      capabilities.data?.supported === true &&
      capabilities.data.reason === 'available';
    const shouldCreate = shouldAutoCreateTerminal(autoCreateStateRef.current, {
      enabled: autoCreateEnabled,
      visible,
      scopeKey: autoScopeKey,
      runtimeReady: activeRuntime === runtimeId,
      capabilitiesAvailable,
      canCreate: scope.canCreate,
      listLoading: list.isPending || list.isLoading,
      listError: list.isError,
      listLoaded: Boolean(list.data),
      terminalCount: records.length,
      createPending: createPending || pendingRef.current,
    });
    if (!shouldCreate) return;
    autoCreateStateRef.current = terminalAutoCreateReducer(autoCreateStateRef.current, {
      type: 'start',
      scopeKey: autoScopeKey,
    });
    runAutoCreate(
      {
        sessionId: scope.sessionId,
        projectId: scope.projectId,
        expectedWorkspaceId: scope.expectedWorkspaceId,
        runtimeId,
        terminalId: crypto.randomUUID(),
        ...(defaultProfileId ? { profileId: defaultProfileId } : {}),
      },
      autoScopeKey,
    );
  }, [
    autoCreateEnabled,
    autoCreateStateRef,
    visible,
    autoScopeKey,
    defaultProfileId,
    launch,
    pendingRef,
    runtimeId,
    activeRuntime,
    capabilities.isPending,
    capabilities.isError,
    capabilities.data?.supported,
    capabilities.data?.reason,
    scope.canCreate,
    scope.sessionId,
    scope.projectId,
    scope.expectedWorkspaceId,
    list.isPending,
    list.isLoading,
    list.isError,
    list.data,
    records.length,
    createPending,
  ]);
}
