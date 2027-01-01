/**
 * @file 管理工作台布局的乐观覆盖与服务端持久化同步 Hook。
 * @implementation 保存成功或失败时按请求 ID 释放对应的乐观覆盖，回到 Query 中已确认的布局，保留更新的本地编辑。
 * @updated 2027-01-01T19:40:00+08:00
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
        onSettled: () => {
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
