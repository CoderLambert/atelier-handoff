/**
 * @file 将桌面会话命令的错误码映射为界面文案。
 * @implementation 保留通用错误翻译，对命令特有的结果提供可执行的恢复提示。
 * @updated 2026-11-29T16:34:00+08:00
 */
import { translateError, type useUiTranslation } from '@/i18n';

const messages = {
  AGENT_MODE_DENIED: 'commands.planReadonly',
  AGENT_CHANGED: 'commands.planStale',
  PLAN_STALE: 'commands.planStale',
  PLAN_EXECUTION_UNAVAILABLE: 'commands.unavailable',
  SESSION_COMMAND_UNAVAILABLE: 'commands.unavailable',
  SESSION_COMMAND_BUSY: 'commands.planBlocked',
  SIDE_QUESTION_BUSY: 'commands.sideBusy',
  SIDE_QUESTION_TIMEOUT: 'commands.sideTimeout',
  SIDE_QUESTION_OUTPUT_LIMIT: 'commands.sideOutputLimit',
  SIDE_QUESTION_UNAVAILABLE: 'commands.sideUnavailable',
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
