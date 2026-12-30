/**
 * @file 将 Git 看板通知统一接入宿主全局 HostToastStore，消除重复 Toast 浮层容器。
 * @implementation 复用 @components/ui/toast-store（hostToastStore）派发 success/error 通知与 stderr 详情，由工作区根部唯一 HostToastViewport 统一渲染。
 * @updated 2026-12-29T21:53:00-08:00
 */
import { useCallback } from 'react';
import { hostToastStore, type HostToastStore } from '@components/ui/toast-store';

export type GitToastType = 'success' | 'error';

export function pushGitToast(
  message: string,
  type: GitToastType = 'success',
  stderr?: string,
  store: HostToastStore = hostToastStore,
): () => void {
  return store.show({
    message,
    tone: type,
    ...(stderr ? { detail: stderr } : {}),
    sourcePluginId: 'builtin.git',
  });
}

export function useGitToast() {
  const showToast = useCallback(
    (message: string, type: GitToastType = 'success', stderr?: string) => {
      pushGitToast(message, type, stderr);
    },
    [],
  );

  return { showToast };
}
