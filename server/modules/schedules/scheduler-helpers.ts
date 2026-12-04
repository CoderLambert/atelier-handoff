/**
 * @file 提供定时任务调度器的纯辅助函数、通知/回调策略判定与下一次触发时间推进计算。
 * @implementation 封装幂等 UUID 生成、提示词拼接、脚本回调摘要构造、空脚本运行字段及任务周期推进计算，保持零 IO 与无副作用。
 * @updated 2026-12-04T15:00:00+08:00
 */
import { createHash } from 'node:crypto';
import type {
  ScheduleCallbackCondition,
  ScheduledTask,
  ScheduleNotifyPolicy,
} from '../../../shared/schedules.js';
import { nextScheduleRevision } from './revision.js';
import { computeNextRunAt } from './timing.js';
import { MAX_TIMER_DELAY_MS } from './types.js';

export function shouldNotifyScheduledRun(
  policy: ScheduleNotifyPolicy,
  succeeded: boolean,
  assistantText?: string,
  outputChanged?: boolean | null,
): boolean {
  switch (policy) {
    case 'never':
      return false;
    case 'always':
      return true;
    case 'on_error':
      return !succeeded;
    case 'on_attention':
      return !succeeded || /(?:^|\n)ATTENTION:/m.test(assistantText ?? '');
    case 'on_change':
      return !succeeded || outputChanged === true;
  }
}

export function shouldTriggerScriptCallback(
  condition: ScheduleCallbackCondition | null,
  succeeded: boolean,
  combinedOutput: string,
  outputChanged: boolean | null,
): boolean {
  if (!condition) return false;
  switch (condition) {
    case 'always':
      return true;
    case 'on_error':
      return !succeeded;
    case 'on_change':
      return !succeeded || outputChanged === true;
    case 'on_attention':
      return !succeeded || /(?:^|\n)ATTENTION:/m.test(combinedOutput);
  }
}

export function deterministicUuid(seed: string): string {
  const bytes = createHash('sha256').update(seed).digest().subarray(0, 16);
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

export function composeEffectivePrompt(basePrompt: string, input?: string): string {
  const trimmed = input?.trim();
  if (!trimmed) return basePrompt;
  return `${basePrompt}\n\n---\n本次触发补充上下文：\n${trimmed}`;
}

export function buildScriptCallbackInput(
  task: ScheduledTask,
  result: {
    succeeded: boolean;
    exitCode: number | null;
    durationMs: number;
    outputChanged: boolean | null;
    stdout: string;
    stderr: string;
    error: string | null;
  },
): string {
  const lines = [
    `上游脚本任务「${task.title}」执行${result.succeeded ? '完成' : '失败'}。`,
    `退出码：${result.exitCode ?? 'unknown'}，耗时：${result.durationMs}ms${
      result.outputChanged !== null ? `，输出变化：${result.outputChanged ? '是' : '否'}` : ''
    }`,
  ];
  if (result.error) lines.push(`错误信息：${result.error}`);
  if (result.stderr.trim()) {
    lines.push('', 'stderr:', result.stderr.trim().slice(0, 2500));
  }
  if (result.stdout.trim()) {
    lines.push('', 'stdout:', result.stdout.trim().slice(0, 3500));
  }
  return lines.join('\n').slice(0, 7500);
}

export function emptyScriptRunFields() {
  return {
    exitCode: null,
    durationMs: null,
    stdout: null,
    stderr: null,
    outputTruncated: false,
    outputHash: null,
    outputChanged: null,
  };
}

export function computeNextTimerDelayMs(
  nextRunAt: string | null | undefined,
  nowMs: number,
  maxTimerMs: number,
): number {
  if (!nextRunAt) return maxTimerMs;
  const dueMs = new Date(nextRunAt).getTime();
  return Math.max(0, Math.min(dueMs - nowMs, maxTimerMs, MAX_TIMER_DELAY_MS));
}

export function advanceTaskAfterOccurrence(
  task: ScheduledTask,
  nowDate: Date,
  triggered: boolean,
): ScheduledTask {
  const nowIso = nowDate.toISOString();
  const updatedAt = nextScheduleRevision(task.updatedAt, nowDate);
  if (task.timing.kind === 'manual') {
    return {
      ...task,
      nextRunAt: null,
      lastRunAt: triggered ? nowIso : task.lastRunAt,
      updatedAt,
    };
  }
  const nextRunAt =
    task.timing.kind === 'once'
      ? null
      : computeNextRunAt(task.timing, task.timeZone, nowDate, {
          lastRunAt: triggered ? nowIso : task.lastRunAt,
        });
  const nextStatus = task.timing.kind === 'once' || !nextRunAt ? 'ended' : task.status;
  return {
    ...task,
    status: nextStatus,
    nextRunAt,
    lastRunAt: triggered ? nowIso : task.lastRunAt,
    updatedAt,
  };
}

export function formatScheduleSessionTitle(task: ScheduledTask, nowDate: Date): string {
  if (task.targetMode !== 'new') return task.title;
  const stamp = new Intl.DateTimeFormat('sv-SE', {
    timeZone: task.timeZone,
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(nowDate);
  return `${task.title} · ${stamp}`;
}
