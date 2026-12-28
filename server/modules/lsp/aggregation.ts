/**
 * @file 提供多 LSP 诊断按 serverId 分桶合并、双水位超时补全聚合与位置去重辅助逻辑。
 * @implementation 隔离多路聚合状态与超时熔断细节，支持实时 `oxlint` 诊断自动接管并覆盖 `oxlint-workspace` 全仓扫描桶，保持 LspManager 主文件精简可读且无竞态泄漏。
 * @updated 2026-12-28T14:46:00-08:00
 */
import type {
  LspCompletionList,
  LspCompletionTriggerKind,
  LspDiagnostic,
  LspDiagnosticsEvent,
  LspLocation,
} from '#shared/lsp/index.js';
import { mergeCompletionLists } from './completion.js';
import type { LspBackendClient } from './types.js';

export const OXLINT_LIVE_SERVER_ID = 'oxlint';
export const OXLINT_WORKSPACE_BUCKET_ID = 'oxlint-workspace';

export interface DiagnosticsBucketStore {
  setBucket(
    projectId: string,
    relPath: string,
    serverId: string,
    items: readonly LspDiagnostic[],
  ): LspDiagnosticsEvent;
  replaceServerBuckets(
    projectId: string,
    serverId: string,
    byPath: ReadonlyMap<string, readonly LspDiagnostic[]>,
    skipPaths?: ReadonlySet<string>,
  ): readonly LspDiagnosticsEvent[];
  getPathsForServer(projectId: string, serverId: string): ReadonlySet<string>;
  getLiveOwnedPaths(projectId: string, serverId: string): ReadonlySet<string>;
  releaseLiveOwner(projectId: string, relPath: string, serverId: string): void;
  clearServer(projectId: string, serverId: string): readonly LspDiagnosticsEvent[];
  clearProject(projectId: string): void;
  getMergedForFile(projectId: string, relPath: string): readonly LspDiagnostic[];
  getMergedForProject(projectId: string): readonly LspDiagnostic[];
  clearAll(): void;
}

function buildDiagnosticsEvent(
  projectId: string,
  relPath: string,
  diagnostics: readonly LspDiagnostic[],
): LspDiagnosticsEvent {
  let errorCount = 0;
  let warningCount = 0;
  for (const item of diagnostics) {
    if (item.severity === 'error') errorCount += 1;
    else if (item.severity === 'warning') warningCount += 1;
  }
  return {
    projectId,
    path: relPath,
    errorCount,
    warningCount,
    diagnostics: [...diagnostics],
  };
}

function mergeFileBuckets(
  fileMap: ReadonlyMap<string, readonly LspDiagnostic[]> | undefined,
): LspDiagnostic[] {
  if (!fileMap || fileMap.size === 0) return [];
  const hasLiveOxlint = fileMap.has(OXLINT_LIVE_SERVER_ID);
  const merged: LspDiagnostic[] = [];
  for (const [serverId, list] of fileMap.entries()) {
    if (hasLiveOxlint && serverId === OXLINT_WORKSPACE_BUCKET_ID) {
      continue;
    }
    for (const item of list) {
      merged.push({
        ...item,
        serverId: item.serverId ?? serverId,
        source: item.source ?? serverId,
      });
    }
  }
  return merged;
}

const AST_DRY_RUN_VIRTUAL_PREFIX = '.__atelier_ast_dryrun_';

export function isAstDryRunVirtualPath(relPath: string): boolean {
  return relPath
    .replace(/\\/gu, '/')
    .split('/')
    .some((segment) => segment.startsWith(AST_DRY_RUN_VIRTUAL_PREFIX));
}

