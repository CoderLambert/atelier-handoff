/**
 * @file 管理工作台布局的乐观覆盖与服务端持久化同步 Hook。
 * @implementation 协调 useWorkspaceLayout、useUpdateWorkspaceLayout 与本地 pendingLayoutRef，确保快速拖拽与折叠切换不闪烁。
 * @updated 2026-12-03T23:55:00-06:00
 */
import { useCallback, useRef, useState } from 'react';
import type { WorkspaceLayout } from '@shared/workspace/workspace-layout';
import { translateError, useUiTranslation } from '@/i18n';
import { useUpdateWorkspaceLayout } from '@/use-query/settings/use-update-workspace-layout';
import { useWorkspaceLayout } from '@/use-query/settings/use-workspace-layout';
import {
  applyLayoutOverride,
  releaseLayoutOverride,
  resolveWorkspaceLayout,
  type PendingLayoutOverride,
} from './state';

export function useWorkspaceLayoutSync(onErrorNotice: (message: string) => void) {
  const { t } = useUiTranslation('workbench');
  const layoutQuery = useWorkspaceLayout();
  const updateLayout = useUpdateWorkspaceLayout();
  const { mutate: updateLayoutMutate } = updateLayout;
  const [pendingLayout, setPendingLayout] = useState<PendingLayoutOverride>();
  const pendingLayoutRef = useRef<PendingLayoutOverride | undefined>(undefined);
  const layout = resolveWorkspaceLayout(pendingLayout, layoutQuery.data);

  const changeLayout = useCallback(
    (next: WorkspaceLayout) => {
      const override = applyLayoutOverride(pendingLayoutRef.current, next);
      pendingLayoutRef.current = override;
      setPendingLayout(override);
      updateLayoutMutate(next, {
        onSuccess: () => {
          const released = releaseLayoutOverride(pendingLayoutRef.current, override.requestId);
          pendingLayoutRef.current = released;
          setPendingLayout(released);
        },
        onError: (error) => onErrorNotice(translateError(error, t('layout.saveFailed'))),
      });
    },
    [onErrorNotice, t, updateLayoutMutate],
  );

  return { layout, changeLayout, updateLayout };
}
