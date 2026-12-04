/**
 * @file 更新已配对聊天的活动会话关联。
 * @implementation 通过可信桌面桥发送显式选择，保存成功后刷新当前通道的关联查询。
 * @updated 2026-11-29T12:00:00+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ChannelSessionTarget, DesktopChannelsBridge } from '@shared/channels/channels';
import { channelKeys } from './keys';

export function useSetChannelSession(bridge: DesktopChannelsBridge) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: ChannelSessionTarget) => bridge.setSession(input),
    onSuccess: (_route, { channel }) =>
      client.invalidateQueries({ queryKey: channelKeys.sessions(channel) }),
  });
}