export function createDiagnosticsBucketStore(): DiagnosticsBucketStore {
  // projectId -> relPath -> serverId -> LspDiagnostic[]
  const buckets = new Map<string, Map<string, Map<string, readonly LspDiagnostic[]>>>();
  // projectId -> Set<relPath> actively owned by live oxlint LSP (even when fixed to 0 diagnostics)
  const liveOxlintOwnedPaths = new Map<string, Set<string>>();

  const getOrCreateProjectMap = (projectId: string) => {
    let projectMap = buckets.get(projectId);
    if (!projectMap) {
      projectMap = new Map();
      buckets.set(projectId, projectMap);
    }
    return projectMap;
  };

  return {
    setBucket(projectId, relPath, serverId, items) {
      const projectMap = getOrCreateProjectMap(projectId);
      let fileMap = projectMap.get(relPath);
      if (!fileMap) {
        fileMap = new Map();
        projectMap.set(relPath, fileMap);
      }
      // Live oxlint LSP supersedes workspace scan entries for the same file,
      // even when items is empty (user fixed the last issue in an open file).
      if (serverId === OXLINT_LIVE_SERVER_ID) {
        fileMap.delete(OXLINT_WORKSPACE_BUCKET_ID);
        let owned = liveOxlintOwnedPaths.get(projectId);
        if (!owned) {
          owned = new Set();
          liveOxlintOwnedPaths.set(projectId, owned);
        }
        owned.add(relPath);
      }
      if (items.length === 0) {
        fileMap.delete(serverId);
      } else {
        fileMap.set(
          serverId,
          items.map((item) => ({
            ...item,
            serverId: item.serverId ?? serverId,
            source: item.source ?? serverId,
          })),
        );
      }
      const merged = mergeFileBuckets(fileMap);
      if (fileMap.size === 0) {
        projectMap.delete(relPath);
      }
      return buildDiagnosticsEvent(projectId, relPath, merged);
    },

    replaceServerBuckets(projectId, serverId, byPath, skipPaths) {
      const projectMap = getOrCreateProjectMap(projectId);
      const events: LspDiagnosticsEvent[] = [];

      // Clear stale files that previously belonged to this serverId but are absent now.
      for (const [relPath, fileMap] of [...projectMap.entries()]) {
        if (!fileMap.has(serverId)) continue;
        if (skipPaths?.has(relPath) || !byPath.has(relPath)) {
          fileMap.delete(serverId);
          const merged = mergeFileBuckets(fileMap);
          if (fileMap.size === 0) {
            projectMap.delete(relPath);
          }
          events.push(buildDiagnosticsEvent(projectId, relPath, merged));
        }
      }

      // Write fresh entries for each non-skipped path.
      for (const [relPath, items] of byPath.entries()) {
        if (skipPaths?.has(relPath)) continue;
        let fileMap = projectMap.get(relPath);
        if (!fileMap) {
          fileMap = new Map();
          projectMap.set(relPath, fileMap);
        }
        if (serverId === OXLINT_WORKSPACE_BUCKET_ID && fileMap.has(OXLINT_LIVE_SERVER_ID)) {
          continue;
        }
        if (items.length === 0) {
          fileMap.delete(serverId);
        } else {
          fileMap.set(
            serverId,
            items.map((item) => ({
              ...item,
              serverId: item.serverId ?? serverId,
              source: item.source ?? serverId,
            })),
          );
        }
        const merged = mergeFileBuckets(fileMap);
        if (fileMap.size === 0) {
          projectMap.delete(relPath);
        }
        events.push(buildDiagnosticsEvent(projectId, relPath, merged));
      }

      if (projectMap.size === 0) {
        buckets.delete(projectId);
      }
      return events;
    },

    getPathsForServer(projectId, serverId) {
      const projectMap = buckets.get(projectId);
      const paths = new Set<string>();
      if (!projectMap) return paths;
      for (const [relPath, fileMap] of projectMap.entries()) {
        if (fileMap.has(serverId)) {
          paths.add(relPath);
        }
      }
      return paths;
    },

    getLiveOwnedPaths(projectId, serverId) {
      const paths = new Set<string>();
      const projectMap = buckets.get(projectId);
      if (projectMap) {
        for (const [relPath, fileMap] of projectMap.entries()) {
          if (fileMap.has(serverId)) {
            paths.add(relPath);
          }
        }
      }
      if (serverId === OXLINT_LIVE_SERVER_ID) {
        const owned = liveOxlintOwnedPaths.get(projectId);
        if (owned) {
          for (const relPath of owned) {
            paths.add(relPath);
          }
        }
      }
      return paths;
    },

    releaseLiveOwner(projectId, relPath, serverId) {
      if (serverId !== OXLINT_LIVE_SERVER_ID) return;
      const owned = liveOxlintOwnedPaths.get(projectId);
      if (!owned) return;
      owned.delete(relPath);
      if (owned.size === 0) {
        liveOxlintOwnedPaths.delete(projectId);
      }
    },

    clearServer(projectId, serverId) {
      if (serverId === OXLINT_LIVE_SERVER_ID) {
        liveOxlintOwnedPaths.delete(projectId);
      }
      const projectMap = buckets.get(projectId);
      if (!projectMap) return [];
      const events: LspDiagnosticsEvent[] = [];
      for (const [relPath, fileMap] of [...projectMap.entries()]) {
        if (!fileMap.has(serverId)) continue;
        fileMap.delete(serverId);
        const merged = mergeFileBuckets(fileMap);
        if (fileMap.size === 0) {
          projectMap.delete(relPath);
        }
        events.push(buildDiagnosticsEvent(projectId, relPath, merged));
      }
      if (projectMap.size === 0) {
        buckets.delete(projectId);
      }
      return events;
    },

    clearProject(projectId) {
      buckets.delete(projectId);
      liveOxlintOwnedPaths.delete(projectId);
    },

    getMergedForFile(projectId, relPath) {
      return mergeFileBuckets(buckets.get(projectId)?.get(relPath));
    },

    getMergedForProject(projectId) {
      const projectMap = buckets.get(projectId);
      if (!projectMap) return [];
      const all: LspDiagnostic[] = [];
      for (const fileMap of projectMap.values()) {
        all.push(...mergeFileBuckets(fileMap));
      }
      return all;
    },

    clearAll() {
      buckets.clear();
      liveOxlintOwnedPaths.clear();
    },
  };
}

