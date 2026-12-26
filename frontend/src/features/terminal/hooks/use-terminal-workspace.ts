/**
 * @file 编排终端面板的显式创建、嵌套横纵分屏、空态自动创建、选择与关闭。
 * @implementation 绑定点击时的运行时和会话目录，通过 pendingSplits 消除 create.onSuccess 与 reconcile 的分屏竞态；维护与服务端列表同步的递归分屏树、失败重试分屏保留及关闭聚焦迁移。
 * @updated 2026-12-26T02:18:00-06:00
 */
import { STORAGE_KEYS } from '@/app/storage-keys';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { TerminalRecord } from '@shared/terminal';
import { resolvePreferredTerminalProfileId } from '@shared/terminal/profiles';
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
  findActiveTerminalGroup,
  flattenTerminalSplitNode,
  getActiveTerminalId,
  getAdjacentTerminalPaneId,
  INITIAL_TERMINAL_AUTO_CREATE_STATE,
  observeTerminalSelectionRuntime,
  reconcileTerminalLayout,
  removeTerminalFromLayout,
  selectTerminal,
  shouldAutoCreateTerminal,
  splitTerminalLayout,
  terminalAutoCreateReducer,
  useTerminalSessionLayout,
  type TerminalAutoCreateState,
  type TerminalSplitNode,
  type TerminalSplitOrientation,
} from '../terminal-ui-state';

export interface TerminalLaunchIntent {
  terminalId: string;
  runtimeId: string;
  sessionId: string;
  projectId: string;
  expectedWorkspaceId: string | null;
  profileId?: string;
}

function readStoredDefaultProfileId(): string | null {
  try {
    return typeof localStorage !== 'undefined'
      ? localStorage.getItem(STORAGE_KEYS.terminalDefaultProfile)
      : null;
  } catch {
    return null;
  }
}

function writeStoredDefaultProfileId(profileId: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEYS.terminalDefaultProfile, profileId);
    }
  } catch {
    // Ignore storage quota or private-mode failures.
  }
}

export interface TerminalScope {
  sessionId: string;
  projectId: string;
  expectedWorkspaceId: string | null;
  canCreate: boolean;
  visible?: boolean;
  autoCreateWhenEmpty?: boolean;
}

export interface ResolvedTerminalGroup {
  readonly id: string;
  readonly orientation: TerminalSplitOrientation;
  readonly root: TerminalSplitNode;
  readonly records: readonly TerminalRecord[];
}

interface SplitTarget {
  readonly anchorTerminalId: string;
  readonly orientation: TerminalSplitOrientation;
}

interface FailedCreateAttempt {
  readonly intent: TerminalLaunchIntent;
  readonly splitTarget?: SplitTarget;
}

