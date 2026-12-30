/**
 * @file 将工作区外壳提示统一派发至全局 HostToastStore，替代独立 bottom-right 提示容器。
 * @implementation 纯逻辑适配层（零 React/CSS 依赖），对空白消息静默过滤并沿用 4500ms 展示时长。
 * @updated 2026-12-29T22:02:00-08:00
 */
import {
  hostToastStore,
  type HostToastStore,
  type HostToastTone,
} from '@components/ui/toast-store';

export const WORKSPACE_NOTICE_DURATION_MS = 4500;

export function pushWorkspaceNotice(
  message: string,
  tone: HostToastTone = 'error',
  store: HostToastStore = hostToastStore,
): void {
  const text = message.trim();
  if (!text) return;
  store.show({
    message: text,
    tone,
    durationMs: WORKSPACE_NOTICE_DURATION_MS,
  });
}
