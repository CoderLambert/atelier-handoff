/**
 * @file 提供定时任务创建与更新时的策略组合校验、脚本超时与路径边界校验及触发令牌哈希工具。
 * @implementation 集中托管无状态与轻量存储校验逻辑，供 schedules/service.ts 调用。
 * @updated 2026-12-29T03:15:00-08:00
 */
import { createHash, timingSafeEqual } from 'node:crypto';
import { AppError } from '#shared/errors.js';
import {
  SCHEDULE_SCRIPT_DEFAULT_TIMEOUT_MS,
  SCHEDULE_SCRIPT_MAX_TIMEOUT_MS,
  SCHEDULE_SCRIPT_MIN_TIMEOUT_MS,
  type ScheduleExecutionPreference,
  type ScheduledTask,
} from '#shared/schedules.js';
import type { ConsumerScopeStore } from '#server/modules/runs/index.js';
import { resolveScriptCwd } from './script-runner.js';
import { requireScheduleTarget } from './target.js';

export function hashTriggerToken(rawToken: string): string {
  return createHash('sha256').update(rawToken, 'utf8').digest('hex');
}

export function safeHashEqual(leftHex: string, rightHex: string): boolean {
  const left = Buffer.from(leftHex, 'hex');
  const right = Buffer.from(rightHex, 'hex');
  return left.length === right.length && timingSafeEqual(left, right);
}

export function validateSchedulePolicyCombination(
  nativeExecution: boolean,
  mode: 'readonly' | 'edit',
  executionPreference: ScheduleExecutionPreference,
  approvalMode: 'automatic' | null,
  maxSearchChargeFen: number,
  agentRevisionId: string | null,
): void {
  if (executionPreference === 'native-v1') {
    if (!nativeExecution) {
      throw new AppError(
        'NATIVE_EXECUTION_UNAVAILABLE',
        '本机项目环境执行仅在已配对的 Linux 桌面端可用。',
        403,
      );
    }
    if (agentRevisionId) {
      throw new AppError('AGENT_MODE_DENIED', '绑定智能体的任务不支持本机项目环境执行。', 403);
    }
    if (mode !== 'edit' || approvalMode !== null || maxSearchChargeFen > 0) {
      throw new AppError(
        'NATIVE_EXECUTION_INVALID',
        '本机项目环境执行需使用修改权限，且不能与全工具自动审批组合。',
        400,
      );
    }
    return;
  }
  if (approvalMode === 'automatic' && mode !== 'edit') {
    throw new AppError(
      'AUTOMATION_MODE_INVALID',
      '全工具自动化需要受控修改（edit）权限模式。',
      400,
    );
  }
  if (maxSearchChargeFen > 0 && approvalMode !== 'automatic') {
    throw new AppError('AUTOMATION_BUDGET_INVALID', '搜索费用上限仅适用于全工具自动化任务。', 400);
  }
}

export function validateScheduleScriptConfig(
  projectRoot: string,
  scriptCwd: string | null,
  timeoutMs: number | null,
  callbackTaskId: string | null,
  selfTaskId?: string,
): number {
  resolveScriptCwd(projectRoot, scriptCwd);
  const effectiveTimeout = timeoutMs ?? SCHEDULE_SCRIPT_DEFAULT_TIMEOUT_MS;
  if (
    effectiveTimeout < SCHEDULE_SCRIPT_MIN_TIMEOUT_MS ||
    effectiveTimeout > SCHEDULE_SCRIPT_MAX_TIMEOUT_MS
  ) {
    throw new AppError(
      'INVALID_INPUT',
      `脚本超时时间需在 ${SCHEDULE_SCRIPT_MIN_TIMEOUT_MS / 1000} 秒到 ${SCHEDULE_SCRIPT_MAX_TIMEOUT_MS / 1000} 秒之间。`,
      400,
    );
  }
  if (callbackTaskId && selfTaskId && callbackTaskId === selfTaskId) {
    throw new AppError('INVALID_INPUT', '脚本任务的回调目标不能指向自身。', 400);
  }
  return effectiveTimeout;
}

export function validateScheduleSlugUnique(
  store: ConsumerScopeStore,
  projectId: string,
  slug: string | null,
  excludeTaskId?: string,
): void {
  if (!slug) return;
  const conflict = store.repos.schedules.findBySlug(projectId, slug);
  if (conflict && conflict.id !== excludeTaskId) {
    throw new AppError(
      'SCHEDULE_SLUG_CONFLICT',
      `当前项目已存在别名为「${slug}」的自动化任务。`,
      409,
    );
  }
}

export function validateScheduleTargetSession(
  store: ConsumerScopeStore,
  projectId: string,
  targetMode: ScheduledTask['targetMode'],
  targetSessionId: string | null,
): string | null {
  if (targetMode === 'new') return null;
  if (targetMode === 'session' && !targetSessionId) {
    throw new AppError('INVALID_INPUT', '指定已有会话模式必须选择目标会话。', 400);
  }
  if (targetSessionId) {
    try {
      requireScheduleTarget(store, projectId, targetSessionId);
    } catch (error) {
      if (error instanceof AppError && error.code === 'RUN_SCOPE_MISMATCH') {
        throw new AppError('INVALID_INPUT', '目标会话不属于当前项目工作区。', 400);
      }
      throw error;
    }
  }
  return targetSessionId;
}
