/**
 * @file 申请 Tier 2 受信宿主插件的短时单次 WebSocket 升级票据。
 * @implementation 调用 POST /api/plugins/:pluginId/ws-ticket（自动附带 CSRF 与 Desktop Pairing 头），并使用前向兼容的 pluginWsTicketResponseSchema 解码。
 * @updated 2026-12-17T23:28:00+08:00
 */
import { useMutation } from '@tanstack/react-query';
import {
  pluginWsTicketResponseSchema,
  type PluginWsTicketResponse,
} from '@shared/plugins';
import { api } from '@/api/client';

export async function requestPluginWsTicket(
  pluginId: string,
  projectId?: string | null,
): Promise<PluginWsTicketResponse> {
  return api(`/api/plugins/${encodeURIComponent(pluginId)}/ws-ticket`, {
    method: 'POST',
    body: {
      projectId: projectId ?? null,
    },
    schema: pluginWsTicketResponseSchema,
  });
}

export function usePluginWsTicket(pluginId: string) {
  return useMutation({
    mutationFn: ({ projectId }: { projectId?: string | null } = {}) =>
      requestPluginWsTicket(pluginId, projectId),
  });
}
