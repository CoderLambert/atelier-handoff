import { useEffect, useState } from 'react';
import type { AtelierHostSDK } from '@atelier/plugin-sdk';
import type {
  DiscoveredTask,
  TaskRun,
  TaskRunStatus,
  TaskStoreActions,
  TaskStoreState,
} from './types';

const MAX_LOCAL_OUTPUT_CHARS = 42_000;
const MAX_HISTORY_RUNS = 20;
const MAX_PINNED_COMMANDS = 20;

interface DiscoverResponse {
  readonly tasks?: DiscoveredTask[];
}

interface HistoryResponse {
  readonly activeRunId?: string | null;
  readonly runs?: TaskRun[];
}

interface StopResponse {
  readonly stopped?: boolean;
  readonly run?: TaskRun | null;
}

interface TaskStatusPayload {
  readonly runId?: string;
  readonly name?: string;
  readonly command?: string;
  readonly status?: TaskRunStatus;
  readonly exitCode?: number | null;
  readonly startedAt?: string;
  readonly durationMs?: number;
  readonly output?: string;
}

interface TaskOutputPayload {
  readonly runId?: string;
  readonly name?: string;
  readonly command?: string;
  readonly chunk?: string;
}

function scopeKey(projectId: string | null): string {
  return projectId ? `project:${projectId}` : 'global';
}

function toErrorMessage(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  return String(err ?? 'Unknown error');
}

export interface TaskStoreController {
  readonly actions: TaskStoreActions;
  readonly useTaskStore: (projectId: string | null) => TaskStoreState;
  readonly dispose: () => void;
}

