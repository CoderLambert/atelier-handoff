/**
 * @file 维护编辑器位置导航历史（Navigate Back / Forward）的纯状态机与按项目隔离的 Store。
 * @implementation 支持按 projectId 隔离 backStack/forwardStack、50 条上限淘汰、同文件 <= 3 行合并去重、前进/后退防反向污染以及已删除/重命名路径的清理与迁移。
 * @updated 2026-12-23T02:32:00-08:00
 */

export const MAX_NAVIGATION_HISTORY_ENTRIES = 50;
export const SAME_FILE_MERGE_LINE_THRESHOLD = 3;

export interface EditorNavigationEntry {
  readonly path: string;
  readonly line: number;
  readonly column: number;
}

export interface ProjectNavigationHistoryState {
  readonly backStack: readonly EditorNavigationEntry[];
  readonly forwardStack: readonly EditorNavigationEntry[];
}

export interface NavigationStepResult {
  readonly state: ProjectNavigationHistoryState;
  readonly target: EditorNavigationEntry | null;
}

export const EMPTY_NAVIGATION_HISTORY: ProjectNavigationHistoryState = {
  backStack: [],
  forwardStack: [],
};

function normalizePath(raw: string): string {
  return raw.trim().replace(/\\/gu, '/').replace(/^\/+/u, '');
}

export function normalizeNavigationEntry(
  entry: EditorNavigationEntry | null | undefined,
): EditorNavigationEntry | null {
  if (!entry) return null;
  const path = normalizePath(entry.path);
  if (!path) return null;
  const line = Number.isFinite(entry.line) ? Math.max(1, Math.trunc(entry.line)) : 1;
  const column = Number.isFinite(entry.column) ? Math.max(1, Math.trunc(entry.column)) : 1;
  return { path, line, column };
}

export function isSameFileNearby(
  a: EditorNavigationEntry,
  b: EditorNavigationEntry,
  threshold = SAME_FILE_MERGE_LINE_THRESHOLD,
): boolean {
  return a.path === b.path && Math.abs(a.line - b.line) <= threshold;
}

function pushToStack(
  stack: readonly EditorNavigationEntry[],
  entry: EditorNavigationEntry,
): readonly EditorNavigationEntry[] {
  const top = stack[stack.length - 1];
  if (top && isSameFileNearby(top, entry)) {
    if (top.line === entry.line && top.column === entry.column) {
      return stack;
    }
    return [...stack.slice(0, -1), entry];
  }
  const next = [...stack, entry];
  return next.length > MAX_NAVIGATION_HISTORY_ENTRIES
    ? next.slice(next.length - MAX_NAVIGATION_HISTORY_ENTRIES)
    : next;
}

function compactAdjacentEntries(
  stack: readonly EditorNavigationEntry[],
): readonly EditorNavigationEntry[] {
  const result: EditorNavigationEntry[] = [];
  for (const item of stack) {
    const prev = result[result.length - 1];
    if (prev && isSameFileNearby(prev, item)) {
      result[result.length - 1] = item;
    } else {
      result.push(item);
    }
  }
  return result;
}

export function recordNavigationOrigin(
  state: ProjectNavigationHistoryState,
  origin: EditorNavigationEntry | null | undefined,
  target?: EditorNavigationEntry | null,
): ProjectNavigationHistoryState {
  const normalizedOrigin = normalizeNavigationEntry(origin);
  if (!normalizedOrigin) return state;
  const normalizedTarget = normalizeNavigationEntry(target);
  if (normalizedTarget && isSameFileNearby(normalizedOrigin, normalizedTarget)) {
    return state;
  }

  const nextBack = pushToStack(state.backStack, normalizedOrigin);
  if (nextBack === state.backStack && state.forwardStack.length === 0) {
    return state;
  }
  return {
    backStack: nextBack,
    forwardStack: [],
  };
}

export function navigateBack(
  state: ProjectNavigationHistoryState,
  current: EditorNavigationEntry | null | undefined,
): NavigationStepResult {
  if (state.backStack.length === 0) {
    return { state, target: null };
  }
  const target = state.backStack[state.backStack.length - 1] ?? null;
  if (!target) {
    return { state, target: null };
  }
  const nextBack = state.backStack.slice(0, -1);
  const normalizedCurrent = normalizeNavigationEntry(current);
  const nextForward =
    normalizedCurrent && !isSameFileNearby(normalizedCurrent, target)
      ? pushToStack(state.forwardStack, normalizedCurrent)
      : state.forwardStack;
  return {
    state: {
      backStack: nextBack,
      forwardStack: nextForward,
    },
    target,
  };
}

