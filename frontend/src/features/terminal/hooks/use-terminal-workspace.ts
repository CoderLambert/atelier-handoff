/**
 * @file 编排终端面板的显式创建、嵌套横纵分屏、空态自动创建、选择与关闭。
 * @implementation 绑定点击时的运行时和会话目录，通过 pendingSplits 消除 create.onSuccess 与 reconcile 的分屏竞态；将树解析、自动创建与变更动作委托给子模块。
 * @updated 2026-12-26T06:46:00-08:00
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { TerminalRecord } from '@shared/terminal';
import { resolvePreferredTerminalProfileId } from '@shared/terminal/profiles';
import { useTerminalCapabilities } from '@/use-query/terminal/use-terminal-capabilities';
import { useListTerminals } from '@/use-query/terminal/use-list-terminals';
import { useCreateTerminal } from '@/use-query/terminal/use-create-terminal';
import { useCloseTerminal } from '@/use-query/terminal/use-close-terminal';
import { useTerminalCache } from '@/use-query/terminal/use-terminal-cache';
import { activateTerminalRuntime, reconcileTerminalClients } from '../terminal-client';
import {
  buildTerminalAutoCreateScopeKey,
  findActiveTerminalGroup,
  getAdjacentTerminalPaneId,
  INITIAL_TERMINAL_AUTO_CREATE_STATE,
  observeTerminalSelectionRuntime,
  reconcileTerminalLayout,
  selectTerminal,
  splitTerminalLayout,
  terminalAutoCreateReducer,
  useTerminalSessionLayout,
  type TerminalAutoCreateState,
} from '../terminal-ui-state';
import {
  readStoredDefaultProfileId,
  resolveTerminalGroups,
  writeStoredDefaultProfileId,
  type FailedCreateAttempt,
  type ResolvedTerminalGroup,
  type SplitTarget,
  type TerminalLaunchIntent,
  type TerminalScope,
} from './terminal-workspace-helpers';
import { useTerminalActions } from './use-terminal-actions';
import { useTerminalAutoCreate } from './use-terminal-auto-create';

export type {
  ResolvedTerminalGroup,
  TerminalLaunchIntent,
  TerminalScope,
} from './terminal-workspace-helpers';

export function useTerminalWorkspace(scope: TerminalScope, launch?: TerminalLaunchIntent) {
  const capabilities = useTerminalCapabilities();
  const runtimeId = capabilities.data?.runtimeId;
  const list = useListTerminals(runtimeId, scope.sessionId, capabilities.data?.supported === true);
  const create = useCreateTerminal();
  const close = useCloseTerminal();
  const cache = useTerminalCache();
  const sessionLayout = useTerminalSessionLayout(runtimeId, scope.sessionId);
  const selection = sessionLayout?.activeTerminalId;
  const [focusRequest, setFocusRequest] = useState(0);
  const [runtimeChanged, setRuntimeChanged] = useState(false);
  const [activeRuntime, setActiveRuntime] = useState<string>();
  const [failedCreate, setFailedCreate] = useState<FailedCreateAttempt>();
  const [storedDefaultProfileId, setStoredDefaultProfileId] = useState<string | null>(() =>
    readStoredDefaultProfileId(),
  );
  const profiles = useMemo(() => capabilities.data?.profiles ?? [], [capabilities.data?.profiles]);
  const defaultProfileId = useMemo(
    () => resolvePreferredTerminalProfileId(profiles, storedDefaultProfileId),
    [profiles, storedDefaultProfileId],
  );
  const setDefaultProfileId = (profileId: string) => {
    setStoredDefaultProfileId(profileId);
    writeStoredDefaultProfileId(profileId);
  };
  const pending = useRef(false);
  const pendingSplits = useRef(new Map<string, SplitTarget>());
  const mounted = useRef(true);
  const autoScopeKey = buildTerminalAutoCreateScopeKey({
    runtimeId,
    projectId: scope.projectId,
    sessionId: scope.sessionId,
    expectedWorkspaceId: scope.expectedWorkspaceId,
  });
  const autoCreateState = useRef<TerminalAutoCreateState>(INITIAL_TERMINAL_AUTO_CREATE_STATE);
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

  const records = useMemo(() => list.data?.terminals ?? [], [list.data?.terminals]);
  const recordById = useMemo(
    () => new Map(records.map((item) => [item.terminalId, item])),
    [records],
  );
  const selected =
    activeRuntime === runtimeId
      ? (records.find((item) => item.terminalId === selection) ?? records[0])
      : undefined;

  const groups: readonly ResolvedTerminalGroup[] = useMemo(() => {
    if (activeRuntime !== runtimeId) return [];
    return resolveTerminalGroups(records, recordById, sessionLayout);
  }, [activeRuntime, runtimeId, records, sessionLayout, recordById]);

  const activeGroup: ResolvedTerminalGroup | undefined = useMemo(() => {
    if (groups.length === 0) return undefined;
    if (selected) {
      const match = groups.find((group) =>
        group.records.some((record) => record.terminalId === selected.terminalId),
      );
      if (match) return match;
    }
    return groups[0];
  }, [groups, selected]);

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
    const liveIds = list.data.terminals.map((item) => item.terminalId);
    for (const id of liveIds) {
      const target = pendingSplits.current.get(id);
      if (target) {
        pendingSplits.current.delete(id);
        splitTerminalLayout(
          runtimeId,
          scope.sessionId,
          target.anchorTerminalId,
          id,
          target.orientation,
        );
      }
    }
    reconcileTerminalLayout(runtimeId, scope.sessionId, liveIds);
  }, [list.data, runtimeId, activeRuntime, scope.sessionId]);

  async function execute(
    intent: TerminalLaunchIntent,
    trackAutoScopeKey?: string,
    splitTarget?: SplitTarget,
  ) {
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
    setFailedCreate(undefined);
    if (splitTarget) {
      pendingSplits.current.set(intent.terminalId, splitTarget);
    }
    try {
      const terminal = await create.mutateAsync({
        sessionId: intent.sessionId,
        request: {
          runtimeId: intent.runtimeId,
          terminalId: intent.terminalId,
          projectId: intent.projectId,
          expectedWorkspaceId: intent.expectedWorkspaceId,
          ...(intent.profileId ? { profileId: intent.profileId } : {}),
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
      pendingSplits.current.delete(intent.terminalId);
      if (splitTarget) {
        splitTerminalLayout(
          intent.runtimeId,
          intent.sessionId,
          splitTarget.anchorTerminalId,
          terminal.terminalId,
          splitTarget.orientation,
        );
      } else {
        selectTerminal(intent.runtimeId, intent.sessionId, terminal.terminalId);
      }
      if (mounted.current && isCurrentTarget(intent)) setFocusRequest((current) => current + 1);
    } catch {
      pendingSplits.current.delete(intent.terminalId);
      if (trackAutoScopeKey) {
        autoCreateState.current = terminalAutoCreateReducer(autoCreateState.current, {
          type: 'fail',
          scopeKey: trackAutoScopeKey,
        });
      }
      if (mounted.current && isCurrentTarget(intent)) {
        setFailedCreate({ intent, splitTarget });
      }
    } finally {
      pending.current = false;
    }
  }

  const requestFocus = () => setFocusRequest((current) => current + 1);

  useTerminalAutoCreate({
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
    createPending: create.isPending,
    pendingRef: pending,
    autoCreateStateRef: autoCreateState,
    isCurrentTarget,
    execute,
    onRuntimeMismatch: () => setRuntimeChanged(true),
    onRequestFocus: requestFocus,
  });

  const { createCustomTerminal, newTerminal, splitTerminal, end } = useTerminalActions({
    scope,
    runtimeId,
    autoScopeKey,
    records,
    selected,
    profiles,
    defaultProfileId,
    supported: capabilities.data?.supported === true,
    perSessionLimit: capabilities.data?.limits.perSession ?? 4,
    hasListData: Boolean(list.data),
    pendingRef: pending,
    mountedRef: mounted,
    autoCreateStateRef: autoCreateState,
    createMutateAsync: create.mutateAsync,
    closeMutateAsync: close.mutateAsync,
    execute,
    onRequestFocus: requestFocus,
  });

  const choose = (terminal: TerminalRecord, options?: { readonly focus?: boolean }) => {
    selectTerminal(terminal.runtimeId, terminal.sessionId, terminal.terminalId);
    if (options?.focus !== false) requestFocus();
  };

  const focusAdjacentPane = (direction: 'prev' | 'next') => {
    if (!selected) return;
    const activeSplit = findActiveTerminalGroup(sessionLayout);
    const nextId = getAdjacentTerminalPaneId(activeSplit, selected.terminalId, direction);
    if (!nextId || nextId === selected.terminalId) return;
    const nextRecord = recordById.get(nextId);
    if (nextRecord) choose(nextRecord);
  };

  return {
    capabilities,
    list,
    records,
    groups,
    activeGroup,
    selected,
    cache,
    focusRequest,
    runtimeChanged,
    create,
    close,
    profiles,
    defaultProfileId,
    setDefaultProfileId,
    createCustomTerminal,
    newTerminal,
    splitTerminal,
    choose,
    focusAdjacentPane,
    end,
    retryCreate:
      failedCreate?.intent.runtimeId === runtimeId &&
      failedCreate?.intent.expectedWorkspaceId === scope.expectedWorkspaceId
        ? () => void execute(failedCreate.intent, undefined, failedCreate.splitTarget)
        : undefined,
  };
}