export function createTaskStore(sdk: AtelierHostSDK): TaskStoreController {
  const storeListeners = new Set<() => void>();
  const state: TaskStoreState = {
    projectId: null,
    tasks: [],
    discovering: false,
    runs: [],
    activeRunId: null,
    selectedRunId: null,
    pinnedCommands: [],
    error: '',
  };

  let aliveGlobal = true;
  let projectGen = 0;
  let cleanupWorkerEvents: (() => void) | null = null;

  function emitStore(): void {
    for (const fn of storeListeners) fn();
  }

  function upsertRun(
    partial: Partial<TaskRun> & { runId?: string },
    options?: { selectIfNew?: boolean },
  ): void {
    if (!partial?.runId) return;
    const runId = partial.runId;
    const idx = state.runs.findIndex((r) => r.runId === runId);
    if (idx >= 0) {
      const next = [...state.runs];
      next[idx] = { ...next[idx], ...partial, runId };
      state.runs = next;
    } else {
      const entry: TaskRun = {
        runId,
        name: partial.name || partial.command || 'Task',
        command: partial.command || '',
        status: partial.status || 'running',
        exitCode: partial.exitCode ?? null,
        startedAt: partial.startedAt || new Date().toISOString(),
        durationMs: partial.durationMs || 0,
        output: partial.output || '',
      };
      state.runs = [entry, ...state.runs].slice(0, MAX_HISTORY_RUNS);
      if (options?.selectIfNew || !state.selectedRunId) {
        state.selectedRunId = entry.runId;
      }
    }

    if (partial.status === 'running') {
      state.activeRunId = runId;
    } else if (state.activeRunId === runId && partial.status) {
      state.activeRunId = null;
    }
    emitStore();
  }

  function appendRunChunk(
    runId: string,
    chunk: string,
    meta?: { name?: string; command?: string },
  ): void {
    if (!runId || !chunk) return;
    const idx = state.runs.findIndex((r) => r.runId === runId);
    if (idx < 0) {
      upsertRun(
        {
          runId,
          name: meta?.name || meta?.command || 'Task',
          command: meta?.command || '',
          status: 'running',
          output: chunk.slice(-MAX_LOCAL_OUTPUT_CHARS),
        },
        { selectIfNew: true },
      );
      return;
    }
    const current = state.runs[idx];
    let combined = (current.output || '') + chunk;
    if (combined.length > MAX_LOCAL_OUTPUT_CHARS) {
      combined = combined.slice(-MAX_LOCAL_OUTPUT_CHARS);
    }
    const next = [...state.runs];
    next[idx] = { ...current, output: combined };
    state.runs = next;
    emitStore();
  }

  async function refreshTasks(): Promise<void> {
    const gen = projectGen;
    state.discovering = true;
    emitStore();
    try {
      const res = await sdk.worker.call<DiscoverResponse>('tasks.discover', {});
      if (!aliveGlobal || gen !== projectGen) return;
      state.tasks = Array.isArray(res?.tasks) ? res.tasks : [];
      state.error = '';
    } catch (err) {
      if (!aliveGlobal || gen !== projectGen) return;
      state.error = toErrorMessage(err);
    } finally {
      if (aliveGlobal && gen === projectGen) {
        state.discovering = false;
        emitStore();
      }
    }
  }

  async function refreshHistory(): Promise<void> {
    const gen = projectGen;
    try {
      const res = await sdk.worker.call<HistoryResponse>('tasks.history', {
        limit: MAX_HISTORY_RUNS,
      });
      if (!aliveGlobal || gen !== projectGen) return;
      const runs = Array.isArray(res?.runs) ? res.runs : [];
      state.runs = runs;
      state.activeRunId = res?.activeRunId ?? null;
      if (!state.selectedRunId && runs.length > 0) {
        state.selectedRunId = runs[0].runId;
      }
      emitStore();
    } catch {
      // Ignore transient history sync failures.
    }
  }

  async function loadPinnedCommands(projectId: string | null): Promise<void> {
    const gen = projectGen;
    try {
      const item = await sdk.storage.get('pinned-commands', scopeKey(projectId));
      if (!aliveGlobal || gen !== projectGen) return;
      const raw = item?.value;
      const list: DiscoveredTask[] = Array.isArray(raw)
        ? raw.filter(
            (x): x is DiscoveredTask =>
              Boolean(x) &&
              typeof x === 'object' &&
              typeof (x as { command?: unknown }).command === 'string' &&
              (x as { command: string }).command.trim().length > 0,
          )
        : [];
      state.pinnedCommands = list;
      emitStore();
    } catch {
      if (!aliveGlobal || gen !== projectGen) return;
      state.pinnedCommands = [];
      emitStore();
    }
  }

  async function addPinnedCommand(
    projectId: string | null,
    commandText: string,
    labelText?: string,
  ): Promise<void> {
    const command = String(commandText || '').trim();
    if (!command) return;
    const name = String(labelText || command).trim();
    const id = `custom:${command}`;
    const next: DiscoveredTask[] = [
      { id, name, command, source: 'custom', detail: 'Pinned custom command' },
      ...state.pinnedCommands.filter((c) => c.command !== command),
    ].slice(0, MAX_PINNED_COMMANDS);
    state.pinnedCommands = next;
    emitStore();
    try {
      await sdk.storage.put('pinned-commands', next, scopeKey(projectId));
      sdk.ui.toast({ message: `Pinned "${name}"`, tone: 'info', durationMs: 1600 });
    } catch {
      // Ignore transient storage errors.
    }
  }

  async function removePinnedCommand(projectId: string | null, command: string): Promise<void> {
    const next = state.pinnedCommands.filter((c) => c.command !== command);
    state.pinnedCommands = next;
    emitStore();
    try {
      await sdk.storage.put('pinned-commands', next, scopeKey(projectId));
    } catch {
      // Ignore transient storage errors.
    }
  }

  async function runTask(spec: {
    name?: string;
    command: string;
    mode?: 'workbench-terminal' | 'background';
  }): Promise<void> {
    const cleanCmd = String(spec.command || '').trim();
    if (!cleanCmd) return;
    const cleanName = String(spec.name || cleanCmd).trim();
    const gen = projectGen;
    state.error = '';
    emitStore();

    const preferTerminal = spec.mode !== 'background';
    if (preferTerminal && sdk.workbench?.terminal.isAvailable()) {
      const result = await sdk.workbench.terminal.runInTab({
        command: cleanCmd,
        title: cleanName.slice(0, 128),
        reuseByTitle: true,
        clearBeforeRun: true,
        focus: true,
      });
      if (result.ok) {
        sdk.ui.toast({
          message: result.data.reused
            ? `Reused Terminal tab "${cleanName}"`
            : `Running "${cleanName}" in built-in Terminal`,
          tone: 'info',
          durationMs: 1800,
        });
        return;
      }
      if (result.reason === 'limit-reached') {
        sdk.ui.toast({
          message: 'Terminal tab limit reached; close a tab or run in background.',
          tone: 'warning',
          durationMs: 2600,
        });
        return;
      }
      if (result.reason === 'aborted') {
        return;
      }
      // Gracefully fall back to background runner on module-disabled/unavailable/no-active-session.
    }

    try {
      const started = await sdk.worker.call<TaskRun>('tasks.run', {
        name: cleanName,
        command: cleanCmd,
      });
      if (!aliveGlobal || gen !== projectGen) return;
      if (started?.runId) {
        upsertRun(started, { selectIfNew: true });
        state.selectedRunId = started.runId;
        emitStore();

        // Attach WS stream for low-latency streaming when available.
        if (typeof sdk.worker.openStream === 'function') {
          void sdk.worker
            .openStream<string, TaskRun>(
              'stream.runTask',
              { runId: started.runId },
              {
                onChunk: () => {
                  // Output is synchronized via worker.event task.output to avoid duplication.
                },
                onEnd: (finalRun) => {
                  if (!aliveGlobal || gen !== projectGen) return;
                  if (finalRun?.runId) upsertRun(finalRun);
                },
                onError: () => undefined,
              },
            )
            .catch(() => undefined);
        }
      }
    } catch (err) {
      if (!aliveGlobal || gen !== projectGen) return;
      state.error = toErrorMessage(err);
      emitStore();
      sdk.ui.toast({ message: state.error, tone: 'error', durationMs: 2600 });
    }
  }

  async function stopTask(runId?: string): Promise<void> {
    const gen = projectGen;
    try {
      const res = await sdk.worker.call<StopResponse>('tasks.stop', runId ? { runId } : {});
      if (!aliveGlobal || gen !== projectGen) return;
      if (res?.run) upsertRun(res.run);
    } catch (err) {
      if (!aliveGlobal || gen !== projectGen) return;
      sdk.ui.toast({ message: toErrorMessage(err), tone: 'error', durationMs: 2200 });
    }
  }

  function selectRun(runId: string): void {
    state.selectedRunId = runId;
    emitStore();
  }

  function ensureProjectLoaded(projectId: string | null): void {
    const normalized = projectId || null;
    if (state.projectId !== normalized) {
      projectGen += 1;
      state.projectId = normalized;
      state.tasks = [];
      state.runs = [];
      state.activeRunId = null;
      state.selectedRunId = null;
      state.pinnedCommands = [];
      state.error = '';
      emitStore();
      void refreshTasks();
      void refreshHistory();
      void loadPinnedCommands(normalized);
    }
  }

  // Subscribe once to live worker events
  void sdk.worker
    .onEvent((evt) => {
      if (!aliveGlobal || !evt) return;
      if (evt.event === 'task.status') {
        const payload = evt.payload as TaskStatusPayload | undefined;
        if (payload?.runId) {
          upsertRun(payload, { selectIfNew: payload.status === 'running' });
        }
      } else if (evt.event === 'task.output') {
        const payload = evt.payload as TaskOutputPayload | undefined;
        if (payload?.runId) {
          appendRunChunk(payload.runId, String(payload.chunk || ''), {
            name: payload.name,
            command: payload.command,
          });
        }
      }
    })
    .then((unsub) => {
      if (aliveGlobal) cleanupWorkerEvents = unsub;
      else unsub?.();
    })
    .catch(() => undefined);

  function useTaskStore(projectId: string | null): TaskStoreState {
    const [, setTick] = useState(0);

    useEffect(() => {
      const listener = () => setTick((t) => t + 1);
      storeListeners.add(listener);
      ensureProjectLoaded(projectId);
      return () => {
        storeListeners.delete(listener);
      };
    }, [projectId]);

    return state;
  }

  function dispose(): void {
    aliveGlobal = false;
    cleanupWorkerEvents?.();
    cleanupWorkerEvents = null;
    storeListeners.clear();
  }

  return {
    actions: {
      refreshTasks,
      refreshHistory,
      addPinnedCommand,
      removePinnedCommand,
      runTask,
      stopTask,
      selectRun,
    },
    useTaskStore,
    dispose,
  };
}
