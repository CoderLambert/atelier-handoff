/**
 * @file 在当前项目的工作台通知 Gemini 轮次完成和待核对状态。
 * @implementation 在浏览器面板外订阅项目查询，使用宿主统一 Toast 投递状态变化。
 * @updated 2027-01-01T12:00:00+08:00
 */
import { useEffect, useRef } from 'react';
import type { CloudTurn } from '@shared/desktop/cloud-sessions';
import { hostToastStore } from '@components/ui/toast-store';
import { useUiTranslation } from '@/i18n';
import { useCloudTurnStatus } from '@/use-query/browser/use-cloud-turn-status';

export function CloudTurnNotices({ projectId }: { projectId: string }) {
  const { t } = useUiTranslation('browser');
  const { data } = useCloudTurnStatus(projectId, true);
  const previous = useRef<Map<string, CloudTurn['status']> | null>(null);

  useEffect(() => {
    if (!data) return;
    const last = previous.current;
    previous.current = new Map(data.turns.map((turn) => [turn.turnId, turn.status]));
    if (!last) return;
    for (const { turnId, status, branchName } of data.turns) {
      if (last.get(turnId) === status) continue;
      if (status === 'completed') {
        hostToastStore.show({
          tone: 'success',
          message: t('cloudTurns.noticeCompleted', { label: branchName }),
        });
      } else if (status === 'uncertain' || status === 'paused' || status === 'failed') {
        hostToastStore.show({
          tone: 'warning',
          message: t('cloudTurns.noticeAttention', { label: branchName }),
        });
      }
    }
  }, [data, t]);

  return null;
}
