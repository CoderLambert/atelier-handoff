/**
 * @file 将消息通道运行时错误转换为桌面语言。
 * @implementation 保留 HTTP 错误码，分别呈现路由变更、配对失效、资源限制和关联会话繁忙。
 * @updated 2026-11-29T02:52:00+08:00
 */
import type { desktop } from '../../shared/i18n/catalogs/desktop.js';

type ChannelSessionMessageKey = Extract<keyof typeof desktop, `host.channels.session${string}`>;
export type ChannelSessionTranslation = (
  key: ChannelSessionMessageKey,
  values?: Record<string, string>,
) => string;

const messages: Partial<Record<string, ChannelSessionMessageKey>> = {
  CHANNEL_BINDING_CHANGED: 'host.channels.sessionBindingChanged',
  CHANNEL_ROUTE_CHANGED: 'host.channels.sessionChanged',
  CHANNEL_SESSION_UNAVAILABLE: 'host.channels.sessionUnavailable',
  CHANNEL_NEW_SCOPE: 'host.channels.sessionNewScope',
  CHANNEL_SESSION_BUSY: 'host.channels.sessionBusy',
  CHANNEL_PRIVATE_REQUIRED: 'host.channels.sessionPrivateRequired',
  NATIVE_EXECUTION_UNAVAILABLE: 'host.channels.sessionNativeUnavailable',
  AGENT_MODE_DENIED: 'host.channels.sessionAgentModeDenied',
  PROJECT_UNAVAILABLE: 'host.channels.sessionUnavailable',
};

export class ChannelRuntimeError extends Error {
  constructor(
    message: string,
    readonly code: string | undefined,
  ) {
    super(message);
  }
}

export function describeChannelError(
  error: unknown,
  translate?: ChannelSessionTranslation,
): string {
  const key = error instanceof ChannelRuntimeError && error.code ? messages[error.code] : undefined;
  if (key && translate) return translate(key);
  return error instanceof Error
    ? error.message
    : (translate?.('host.channels.sessionUnavailable') ?? 'Channel session unavailable.');
}