function pruneLiveSplitNode(
  node: TerminalSplitNode,
  recordById: ReadonlyMap<string, TerminalRecord>,
  seen: Set<string>,
): TerminalSplitNode | null {
  if (node.type === 'leaf') {
    if (!recordById.has(node.terminalId) || seen.has(node.terminalId)) return null;
    seen.add(node.terminalId);
    return node;
  }
  const nextChildren: TerminalSplitNode[] = [];
  for (const child of node.children) {
    const pruned = pruneLiveSplitNode(child, recordById, seen);
    if (pruned) nextChildren.push(pruned);
  }
  if (nextChildren.length === 0) return null;
  if (nextChildren.length === 1) return nextChildren[0] ?? null;
  return { ...node, children: nextChildren };
}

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
  const profiles = capabilities.data?.profiles ?? [];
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
  const recordById = useMemo(
    () => new Map(records.map((item) => [item.terminalId, item])),
    [records],
  );
  const selected =
    activeRuntime === runtimeId
      ? (records.find((item) => item.terminalId === selection) ?? records[0])
      : undefined;

  const groups: readonly ResolvedTerminalGroup[] = useMemo(() => {
    if (activeRuntime !== runtimeId || records.length === 0) return [];
    if (!sessionLayout) {
      return records.map((record) => ({
        id: `tg:${record.terminalId}`,
        orientation: 'horizontal' as const,
        root: { type: 'leaf' as const, terminalId: record.terminalId },
        records: [record],
      }));
    }
    const seen = new Set<string>();
    const resolved: ResolvedTerminalGroup[] = [];
    for (const group of sessionLayout.groups) {
      const prunedRoot = pruneLiveSplitNode(group.root, recordById, seen);
      if (!prunedRoot) continue;
      const orderedIds = flattenTerminalSplitNode(prunedRoot);
      const groupRecords: TerminalRecord[] = [];
      for (const id of orderedIds) {
        const found = recordById.get(id);
        if (found) groupRecords.push(found);
      }
      if (groupRecords.length > 0) {
        resolved.push({
          id: group.id,
          orientation: prunedRoot.type === 'branch' ? prunedRoot.orientation : 'horizontal',
          root: prunedRoot,
          records: groupRecords,
        });
      }
    }
    for (const record of records) {
      if (!seen.has(record.terminalId)) {
        seen.add(record.terminalId);
        resolved.push({
          id: `tg:${record.terminalId}`,
          orientation: 'horizontal',
          root: { type: 'leaf', terminalId: record.terminalId },
          records: [record],
        });
      }
    }
    return resolved;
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
    // Apply any pending split intent immediately before reconcile so newly created
    // split terminals never flash as standalone tabs when create.onSuccess updates list.data first.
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
        ...(defaultProfileId ? { profileId: defaultProfileId } : {}),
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

  const newTerminal = (profileId?: string) => {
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
    const resolvedProfileId = profileId ?? defaultProfileId;
    void execute({
      ...scope,
      runtimeId,
      terminalId: crypto.randomUUID(),
      ...(resolvedProfileId ? { profileId: resolvedProfileId } : {}),
    });
  };

  const splitTerminal = (
    orientation: TerminalSplitOrientation,
    anchorTerminalId?: string,
    profileId?: string,
  ) => {
    const perSessionLimit = capabilities.data?.limits.perSession ?? 4;
    if (
      !runtimeId ||
      !capabilities.data?.supported ||
      !list.data ||
      !scope.canCreate ||
      pending.current ||
      records.length >= perSessionLimit
    )
      return;
    const anchorId = anchorTerminalId ?? selected?.terminalId;
    if (!anchorId) {
      newTerminal(profileId);
      return;
    }
    if (autoScopeKey) {
      autoCreateState.current = terminalAutoCreateReducer(autoCreateState.current, {
        type: 'manual-create',
        scopeKey: autoScopeKey,
      });
    }
    const anchorRecord = records.find((item) => item.terminalId === anchorId) ?? selected;
    const anchorProfileId = anchorRecord?.shellName
      ? profiles.find((profile) => profile.shellName === anchorRecord.shellName)?.id
      : undefined;
    const resolvedProfileId = profileId ?? anchorProfileId ?? defaultProfileId;
    void execute(
      {
        ...scope,
        runtimeId,
        terminalId: crypto.randomUUID(),
        ...(resolvedProfileId ? { profileId: resolvedProfileId } : {}),
      },
      undefined,
      {
        anchorTerminalId: anchorId,
        orientation,
      },
    );
  };

  const choose = (terminal: TerminalRecord, options?: { readonly focus?: boolean }) => {
    selectTerminal(terminal.runtimeId, terminal.sessionId, terminal.terminalId);
    if (options?.focus !== false) setFocusRequest((current) => current + 1);
  };

  const focusAdjacentPane = (direction: 'prev' | 'next') => {
    if (!selected) return;
    const activeSplit = findActiveTerminalGroup(sessionLayout);
    const nextId = getAdjacentTerminalPaneId(activeSplit, selected.terminalId, direction);
    if (!nextId || nextId === selected.terminalId) return;
    const nextRecord = recordById.get(nextId);
    if (nextRecord) choose(nextRecord);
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
      if (result.state === 'closed') {
        const wasActive =
          getActiveTerminalId(terminal.runtimeId, terminal.sessionId) === terminal.terminalId;
        forgetTerminalClient(terminal);
        removeTerminalFromLayout(terminal.runtimeId, terminal.sessionId, terminal.terminalId);
        if (wasActive && !closingLast && mounted.current) {
          setFocusRequest((current) => current + 1);
        }
      }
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