export function navigateForward(
  state: ProjectNavigationHistoryState,
  current: EditorNavigationEntry | null | undefined,
): NavigationStepResult {
  if (state.forwardStack.length === 0) {
    return { state, target: null };
  }
  const target = state.forwardStack[state.forwardStack.length - 1] ?? null;
  if (!target) {
    return { state, target: null };
  }
  const nextForward = state.forwardStack.slice(0, -1);
  const normalizedCurrent = normalizeNavigationEntry(current);
  const nextBack =
    normalizedCurrent && !isSameFileNearby(normalizedCurrent, target)
      ? pushToStack(state.backStack, normalizedCurrent)
      : state.backStack;
  return {
    state: {
      backStack: nextBack,
      forwardStack: nextForward,
    },
    target,
  };
}

export function peekBackTarget(state: ProjectNavigationHistoryState): EditorNavigationEntry | null {
  return state.backStack[state.backStack.length - 1] ?? null;
}

export function peekForwardTarget(
  state: ProjectNavigationHistoryState,
): EditorNavigationEntry | null {
  return state.forwardStack[state.forwardStack.length - 1] ?? null;
}

function matchesPathOrPrefix(candidatePath: string, targetPath: string): boolean {
  const candidate = normalizePath(candidatePath);
  const target = normalizePath(targetPath);
  if (!candidate || !target) return false;
  return candidate === target || candidate.startsWith(`${target}/`);
}

export function pruneNavigationPath(
  state: ProjectNavigationHistoryState,
  deletedPath: string,
): ProjectNavigationHistoryState {
  const norm = normalizePath(deletedPath);
  if (!norm) return state;
  const filteredBack = state.backStack.filter((item) => !matchesPathOrPrefix(item.path, norm));
  const filteredForward = state.forwardStack.filter(
    (item) => !matchesPathOrPrefix(item.path, norm),
  );
  if (
    filteredBack.length === state.backStack.length &&
    filteredForward.length === state.forwardStack.length
  ) {
    return state;
  }
  return {
    backStack: compactAdjacentEntries(filteredBack),
    forwardStack: compactAdjacentEntries(filteredForward),
  };
}

export function remapNavigationPath(
  state: ProjectNavigationHistoryState,
  fromPath: string,
  toPath: string,
): ProjectNavigationHistoryState {
  const normFrom = normalizePath(fromPath);
  const normTo = normalizePath(toPath);
  if (!normFrom || !normTo || normFrom === normTo) return state;

  const prefix = `${normFrom}/`;
  let changed = false;
  const remapEntry = (entry: EditorNavigationEntry): EditorNavigationEntry => {
    const norm = normalizePath(entry.path);
    if (norm === normFrom) {
      changed = true;
      return { ...entry, path: normTo };
    }
    if (norm.startsWith(prefix)) {
      changed = true;
      return { ...entry, path: `${normTo}/${norm.slice(prefix.length)}` };
    }
    return entry;
  };

  const nextBack = state.backStack.map(remapEntry);
  const nextForward = state.forwardStack.map(remapEntry);
  if (!changed) return state;
  return {
    backStack: compactAdjacentEntries(nextBack),
    forwardStack: compactAdjacentEntries(nextForward),
  };
}

/**
 * Drops the top entry on the opposite stack if it matches `originPath`.
 * Used when a Back/Forward navigation skips deleted targets and falls back
 * to the originating file so the current file is not left duplicated on the
 * opposite stack.
 */
export function rollbackNavigationOrigin(
  state: ProjectNavigationHistoryState,
  direction: 'back' | 'forward',
  originPath: string,
): ProjectNavigationHistoryState {
  const normalized = normalizePath(originPath);
  if (!normalized) return state;
  if (direction === 'back') {
    const top = state.forwardStack[state.forwardStack.length - 1];
    if (!top || top.path !== normalized) return state;
    return {
      backStack: state.backStack,
      forwardStack: state.forwardStack.slice(0, -1),
    };
  }
  const top = state.backStack[state.backStack.length - 1];
  if (!top || top.path !== normalized) return state;
  return {
    backStack: state.backStack.slice(0, -1),
    forwardStack: state.forwardStack,
  };
}

