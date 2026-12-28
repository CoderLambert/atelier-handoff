/**
 * @file 定义外部插件运行态只读观测指标契约（后端 Worker RPC/P95/崩溃统计与前端加载器激活耗时）及百分位计算工具。
 * @implementation 使用 Zod 校验跨端只读诊断载荷并提供无状态 P95 延迟计算，供 Worker 宿主、HTTP 诊断路由、受信加载器与插件设置页共享。
 * @updated 2026-12-21T05:06:00-08:00
 */
import { z } from 'zod';

export const pluginWorkerDiagnosticsSchema = z.object({
  pluginId: z.string().min(1),
  running: z.boolean(),
  activeWorkerCount: z.number().int().nonnegative(),
  callCount: z.number().int().nonnegative(),
  errorCount: z.number().int().nonnegative(),
  p95LatencyMs: z.number().nonnegative().nullable(),
  crashCount: z.number().int().nonnegative(),
  consecutiveCrashes: z.number().int().nonnegative(),
  circuitOpenUntil: z.number().int().nonnegative().nullable(),
  lastError: z.string().nullable(),
  lastCallAt: z.number().int().nonnegative().nullable(),
});

export type PluginWorkerDiagnostics = z.infer<typeof pluginWorkerDiagnosticsSchema>;

export const pluginDiagnosticsResponseSchema = z.looseObject({
  generatedAt: z.number().int().nonnegative(),
  workers: z.array(pluginWorkerDiagnosticsSchema).default([]),
});

export type PluginDiagnosticsResponse = z.infer<typeof pluginDiagnosticsResponseSchema>;

export type PluginClientLifecycleState =
  | 'active'
  | 'deferred'
  | 'incompatible'
  | 'failed'
  | 'inactive';

export type PluginClientInactiveReason =
  | 'policy-disabled'
  | 'unapproved-digest'
  | 'missing-ui-bundle'
  | 'disabled-in-project'
  | 'disabled'
  | 'not-synced'
  | 'loading';

export interface PluginClientDiagnostics {
  readonly pluginId: string;
  readonly state: PluginClientLifecycleState;
  readonly coldActivationMs: number | null;
  readonly activationCount: number;
  readonly lastError: string | null;
  readonly incompatibleReason: string | null;
  readonly inactiveReason?: PluginClientInactiveReason | null;
}

/**
 * Computes nearest-rank percentile (e.g., 95 for P95) over finite non-negative numbers.
 * Returns null when no valid samples exist; otherwise rounds to 1 decimal place.
 */
export function computeLatencyPercentile(
  samples: readonly number[],
  percentile: number,
): number | null {
  const valid = samples.filter((value) => Number.isFinite(value) && value >= 0);
  if (valid.length === 0) return null;
  const clamped = Math.min(100, Math.max(0, percentile));
  valid.sort((a, b) => a - b);
  if (clamped === 0) {
    const first = valid[0];
    return first === undefined ? null : Math.round(first * 10) / 10;
  }
  const rank = Math.ceil((clamped / 100) * valid.length);
  const index = Math.min(valid.length - 1, Math.max(0, rank - 1));
  const selected = valid[index];
  return selected === undefined ? null : Math.round(selected * 10) / 10;
}
