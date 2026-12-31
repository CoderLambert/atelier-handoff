/**
 * @file 将桌面会话命令（/plan、/compact）的错误码映射为界面文案。
 * @implementation 为新会话记忆选择、规划和上下文压缩提供可执行的恢复提示。
 * @updated 2027-01-01T01:07:00+08:00
 */
import { translateError, type useUiTranslation } from '@/i18n';

const messages = {
  MEMORY_START_UNAVAILABLE: 'composer.memoryUnavailable',
  MEMORY_START_CONFLICT: 'composer.memoryStartConflict',
  AGENT_MODE_DENIED: 'commands.planReadonly',
  AGENT_CHANGED: 'commands.planStale',
  COMPACT_UNAVAILABLE: 'commands.compactUnavailable',
  PLAN_STALE: 'commands.planStale',
  PLAN_MODE_CHANGED: 'commands.modeChanged',
  PLAN_TEXT_ONLY: 'commands.planTextOnly',
  PLAN_EXECUTION_UNAVAILABLE: 'commands.unavailable',
  SESSION_COMMAND_UNAVAILABLE: 'commands.unavailable',
  SESSION_COMMAND_BUSY: 'commands.planBlocked',
} as const;

export function commandError(
  cause: unknown,
  fallback: string,
  t: ReturnType<typeof useUiTranslation<'chat'>>['t'],
) {
  const code = cause && typeof cause === 'object' && 'code' in cause ? cause.code : undefined;
  return typeof code === 'string' && Object.hasOwn(messages, code)
    ? t(messages[code as keyof typeof messages])
    : translateError(cause, fallback);
}