export function dedupeLocations(lists: readonly (readonly LspLocation[])[]): LspLocation[] {
  const seen = new Set<string>();
  const result: LspLocation[] = [];
  for (const list of lists) {
    for (const loc of list) {
      const key = `${loc.path}:${loc.line}:${loc.column}:${loc.endLine}:${loc.endColumn}`;
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(loc);
    }
  }
  return result;
}

export async function runMultiCompletionWithDualTimeout(options: {
  readonly clients: readonly LspBackendClient[];
  readonly relativePath: string;
  readonly line: number;
  readonly column: number;
  readonly triggerKind?: LspCompletionTriggerKind;
  readonly triggerCharacter?: string;
  readonly softTimeoutMs: number;
  readonly hardTimeoutMs: number;
  readonly signal?: AbortSignal;
}): Promise<LspCompletionList> {
  const {
    clients,
    relativePath,
    line,
    column,
    triggerKind,
    triggerCharacter,
    softTimeoutMs,
    hardTimeoutMs,
    signal,
  } = options;
  const eligible = clients.filter((c) => typeof c.getCompletion === 'function');
  if (eligible.length === 0) {
    return { isIncomplete: false, items: [] };
  }
  if (eligible.length === 1) {
    const single = eligible[0];
    if (!single || !single.getCompletion) return { isIncomplete: false, items: [] };
    try {
      return await single.getCompletion(relativePath, line, column, {
        ...(triggerKind !== undefined ? { triggerKind } : {}),
        ...(triggerCharacter !== undefined ? { triggerCharacter } : {}),
        signal,
        timeoutMs: hardTimeoutMs,
      });
    } catch {
      return { isIncomplete: true, items: [] };
    }
  }

  const controllers = eligible.map(() => new AbortController());
  const results: (LspCompletionList | undefined)[] = new Array(eligible.length);
  let remaining = eligible.length;
  let softTimer: ReturnType<typeof setTimeout> | undefined;
  let hardTimer: ReturnType<typeof setTimeout> | undefined;
  let timedOutAny = false;
  let settled = false;

  return new Promise<LspCompletionList>((resolvePromise) => {
    const finish = (timedOut: boolean) => {
      if (settled) return;
      settled = true;
      if (timedOut) timedOutAny = true;
      if (softTimer) clearTimeout(softTimer);
      if (hardTimer) clearTimeout(hardTimer);
      signal?.removeEventListener('abort', onExternalAbort);
      for (const ctrl of controllers) {
        if (!ctrl.signal.aborted) ctrl.abort();
      }
      const completed = results.filter((r): r is LspCompletionList => r !== undefined);
      resolvePromise(mergeCompletionLists(completed, timedOutAny));
    };

    const onExternalAbort = () => finish(true);
    if (signal?.aborted) {
      finish(true);
      return;
    }
    signal?.addEventListener('abort', onExternalAbort, { once: true });

    hardTimer = setTimeout(() => finish(true), hardTimeoutMs);
    hardTimer.unref?.();

    eligible.forEach((client, index) => {
      const ctrl = controllers[index];
      const getCompletion = client.getCompletion;
      if (!ctrl || !getCompletion) {
        remaining -= 1;
        if (remaining === 0) finish(false);
        return;
      }
      void getCompletion
        .call(client, relativePath, line, column, {
          ...(triggerKind !== undefined ? { triggerKind } : {}),
          ...(triggerCharacter !== undefined ? { triggerCharacter } : {}),
          signal: ctrl.signal,
          timeoutMs: hardTimeoutMs,
        })
        .then(
          (list) => {
            if (settled) return;
            results[index] = list;
            remaining -= 1;
            if (remaining === 0) {
              finish(false);
              return;
            }
            if (list.items.length > 0 && !softTimer) {
              softTimer = setTimeout(() => finish(true), softTimeoutMs);
              softTimer.unref?.();
            }
          },
          () => {
            if (settled) return;
            remaining -= 1;
            if (remaining === 0) finish(false);
          },
        );
    });
  });
}
