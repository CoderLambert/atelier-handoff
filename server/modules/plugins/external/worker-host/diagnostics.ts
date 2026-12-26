/**
 * @file 外部插件 Worker 诊断指标统计与连续崩溃指数退避熔断器。
 * @implementation 追踪每插件 RPC 吞吐、错误计数、P95 延迟环形缓冲、崩溃次数、熔断冷却窗口与 plugins.worker.status 状态上报。
 * @updated 2026-12-26T00:24:00-08:00
 */
import { AppError } from '#shared/errors.js';
import { computeLatencyPercentile, type PluginWorkerDiagnostics } from '#shared/plugins/index.js';
import type { PluginLifecycleService } from '#server/modules/plugins/types.js';
import {
  workerKey,
  type ActiveWorker,
  type CrashCircuitState,
  type WorkerDiagnosticsAccumulator,
} from './types.js';

const MAX_LATENCY_SAMPLES = 64;
const MAX_DIAGNOSTIC_ERROR_LENGTH = 200;

export interface WorkerDiagnosticsTracker {
  recordRpcDiagnostic(
    pluginId: string,
    durationMs: number,
    finishedAt: number,
    error?: unknown,
  ): void;
  recordUnexpectedCrash(
    key: string,
    pluginId: string,
    projectId: string | null,
    reason: string,
  ): void;
  getCrashState(key: string): CrashCircuitState | undefined;
  deleteCrashState(key: string): void;
  deletePluginCrashStates(pluginId: string): void;
  resetCircuit(pluginId: string, projectId?: string | null): void;
  clearAll(): void;
  getDiagnostics(workers: ReadonlyMap<string, ActiveWorker>): PluginWorkerDiagnostics[];
}

export interface CreateWorkerDiagnosticsTrackerOptions {
  lifecycle: PluginLifecycleService;
  maxConsecutiveCrashes: number;
  baseBackoffMs: number;
  maxBackoffMs: number;
  now: () => number;
  emitWorkerStatus: (payload: Record<string, unknown>) => void;
}

function truncateDiagnosticError(message: string): string {
  const normalized = message.replace(/\s+/g, ' ').trim();
  if (normalized.length <= MAX_DIAGNOSTIC_ERROR_LENGTH) return normalized;
  return `${normalized.slice(0, MAX_DIAGNOSTIC_ERROR_LENGTH - 1)}…`;
}

