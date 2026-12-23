/**
 * @file 编排终端面板的显式创建、空态自动创建、选择与关闭。
 * @implementation 绑定点击时的运行时和会话目录，列表加载后消费一次启动意图或按作用域自动创建默认终端；用户主动关闭最后一个终端后记录空态防复活，失败时止损重试并沿用同一终端身份。
 * @updated 2026-12-22T18:05:00-08:00
 */
import { useEffect, useRef, useState } from 'react';
import type { TerminalRecord } from '@shared/terminal';
import { useTerminalCapabilities } from '@/use-query/terminal/use-terminal-capabilities';
import { useListTerminals } from '@/use-query/terminal/use-list-terminals';
import { useCreateTerminal } from '@/use-query/terminal/use-create-terminal';
import { useCloseTerminal } from '@/use-query/terminal/use-close-terminal';
import { useTerminalCache } from '@/use-query/terminal/use-terminal-cache';
import {
  activateTerminalRuntime,
  forgetTerminalClient,
  reconcileTerminalClients,
} from '../terminal-client';
import {
  buildTerminalAutoCreateScopeKey,
  INITIAL_TERMINAL_AUTO_CREATE_STATE,
  observeTerminalSelectionRuntime,
  selectTerminal,
  shouldAutoCreateTerminal,
  terminalAutoCreateReducer,
  useTerminalSelection,
  type TerminalAutoCreateState,
} from '../terminal-ui-state';