export interface EditorNavigationHistoryStore {
  getState(projectId: string | null | undefined): ProjectNavigationHistoryState;
  peekBack(projectId: string | null | undefined): EditorNavigationEntry | null;
  peekForward(projectId: string | null | undefined): EditorNavigationEntry | null;
  recordOrigin(
    projectId: string | null | undefined,
    origin: EditorNavigationEntry | null | undefined,
    target?: EditorNavigationEntry | null,
  ): void;
  goBack(
    projectId: string | null | undefined,
    current: EditorNavigationEntry | null | undefined,
  ): EditorNavigationEntry | null;
  goForward(
    projectId: string | null | undefined,
    current: EditorNavigationEntry | null | undefined,
  ): EditorNavigationEntry | null;
  prunePath(projectId: string | null | undefined, deletedPath: string): void;
  remapPath(projectId: string | null | undefined, fromPath: string, toPath: string): void;
  rollbackOrigin(
    projectId: string | null | undefined,
    direction: 'back' | 'forward',
    originPath: string,
  ): void;
  clear(projectId: string | null | undefined): void;
  isRecordingSuppressed(): boolean;
  runWithoutRecording<T>(fn: () => T): T;
  subscribe(listener: (scope: string, state: ProjectNavigationHistoryState) => void): () => void;
}

function projectScopeKey(projectId: string | null | undefined): string {
  const trimmed = typeof projectId === 'string' ? projectId.trim() : '';
  return trimmed || '__default__';
}

export function createEditorNavigationHistoryStore(): EditorNavigationHistoryStore {
  const statesByProject = new Map<string, ProjectNavigationHistoryState>();
  const listeners = new Set<(scope: string, state: ProjectNavigationHistoryState) => void>();
  let suppressDepth = 0;

  const getState = (projectId: string | null | undefined): ProjectNavigationHistoryState => {
    return statesByProject.get(projectScopeKey(projectId)) ?? EMPTY_NAVIGATION_HISTORY;
  };

  const setState = (
    projectId: string | null | undefined,
    next: ProjectNavigationHistoryState,
  ): void => {
    const scope = projectScopeKey(projectId);
    const prev = statesByProject.get(scope) ?? EMPTY_NAVIGATION_HISTORY;
    if (next === prev) return;
    if (next.backStack.length === 0 && next.forwardStack.length === 0) {
      statesByProject.delete(scope);
    } else {
      statesByProject.set(scope, next);
    }
    for (const listener of listeners) {
      listener(scope, next);
    }
  };

  return {
    getState,
    peekBack: (projectId) => peekBackTarget(getState(projectId)),
    peekForward: (projectId) => peekForwardTarget(getState(projectId)),
    recordOrigin(projectId, origin, target) {
      if (suppressDepth > 0) return;
      const prev = getState(projectId);
      const next = recordNavigationOrigin(prev, origin, target);
      setState(projectId, next);
    },
    goBack(projectId, current) {
      const prev = getState(projectId);
      const result = navigateBack(prev, current);
      if (!result.target) return null;
      setState(projectId, result.state);
      return result.target;
    },
    goForward(projectId, current) {
      const prev = getState(projectId);
      const result = navigateForward(prev, current);
      if (!result.target) return null;
      setState(projectId, result.state);
      return result.target;
    },
    prunePath(projectId, deletedPath) {
      const prev = getState(projectId);
      const next = pruneNavigationPath(prev, deletedPath);
      setState(projectId, next);
    },
    remapPath(projectId, fromPath, toPath) {
      const prev = getState(projectId);
      const next = remapNavigationPath(prev, fromPath, toPath);
      setState(projectId, next);
    },
    rollbackOrigin(projectId, direction, originPath) {
      const prev = getState(projectId);
      const next = rollbackNavigationOrigin(prev, direction, originPath);
      setState(projectId, next);
    },
    clear(projectId) {
      setState(projectId, EMPTY_NAVIGATION_HISTORY);
    },
    isRecordingSuppressed: () => suppressDepth > 0,
    runWithoutRecording<T>(fn: () => T): T {
      suppressDepth += 1;
      try {
        return fn();
      } finally {
        suppressDepth -= 1;
      }
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
