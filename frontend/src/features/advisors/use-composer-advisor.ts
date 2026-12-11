/**
 * @file 封装输入框专家顾问的状态、目录查询、模式冲突校验与首次信任流。
 * @implementation 复用 useAdvisorCatalog 与本地哈希信任记录，向 Composer 提供统一的状态与回调，控制主输入框复杂度。
 * @updated 2026-12-11T04:43:00-08:00
 */
import { useState } from 'react';
import type { AdvisorCatalogItem } from '@shared/advisors';
import { useAdvisorCatalog } from '@/use-query/advisors/use-advisor-catalog';
import {
  advisorTrustKey,
  isAdvisorNativeConflict,
  readTrustedAdvisorKeys,
  requiresProjectAdvisorTrust,
  saveTrustedAdvisorKey,
} from './advisor-ui-model';

export function useComposerAdvisor({
  projectId,
  workspaceFree,
  archived,
  boundAgent,
  mode,
  advisorId,
  onAdvisorChange,
}: {
  projectId: string;
  workspaceFree: boolean;
  archived: boolean;
  boundAgent: boolean;
  mode: string;
  advisorId: string | undefined;
  onAdvisorChange: (advisorId: string | undefined) => void;
}) {
  const [trustedKeys, setTrustedKeys] = useState<Set<string>>(() => readTrustedAdvisorKeys());
  const [pendingTrust, setPendingTrust] = useState<AdvisorCatalogItem | null>(null);
  const scope = workspaceFree ? ({ workspaceFree: true } as const) : ({ projectId } as const);
  const catalogQuery = useAdvisorCatalog(scope, !archived && !boundAgent);
  const selected =
    !boundAgent && advisorId
      ? catalogQuery.data?.items.find((item) => item.id === advisorId)
      : undefined;
  const nativeConflict = isAdvisorNativeConflict(selected, mode);

  function select(advisor: AdvisorCatalogItem) {
    if (requiresProjectAdvisorTrust(advisor, projectId, trustedKeys)) {
      setPendingTrust(advisor);
      return;
    }
    onAdvisorChange(advisor.id);
  }

  function confirmTrust(advisor: AdvisorCatalogItem) {
    setTrustedKeys(saveTrustedAdvisorKey(advisorTrustKey(projectId, advisor.id, advisor.hash)));
    setPendingTrust(null);
    onAdvisorChange(advisor.id);
  }

  return {
    catalog: catalogQuery.data,
    isPending: catalogQuery.isPending,
    isError: catalogQuery.isError,
    retry: () => {
      void catalogQuery.refetch();
    },
    selected,
    nativeConflict,
    pendingTrust,
    select,
    remove: () => onAdvisorChange(undefined),
    confirmTrust,
    cancelTrust: () => setPendingTrust(null),
  };
}
