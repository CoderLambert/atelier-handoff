/**
 * @file 聚合工作区主栏底部的插件扩展宿主（多标签 Surface、底部抽屉槽位、状态栏槽位与共享 Toast 浮层）。
 * @implementation 全部采用按需订阅与懒加载包装，无活跃插件贡献或通知时零额外渲染与 chunk 加载开销，同时守住 workspace.tsx 行数预算。
 * @updated 2026-12-17T14:42:00+08:00
 */
import { lazy, Suspense, useSyncExternalStore } from 'react';
import { hostToastStore } from '@components/ui/toast';
import { useUiTranslation } from '@/i18n';
import { LazyPluginSlotHost } from './lazy-plugin-slot-host';
import { LazyPluginSurfaceHost } from '../surfaces/lazy-plugin-surface-host';

const HostToastViewport = lazy(() =>
  import('@components/ui/toast').then((mod) => ({ default: mod.HostToastViewport })),
);

function LazyHostToastViewport() {
  const { t } = useUiTranslation('plugins');
  const hasToasts = useSyncExternalStore(
    hostToastStore.subscribe,
    () => hostToastStore.getSnapshot().length > 0,
    () => false,
  );
  if (!hasToasts) return null;
  return (
    <Suspense fallback={null}>
      <HostToastViewport
        closeLabel={t('toast.close')}
        viewDetailsLabel={t('toast.viewDetails')}
        detailsTitle={t('toast.detailsTitle')}
      />
    </Suspense>
  );
}

export interface WorkspacePluginChromeProps {
  readonly projectId: string | null;
}

export function WorkspacePluginChrome({ projectId }: WorkspacePluginChromeProps) {
  return (
    <>
      <LazyPluginSurfaceHost projectId={projectId} />
      <LazyPluginSlotHost slotId="bottom-drawer" projectId={projectId} />
      <LazyPluginSlotHost slotId="status-bar" projectId={projectId} />
      <LazyHostToastViewport />
    </>
  );
}
