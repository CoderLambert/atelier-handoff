/**
 * @file 渲染工作区无活跃会话时的错误重试、加载占位与首页绑定项目引导视图。
 * @implementation 保持与主工作区共享国际化词条和语义组件，从 workspace.tsx 拆出独立空态视图以控制主壳体复杂度。
 * @updated 2026-12-20T19:42:00-08:00
 */
import type { ReactNode } from 'react';
import { FileDiff, FolderOpen } from 'lucide-react';
import { Button } from '@components/ui/button';
import { translateError, useUiTranslation } from '@/i18n';

export interface WorkspaceEmptyFallbackProps {
  readonly isError: boolean;
  readonly error: unknown;
  readonly isLoading: boolean;
  readonly loading: ReactNode;
  readonly onRetry: () => void;
  readonly onBindProject: () => void;
}

export function WorkspaceEmptyFallback({
  isError,
  error,
  isLoading,
  loading,
  onRetry,
  onBindProject,
}: WorkspaceEmptyFallbackProps) {
  const { t } = useUiTranslation('workbench');

  if (isError) {
    return (
      <div role="alert" className="empty-text">
        <p>{translateError(error, t('session.loadFailed'))}</p>
        <Button variant="secondary" onClick={onRetry}>
          {t('retry')}
        </Button>
      </div>
    );
  }
  if (isLoading) {
    return <>{loading}</>;
  }
  return (
    <div className="workspace-welcome">
      <span className="workspace-welcome-icon" aria-hidden="true">
        <FolderOpen />
      </span>
      <h1>{t('home.title')}</h1>
      <p>{t('home.description')}</p>
      <Button onClick={onBindProject}>{t('home.bindProject')}</Button>
    </div>
  );
}

export function WorkspaceErrorBanner({
  error,
  onRetry,
}: {
  readonly error: unknown;
  readonly onRetry: () => void;
}) {
  const { t } = useUiTranslation('workbench');
  return (
    <div className="px-5 py-4" role="alert">
      <p>{translateError(error, t('connection.failed'))}</p>
      <Button variant="secondary" onClick={onRetry}>
        {t('retry')}
      </Button>
    </div>
  );
}

export function SessionChangesTrigger({
  pendingPermissions,
  changesLabel,
  onOpenDetails,
}: {
  readonly pendingPermissions: number;
  readonly changesLabel: string;
  readonly onOpenDetails: () => void;
}) {
  const { t } = useUiTranslation('workbench');
  return (
    <div className="flex shrink-0 items-center py-2">
      <Button
        variant="ghost"
        size="sm"
        className="session-changes-button"
        data-pending={pendingPermissions > 0 || undefined}
        aria-label={t('changes.title')}
        aria-description={pendingPermissions ? changesLabel : undefined}
        aria-haspopup="dialog"
        onClick={onOpenDetails}
      >
        <FileDiff data-icon="inline-start" aria-hidden="true" />
        {changesLabel}
      </Button>
    </div>
  );
}