export function createWorkerDiagnosticsTracker(
  options: CreateWorkerDiagnosticsTrackerOptions,
): WorkerDiagnosticsTracker {
  const { lifecycle, maxConsecutiveCrashes, baseBackoffMs, maxBackoffMs, now, emitWorkerStatus } =
    options;
  const crashStates = new Map<string, CrashCircuitState>();
  const diagnosticsByPlugin = new Map<string, WorkerDiagnosticsAccumulator>();

  function getOrCreateDiagnostics(pluginId: string): WorkerDiagnosticsAccumulator {
    let acc = diagnosticsByPlugin.get(pluginId);
    if (!acc) {
      acc = {
        callCount: 0,
        errorCount: 0,
        latencies: [],
        latencyCursor: 0,
        crashCount: 0,
        crashReasonRecorded: false,
        lastError: null,
        lastCallAt: null,
      };
      diagnosticsByPlugin.set(pluginId, acc);
    }
    return acc;
  }

  return {
    recordRpcDiagnostic(pluginId, durationMs, finishedAt, error) {
      const acc = getOrCreateDiagnostics(pluginId);
      acc.callCount += 1;
      acc.lastCallAt = finishedAt;
      const boundedDuration = Number.isFinite(durationMs) && durationMs >= 0 ? durationMs : 0;
      if (acc.latencies.length < MAX_LATENCY_SAMPLES) {
        acc.latencies.push(boundedDuration);
      } else {
        acc.latencies[acc.latencyCursor] = boundedDuration;
        acc.latencyCursor = (acc.latencyCursor + 1) % MAX_LATENCY_SAMPLES;
      }
      if (error !== undefined) {
        acc.errorCount += 1;
        const isCrashRejection =
          error instanceof AppError &&
          (error.code === 'PLUGIN_WORKER_EXITED' ||
            error.code === 'PLUGIN_WORKER_HEARTBEAT_TIMEOUT');
        if (isCrashRejection && acc.crashReasonRecorded && acc.lastError) {
          // Keep crashReasonRecorded true so all concurrent pending RPCs rejected by the same crash
          // preserve the structured crash reason until a subsequent non-crash RPC settles.
        } else {
          acc.crashReasonRecorded = false;
          const rawMessage = error instanceof Error ? error.message : String(error);
          acc.lastError = truncateDiagnosticError(rawMessage || 'Unknown worker error');
        }
      } else {
        acc.crashReasonRecorded = false;
      }
    },

    recordUnexpectedCrash(key, pluginId, projectId, reason) {
      const acc = getOrCreateDiagnostics(pluginId);
      acc.crashCount += 1;
      acc.crashReasonRecorded = true;
      acc.lastError = truncateDiagnosticError(reason);

      const current = crashStates.get(key) ?? { consecutiveCrashes: 0, cooldownUntil: 0 };
      current.consecutiveCrashes += 1;
      if (current.consecutiveCrashes >= maxConsecutiveCrashes) {
        const exponent = Math.min(10, current.consecutiveCrashes - maxConsecutiveCrashes);
        const backoffMs = Math.min(maxBackoffMs, baseBackoffMs * 2 ** exponent);
        current.cooldownUntil = now() + backoffMs;
        crashStates.set(key, current);
        emitWorkerStatus({
          pluginId,
          projectId,
          status: 'circuit-open',
          reason,
          crashCount: current.consecutiveCrashes,
          retryAfterMs: backoffMs,
        });
      } else {
        crashStates.set(key, current);
        emitWorkerStatus({
          pluginId,
          projectId,
          status: 'crashed',
          reason,
          crashCount: current.consecutiveCrashes,
        });
      }
    },

    getCrashState: (key) => crashStates.get(key),
    deleteCrashState: (key) => {
      crashStates.delete(key);
    },
    deletePluginCrashStates(pluginId) {
      const prefix = `${pluginId}::`;
      for (const key of crashStates.keys()) {
        if (key.startsWith(prefix)) crashStates.delete(key);
      }
    },
    resetCircuit(pluginId, projectId) {
      if (projectId !== undefined) {
        crashStates.delete(workerKey(pluginId, projectId));
        return;
      }
      const prefix = `${pluginId}::`;
      for (const key of [...crashStates.keys()]) {
        if (key.startsWith(prefix)) crashStates.delete(key);
      }
    },
    clearAll() {
      crashStates.clear();
      diagnosticsByPlugin.clear();
    },

    getDiagnostics(workers) {
      const currentTs = now();
      const activeCountByPlugin = new Map<string, number>();
      for (const worker of workers.values()) {
        activeCountByPlugin.set(
          worker.pluginId,
          (activeCountByPlugin.get(worker.pluginId) ?? 0) + 1,
        );
      }
      const crashSummaryByPlugin = new Map<
        string,
        { maxConsecutiveCrashes: number; maxCooldownUntil: number | null }
      >();
      for (const [key, state] of [...crashStates.entries()]) {
        const sepIdx = key.indexOf('::');
        if (sepIdx <= 0) continue;
        const pluginId = key.slice(0, sepIdx);
        if (
          state.cooldownUntil <= currentTs &&
          !lifecycle.getInstalledRecord(pluginId) &&
          !activeCountByPlugin.has(pluginId)
        ) {
          crashStates.delete(key);
          continue;
        }
        const existing = crashSummaryByPlugin.get(pluginId) ?? {
          maxConsecutiveCrashes: 0,
          maxCooldownUntil: null,
        };
        if (state.consecutiveCrashes > existing.maxConsecutiveCrashes) {
          existing.maxConsecutiveCrashes = state.consecutiveCrashes;
        }
        if (state.cooldownUntil > currentTs) {
          existing.maxCooldownUntil =
            existing.maxCooldownUntil === null
              ? state.cooldownUntil
              : Math.max(existing.maxCooldownUntil, state.cooldownUntil);
        }
        crashSummaryByPlugin.set(pluginId, existing);
      }

      // Prune stale diagnostics for uninstalled plugins with no running workers.
      for (const pluginId of [...diagnosticsByPlugin.keys()]) {
        if (!lifecycle.getInstalledRecord(pluginId) && !activeCountByPlugin.has(pluginId)) {
          diagnosticsByPlugin.delete(pluginId);
        }
      }

      const pluginIds = new Set<string>([
        ...diagnosticsByPlugin.keys(),
        ...activeCountByPlugin.keys(),
        ...crashSummaryByPlugin.keys(),
      ]);

      const items: PluginWorkerDiagnostics[] = [];
      for (const pluginId of [...pluginIds].sort()) {
        const acc = diagnosticsByPlugin.get(pluginId);
        const activeCount = activeCountByPlugin.get(pluginId) ?? 0;
        const crashSummary = crashSummaryByPlugin.get(pluginId);
        items.push({
          pluginId,
          running: activeCount > 0,
          activeWorkerCount: activeCount,
          callCount: acc?.callCount ?? 0,
          errorCount: acc?.errorCount ?? 0,
          p95LatencyMs: acc ? computeLatencyPercentile(acc.latencies, 95) : null,
          crashCount: acc?.crashCount ?? 0,
          consecutiveCrashes: crashSummary?.maxConsecutiveCrashes ?? 0,
          circuitOpenUntil: crashSummary?.maxCooldownUntil ?? null,
          lastError: acc?.lastError ?? null,
          lastCallAt: acc?.lastCallAt ?? null,
        });
      }
      return items;
    },
  };
}
