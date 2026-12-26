/**
 * @file 终端按会话隔离的分屏布局纯函数 Reducer。
 * @implementation 处理 runtime 切换、select、split、remove 与 reconcile 动作，保持引用稳定性。
 * @updated 2026-12-26T06:36:00-08:00
 */
import {
  buildGroupFromRoot,
  createSingleGroup,
  layoutContainsTerminal,
  layoutsEqual,
  makeBranchId,
  makeGroupId,
  pruneNode,
  splitNodeAtAnchor,
  type TerminalLayoutAction,
  type TerminalLayoutState,
  type TerminalSessionLayout,
  type TerminalSplitGroup,
  type TerminalSplitNode,
} from './layout-tree';

export function terminalLayoutReducer(
  state: TerminalLayoutState,
  action: TerminalLayoutAction,
): TerminalLayoutState {
  if (action.type === 'runtime') {
    return state.runtimeId === action.runtimeId
      ? state
      : { runtimeId: action.runtimeId, sessions: {} };
  }
  if (state.runtimeId !== action.runtimeId) return state;

  const existing = state.sessions[action.sessionId];

  if (action.type === 'select') {
    if (!action.terminalId) {
      if (!existing) return state;
      const sessions = { ...state.sessions };
      delete sessions[action.sessionId];
      return { ...state, sessions };
    }
    const targetId = action.terminalId;
    if (existing && layoutContainsTerminal(existing, targetId)) {
      if (existing.activeTerminalId === targetId) return state;
      return {
        ...state,
        sessions: {
          ...state.sessions,
          [action.sessionId]: { ...existing, activeTerminalId: targetId },
        },
      };
    }
    const newGroup = createSingleGroup(targetId);
    const nextLayout: TerminalSessionLayout = {
      groups: existing ? [...existing.groups, newGroup] : [newGroup],
      activeTerminalId: targetId,
    };
    return {
      ...state,
      sessions: { ...state.sessions, [action.sessionId]: nextLayout },
    };
  }

  if (action.type === 'split') {
    const { anchorTerminalId, newTerminalId, orientation } = action;
    if (!anchorTerminalId || !newTerminalId || anchorTerminalId === newTerminalId) return state;

    let baseGroups: readonly TerminalSplitGroup[] = existing?.groups ?? [];
    if (existing && layoutContainsTerminal(existing, newTerminalId)) {
      const existingGroup = existing.groups.find((g) => g.terminalIds.includes(newTerminalId));
      if (!existingGroup || existingGroup.terminalIds.length > 1) return state;
      if (existingGroup.terminalIds.includes(anchorTerminalId)) return state;
      baseGroups = existing.groups.filter((g) => g.id !== existingGroup.id);
    }

    const hasAnchor = baseGroups.some((g) => g.terminalIds.includes(anchorTerminalId));
    if (!hasAnchor) {
      const root: TerminalSplitNode = {
        type: 'branch',
        id: makeBranchId(anchorTerminalId, orientation),
        orientation,
        children: [
          { type: 'leaf', terminalId: anchorTerminalId },
          { type: 'leaf', terminalId: newTerminalId },
        ],
      };
      const group = buildGroupFromRoot(makeGroupId(anchorTerminalId), root);
      return {
        ...state,
        sessions: {
          ...state.sessions,
          [action.sessionId]: {
            groups: [...baseGroups, group],
            activeTerminalId: newTerminalId,
          },
        },
      };
    }

    const groups = baseGroups.map((group) => {
      if (!group.terminalIds.includes(anchorTerminalId)) return group;
      const nextRoot = splitNodeAtAnchor(group.root, anchorTerminalId, newTerminalId, orientation);
      return buildGroupFromRoot(group.id, nextRoot);
    });

    return {
      ...state,
      sessions: {
        ...state.sessions,
        [action.sessionId]: { groups, activeTerminalId: newTerminalId },
      },
    };
  }

  if (action.type === 'remove') {
    if (!existing || !layoutContainsTerminal(existing, action.terminalId)) return state;

    let replacementId: string | undefined;
    const nextGroups: TerminalSplitGroup[] = [];

    for (const group of existing.groups) {
      const idx = group.terminalIds.indexOf(action.terminalId);
      if (idx < 0) {
        nextGroups.push(group);
        continue;
      }
      const nextRoot = pruneNode(group.root, (id) => id !== action.terminalId);
      if (nextRoot) {
        const rebuilt = buildGroupFromRoot(group.id, nextRoot);
        if (existing.activeTerminalId === action.terminalId) {
          replacementId =
            rebuilt.terminalIds[Math.min(idx, rebuilt.terminalIds.length - 1)] ??
            rebuilt.terminalIds[0];
        }
        nextGroups.push(rebuilt);
      }
    }

    if (nextGroups.length === 0) {
      const sessions = { ...state.sessions };
      delete sessions[action.sessionId];
      return { ...state, sessions };
    }

    const nextActiveId =
      existing.activeTerminalId === action.terminalId
        ? (replacementId ?? nextGroups[0]?.terminalIds[0] ?? '')
        : existing.activeTerminalId;

    return {
      ...state,
      sessions: {
        ...state.sessions,
        [action.sessionId]: { groups: nextGroups, activeTerminalId: nextActiveId },
      },
    };
  }

  // reconcile
  const liveSet = new Set(action.liveTerminalIds);
  if (liveSet.size === 0) {
    if (!existing) return state;
    const sessions = { ...state.sessions };
    delete sessions[action.sessionId];
    return { ...state, sessions };
  }

  const seen = new Set<string>();
  const nextGroups: TerminalSplitGroup[] = [];
  if (existing) {
    for (const group of existing.groups) {
      const nextRoot = pruneNode(group.root, (id) => {
        if (!liveSet.has(id) || seen.has(id)) return false;
        seen.add(id);
        return true;
      });
      if (nextRoot) nextGroups.push(buildGroupFromRoot(group.id, nextRoot));
    }
  }
  for (const liveId of action.liveTerminalIds) {
    if (!seen.has(liveId)) {
      seen.add(liveId);
      nextGroups.push(createSingleGroup(liveId));
    }
  }

  const nextActiveId =
    existing && liveSet.has(existing.activeTerminalId)
      ? existing.activeTerminalId
      : (nextGroups[0]?.terminalIds[0] ?? action.liveTerminalIds[0] ?? '');

  const nextLayout: TerminalSessionLayout = {
    groups: nextGroups,
    activeTerminalId: nextActiveId,
  };

  if (layoutsEqual(existing, nextLayout)) return state;
  return {
    ...state,
    sessions: { ...state.sessions, [action.sessionId]: nextLayout },
  };
}
