/**
 * @file 查询和更新桌面 Vimium 安装偏好。
 * @implementation 通过 desktop-rpc 浏览器扩展适配器读写配置；全局变更让所有项目的缓存失效。
 * @updated 2026-12-03T22:32:00-06:00
 */
import { skipToken, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { DesktopBrowserExtensionRequest } from '@shared/desktop/browser-extension';
import {
  desktopBrowserExtensionsClient,
  isDesktopBrowserExtensionsAvailable,
} from '@/desktop-rpc/browser-extensions';

const settingsKey = ['desktop-browser-vimium'] as const;

export function useVimiumSettings(projectId: string) {
  const available = isDesktopBrowserExtensionsAvailable();
  const queryClient = useQueryClient();
  const queryKey = [...settingsKey, projectId] as const;
  const settings = useQuery({
    queryKey,
    queryFn: available
      ? async () => {
          const state = await desktopBrowserExtensionsClient.vimium({
            action: 'get',
            projectId,
          });
          if (!state) throw new Error('Desktop Vimium settings are unavailable.');
          return state;
        }
      : skipToken,
    retry: false,
  });
  const update = useMutation({
    mutationFn: async (request: Exclude<DesktopBrowserExtensionRequest, { action: 'get' }>) => {
      const state = await desktopBrowserExtensionsClient.vimium(request);
      if (!state) throw new Error('Desktop Vimium settings are unavailable.');
      return state;
    },
    onSuccess(data) {
      queryClient.setQueryData(queryKey, data);
      void queryClient.invalidateQueries({ queryKey: settingsKey });
    },
  });
  return { settings, update };
}
