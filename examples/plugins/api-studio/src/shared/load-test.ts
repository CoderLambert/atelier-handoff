/**
 * @file 提供轻量级本地并发基准/压测的参数钳位与延迟分位数统计纯函数。
 * @implementation 强制限制最大请求数（200）、最大并发度（20）与总时间预算（30s），精确计算 Min/Avg/P50/P90/P95/P99/Max 延迟、RPS 与状态码分布。
 * @updated 2026-12-20T00:22:00-08:00
 */

export const MAX_LOAD_TEST_REQUESTS = 200;
export const MAX_LOAD_TEST_CONCURRENCY = 20;
export const MAX_LOAD_TEST_DURATION_MS = 30_000;

export interface LoadTestConfig {
  totalRequests: number;
  concurrency: number;
  timeoutMs: number;
}

export interface LoadTestSummary {
  url: string;
  method: string;
  totalPlanned: number;
  completed: number;
  concurrency: number;
  successCount: number;
  errorCount: number;
  cancelled: boolean;
  totalDurationMs: number;
  rps: number;
  minMs: number;
  avgMs: number;
  p50Ms: number;
  p90Ms: number;
  p95Ms: number;
  p99Ms: number;
  maxMs: number;
  statusCounts: Record<string, number>;
  sampleErrors: string[];
}

export function clampLoadTestConfig(input?: Partial<LoadTestConfig>): LoadTestConfig {
  const rawTotal =
    typeof input?.totalRequests === 'number' && Number.isFinite(input.totalRequests)
      ? Math.trunc(input.totalRequests)
      : 20;
  const totalRequests = Math.max(1, Math.min(MAX_LOAD_TEST_REQUESTS, rawTotal));

  const rawConc =
    typeof input?.concurrency === 'number' && Number.isFinite(input.concurrency)
      ? Math.trunc(input.concurrency)
      : 5;
  const concurrency = Math.max(
    1,
    Math.min(MAX_LOAD_TEST_CONCURRENCY, Math.min(totalRequests, rawConc)),
  );

  const rawTimeout =
    typeof input?.timeoutMs === 'number' && Number.isFinite(input.timeoutMs)
      ? Math.trunc(input.timeoutMs)
      : 10_000;
  const timeoutMs = Math.max(500, Math.min(MAX_LOAD_TEST_DURATION_MS, rawTimeout));

  return { totalRequests, concurrency, timeoutMs };
}

export function computePercentile(sortedAsc: readonly number[], p: number): number {
  if (sortedAsc.length === 0) return 0;
  const idx = Math.min(
    sortedAsc.length - 1,
    Math.max(0, Math.ceil((p / 100) * sortedAsc.length) - 1),
  );
  return Math.round(sortedAsc[idx] ?? 0);
}

export function computeLatencyStats(params: {
  url: string;
  method: string;
  totalPlanned: number;
  concurrency: number;
  latenciesMs: readonly number[];
  totalDurationMs: number;
  successCount: number;
  errorCount: number;
  cancelled: boolean;
  statusCounts: Record<string, number>;
  sampleErrors: readonly string[];
}): LoadTestSummary {
  const sorted = [...params.latenciesMs].sort((a, b) => a - b);
  const completed = sorted.length;
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  const safeDuration = Math.max(1, Math.round(params.totalDurationMs));
  const rps = Math.round((completed / (safeDuration / 1000)) * 10) / 10;
  const firstMs = sorted[0];
  const lastMs = sorted[completed - 1];

  return {
    url: params.url,
    method: params.method,
    totalPlanned: params.totalPlanned,
    completed,
    concurrency: params.concurrency,
    successCount: params.successCount,
    errorCount: params.errorCount,
    cancelled: params.cancelled,
    totalDurationMs: safeDuration,
    rps,
    minMs: firstMs !== undefined ? Math.round(firstMs) : 0,
    avgMs: completed > 0 ? Math.round(sum / completed) : 0,
    p50Ms: computePercentile(sorted, 50),
    p90Ms: computePercentile(sorted, 90),
    p95Ms: computePercentile(sorted, 95),
    p99Ms: computePercentile(sorted, 99),
    maxMs: lastMs !== undefined ? Math.round(lastMs) : 0,
    statusCounts: { ...params.statusCounts },
    sampleErrors: params.sampleErrors.slice(0, 5),
  };
}
