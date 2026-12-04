/**
 * @file 将桌面会话命令（/plan、/compact）的错误码映射为界面文案。
 * @implementation 保留通用错误翻译，对规划与上下文压缩特有的错误码提供可执行的恢复提示。
 * @updated 2026-12-05T01:40:00+08:00
 */
import { translateError, type useUiTranslation } from '@/i18n';

const messages = {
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