export interface TerminalLaunchIntent {
  terminalId: string;
  runtimeId: string;
  sessionId: string;
  projectId: string;
  expectedWorkspaceId: string | null;
}
export interface TerminalScope {
  sessionId: string;
  projectId: string;
  expectedWorkspaceId: string | null;
  canCreate: boolean;
  visible?: boolean;
  autoCreateWhenEmpty?: boolean;
}
export function useTerminalWorkspace(scope: TerminalScope, launch?: TerminalLaunchIntent) {
  const capabilities = useTerminalCapabilities();
  const runtimeId = capabilities.data?.runtimeId;
  const list = useListTerminals(runtimeId, scope.sessionId, capabilities.data?.supported === true);
  const create = useCreateTerminal();
  const close = useCloseTerminal();
  const cache = useTerminalCache();
  const selection = useTerminalSelection(runtimeId, scope.sessionId);
  const [focusRequest, setFocusRequest] = useState(0);
  const [runtimeChanged, setRuntimeChanged] = useState(false);
  const [activeRuntime, setActiveRuntime] = useState<string>();
  const [failedIntent, setFailedIntent] = useState<TerminalLaunchIntent>();
  const pending = useRef(false);
  const consumed = useRef<string | undefined>(undefined);
  const mounted = useRef(true);
  const visible = scope.visible === true;
  const autoCreateEnabled = scope.autoCreateWhenEmpty === true;
  const autoScopeKey = buildTerminalAutoCreateScopeKey({
    runtimeId,
    projectId: scope.projectId,
    sessionId: scope.sessionId,
    expectedWorkspaceId: scope.expectedWorkspaceId,
  });
  const autoCreateState = useRef<TerminalAutoCreateState>(INITIAL_TERMINAL_AUTO_CREATE_STATE);
  const prevVisible = useRef(visible);
  const prevScopeKey = useRef<string | null>(autoScopeKey);
  const currentTarget = useRef({ runtimeId, ...scope });
  currentTarget.current = { runtimeId, ...scope };
  function isCurrentTarget(intent: TerminalLaunchIntent) {
    const current = currentTarget.current;
    return (
      current.runtimeId === intent.runtimeId &&
      current.sessionId === intent.sessionId &&
      current.projectId === intent.projectId &&
      current.expectedWorkspaceId === intent.expectedWorkspaceId
    );
  }
  const records = list.data?.terminals ?? [];
  const selected =
    activeRuntime === runtimeId
      ? (records.find((item) => item.terminalId === selection) ?? records[0])
      : undefined;
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (!runtimeId) return;
    activateTerminalRuntime(runtimeId);
    if (observeTerminalSelectionRuntime(runtimeId)) setRuntimeChanged(true);
    setActiveRuntime(runtimeId);
  }, [runtimeId]);
  useEffect(() => {
    if (!list.data || !runtimeId || activeRuntime !== runtimeId) return;
    reconcileTerminalClients(runtimeId, scope.sessionId, list.data.terminals);
    if (selected?.terminalId !== selection)
      selectTerminal(runtimeId, scope.sessionId, selected?.terminalId);
  }, [list.data, runtimeId, activeRuntime, scope.sessionId, selected?.terminalId, selection]);

  async function execute(intent: TerminalLaunchIntent, trackAutoScopeKey?: string) {
    if (pending.current || !isCurrentTarget(intent) || !scope.canCreate) {
      if (trackAutoScopeKey) {
        autoCreateState.current = terminalAutoCreateReducer(autoCreateState.current, {
          type: 'succeed',
          scopeKey: trackAutoScopeKey,
        });
      }
      return;
    }
    pending.current = true;
    setFailedIntent(undefined);
    try {
      const terminal = await create.mutateAsync({
        sessionId: intent.sessionId,
        request: {
          runtimeId: intent.runtimeId,
          terminalId: intent.terminalId,
          projectId: intent.projectId,
          expectedWorkspaceId: intent.expectedWorkspaceId,
          cols: 80,
          rows: 24,
        },
      });
      if (trackAutoScopeKey) {
        autoCreateState.current = terminalAutoCreateReducer(autoCreateState.current, {
          type: 'succeed',
          scopeKey: trackAutoScopeKey,
        });
      }
      selectTerminal(intent.runtimeId, intent.sessionId, terminal.terminalId);
      if (mounted.current && isCurrentTarget(intent)) setFocusRequest((current) => current + 1);
    } catch {
      if (trackAutoScopeKey) {
        autoCreateState.current = terminalAutoCreateReducer(autoCreateState.current, {
          type: 'fail',
          scopeKey: trackAutoScopeKey,
        });
      }
      if (mounted.current && isCurrentTarget(intent)) setFailedIntent(intent);
    } finally {
      pending.current = false;
    }
  }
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
    if (launch.runtimeId !== runtimeId) {
      setRuntimeChanged(true);
      return;
    }
    if (!isCurrentTarget(launch)) return;
    if (records.length) {
      if (selected) selectTerminal(launch.runtimeId, launch.sessionId, selected.terminalId);
      setFocusRequest((current) => current + 1);
    } else void execute(launch);
  }, [launch, list.data, capabilities.data, runtimeId, activeRuntime]);

  useEffect(() => {
    if (prevVisible.current && !visible) {
      autoCreateState.current = terminalAutoCreateReducer(autoCreateState.current, {
        type: 'visibility-hidden',
      });
    }
    prevVisible.current = visible;

    if (prevScopeKey.current !== autoScopeKey) {
      autoCreateState.current = terminalAutoCreateReducer(autoCreateState.current, {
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
    const shouldCreate = shouldAutoCreateTerminal(autoCreateState.current, {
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
      createPending: create.isPending || pending.current,
    });
    if (!shouldCreate) return;
    autoCreateState.current = terminalAutoCreateReducer(autoCreateState.current, {
      type: 'start',
      scopeKey: autoScopeKey,
    });
    void execute(
      {
        sessionId: scope.sessionId,
        projectId: scope.projectId,
        expectedWorkspaceId: scope.expectedWorkspaceId,
        runtimeId,
        terminalId: crypto.randomUUID(),
      },
      autoScopeKey,
    );
  }, [
    autoCreateEnabled,
    visible,
    autoScopeKey,
    launch,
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
    create.isPending,
  ]);

  const createCustomTerminal = async (options: {
    readonly title?: string;
    readonly cwdRelative?: string;
    readonly ownerPluginId: string;
    readonly focus?: boolean;
  }): Promise<TerminalRecord> => {
    if (!runtimeId || !capabilities.data?.supported || !scope.canCreate) {
      throw new Error('TERMINAL_UNAVAILABLE');
    }
    const terminal = await create.mutateAsync({
      sessionId: scope.sessionId,
      request: {
        runtimeId,
        terminalId: crypto.randomUUID(),
        projectId: scope.projectId,
        expectedWorkspaceId: scope.expectedWorkspaceId,
        ...(options.title ? { title: options.title } : {}),
        ...(options.cwdRelative ? { cwdRelative: options.cwdRelative } : {}),
        ownerPluginId: options.ownerPluginId,
        cols: 80,
        rows: 24,
      },
    });
    selectTerminal(runtimeId, scope.sessionId, terminal.terminalId);
    if (mounted.current && options.focus !== false) setFocusRequest((current) => current + 1);
    return terminal;
  };
  const newTerminal = () => {
    if (
      !runtimeId ||
      !capabilities.data?.supported ||
      !list.data ||
      !scope.canCreate ||
      pending.current
    )
      return;
    if (autoScopeKey) {
      autoCreateState.current = terminalAutoCreateReducer(autoCreateState.current, {
        type: 'manual-create',
        scopeKey: autoScopeKey,
      });
    }
    void execute({ ...scope, runtimeId, terminalId: crypto.randomUUID() });
  };
  const choose = (terminal: TerminalRecord, options?: { readonly focus?: boolean }) => {
    selectTerminal(terminal.runtimeId, terminal.sessionId, terminal.terminalId);
    if (options?.focus !== false) setFocusRequest((current) => current + 1);
  };
  const end = async (terminal: TerminalRecord) => {
    const closingLast =
      records.length <= 1 || records.every((item) => item.terminalId === terminal.terminalId);
    if (closingLast && autoScopeKey) {
      autoCreateState.current = terminalAutoCreateReducer(autoCreateState.current, {
        type: 'dismiss-empty',
        scopeKey: autoScopeKey,
      });
    }
    try {
      const result = await close.mutateAsync(terminal);
      if (result.state === 'closed') forgetTerminalClient(terminal);
      return result;
    } catch (error) {
      if (closingLast && autoScopeKey) {
        autoCreateState.current = terminalAutoCreateReducer(autoCreateState.current, {
          type: 'manual-create',
          scopeKey: autoScopeKey,
        });
      }
      throw error;
    }
  };
  return {
    capabilities,
    list,
    records,
    selected,
    cache,
    focusRequest,
    runtimeChanged,
    create,
    close,
    createCustomTerminal,
    newTerminal,
    choose,
    end,
    retryCreate:
      failedIntent?.runtimeId === runtimeId &&
      failedIntent?.expectedWorkspaceId === scope.expectedWorkspaceId
        ? () => void execute(failedIntent)
        : undefined,
  };
}
