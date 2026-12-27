/**
 * @file examples/plugins/task-runner/src/worker/output.ts
 * @implementation Task Runner 终端输出 ANSI 清洗、截断与运行摘要辅助。
 * @updated 2026-12-26
 */

import { MAX_OUTPUT_BYTES, type TaskRun } from './types';

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

/* ── Text & ANSI Utilities ── */

export const ANSI_REGEX =
  // eslint-disable-next-line no-control-regex
  /[\u001b\u009b](?:\[[0-?]*[ -/]*[@-~]|\][^\u0007\u001b]*(?:\u0007|\u001b\\)|[@-Z\\-_])/gu;

export function stripAnsi(raw: unknown): string {
  return String(raw ?? '')
    .replace(ANSI_REGEX, '')
    .replace(/\r\n/gu, '\n')
    .replace(/\r/gu, '\n');
}

export function appendCappedOutput(current: string, chunk: string): string {
  if (!chunk) return current;
  const combined = current + chunk;
  const totalBytes = Buffer.byteLength(combined, 'utf8');
  if (totalBytes <= MAX_OUTPUT_BYTES) return combined;
  const buf = Buffer.from(combined, 'utf8');
  let sliced = buf.subarray(buf.length - MAX_OUTPUT_BYTES).toString('utf8');
  sliced = sliced.replace(/^\uFFFD+/u, '');
  return sliced;
}

export function tailLines(text: unknown, maxLines: unknown = 120): string {
  const limit = Math.max(1, Math.min(1000, Number(maxLines) || 120));
  const normalized = String(text ?? '');
  if (!normalized) return '';
  const lines = normalized.split('\n');
  if (lines.length <= limit) return normalized;
  return lines.slice(-limit).join('\n');
}

export function cloneRun(run: TaskRun): TaskRun {
  return {
    runId: run.runId,
    name: run.name,
    command: run.command,
    status: run.status,
    exitCode: run.exitCode,
    startedAt: run.startedAt,
    durationMs: run.durationMs,
    output: run.output,
  };
}

export function summarizeRun(run: TaskRun) {
  return {
    runId: run.runId,
    name: run.name,
    command: run.command,
    status: run.status,
    exitCode: run.exitCode,
    startedAt: run.startedAt,
    durationMs: run.durationMs,
  };
}

/* ── Task Auto-Discovery ── */
