/**
 * @file 从设置页向明确的来源会话追加待确认的 Orca 适配任务。
 * @implementation 核对路由来源与会话快照，复用工作台的草稿追加和持久化逻辑；直接打开设置时仅保留复制入口。
 * @updated 2027-01-01T03:16:59+08:00
 */
import { useRouter } from '@tanstack/react-router';
import { Button } from '@components/ui/button';
import { useUiTranslation } from '@/i18n';
import { useSessionSnapshot } from '@/use-query/sessions/use-session-snapshot';
import { useContext } from 'react';
import { settingsDraftContext } from '@/app/workspace/settings-draft-context';
export function SettingsOriginDraftButton({
  task,
  inserted,
  onResult,
}: {
  task: string;
  inserted: boolean;
  onResult: (ok: boolean) => void;
}) {
  const append = useContext(settingsDraftContext);
  const { t } = useUiTranslation('plugins');
  const router = useRouter({ warn: false });
  const origin = router?.state.location.state.workspaceSettingsOrigin;
  const snapshot = useSessionSnapshot(origin?.sessionId);
  const session = snapshot.data?.session;
  if (
    !append ||
    !origin ||
    session?.id !== origin.sessionId ||
    session.projectId !== origin.projectId ||
    session.status === 'archived' ||
    session.creatingFork
  )
    return null;
  return (
    <Button
      type="button"
      size="sm"
      disabled={inserted || snapshot.isFetching || snapshot.isError}
      onClick={() => onResult(append(session, task))}
    >
      {t('market.insert')}
    </Button>
  );
}
