/**
 * @file 查询和更新桌面 Vimium 安装偏好。
 * @implementation 只在浏览器设置打开时查询；全局变更让所有项目的缓存失效。
 * @updated 2026-11-29T12:00:00+08:00
 */
import { skipToken, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { DesktopBrowserExtensionRequest } from '@shared/desktop-browser-extension';

const settingsKey = ['desktop-browser-vimium'] as const;

export function useVimiumSettings(projectId: string) {
  const bridge = window.atelierBrowserExtensions;
  const queryClient = useQueryClient();
  const queryKey = [...settingsKey, projectId] as const;
  const settings = useQuery({
    queryKey,
    queryFn: bridge ? () => bridge.vimium({ action: 'get', projectId }) : skipToken,
    retry: false,
  });
  const update = useMutation({
    mutationFn: async (request: Exclude<DesktopBrowserExtensionRequest, { action: 'get' }>) => {
      if (!bridge) throw new Error('Desktop Vimium settings are unavailable.');
      return bridge.vimium(request);
    },
    onSuccess(data) {
      queryClient.setQueryData(queryKey, data);
      void queryClient.invalidateQueries({ queryKey: settingsKey });
    },
  });
  return { settings, update };
}
