/**
 * @file 定义消息通道会话关联查询键。
 * @implementation 按通道定向失效，完整重连时刷新所有显示中的通道。
 * @updated 2026-11-29T12:00:00+08:00
 */
import type { ChannelId } from '@shared/channels/channels';
import { keys } from '@/use-query/workspace/keys';

export const channelKeys = {
  all: ['channel-sessions'] as const,
  sessions: (channel: ChannelId) => ['channel-sessions', channel] as const,
  projectSessionChoices: (projectId: string | null) =>
    [...keys.sessions, 'channel-project-choices', projectId] as const,
};
