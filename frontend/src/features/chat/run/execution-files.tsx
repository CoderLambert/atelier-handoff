/**
 * @file 展示本轮审批中记录的文件及会话工作树的差异。
 * @implementation 分别标注记录范围，通过已有 Git 查询和差异视图查看实时改动，通过原审批弹窗查看本轮操作记录。
 * @updated 2027-01-01T02:14:35+08:00
 */
import { Suspense } from 'react';
import { ChevronRight, FileDiff } from 'lucide-react';
import type { Permission } from '@shared/types';
import type { Snapshot } from '@/api/types';
import { Button } from '@components/ui/button';
import { AppTooltip } from '@components/ui/tooltip';
import { WorktreeDiffList } from '@features/git';
import { StatusBadge } from '@features/inspector';
import { useUiTranslation } from '@/i18n';

export default function ExecutionFiles({
  snapshot,
  permissions,
  gitEnabled,
  onPermission,
}: {
  snapshot: Snapshot;
  permissions: readonly Permission[];
  gitEnabled: boolean;
  onPermission: (permission: Permission) => void;
}) {
  const { t } = useUiTranslation('chat');
  const captured = permissions.filter(
    (item): item is Permission & { path: string } =>
      Boolean(item.path) &&
      (item.kind === 'write' || item.kind === 'edit' || item.kind === 'delete'),
  );
  const { project, workspace } = snapshot;
  const treeId =
    gitEnabled && project?.available && (!workspace || workspace.state === 'ready')
      ? (workspace?.id ?? project.id)
      : undefined;
  return (
    <>
      <section>
        <h3>{t('execution.recordedFiles')}</h3>
        {captured.length ? (
          <ul className="session-execution-list">
            {captured.map((item) => (
              <li key={item.id}>
                <AppTooltip content={item.path}>
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    className="session-execution-file"
                    onClick={() => onPermission(item)}
                  >
                    <FileDiff aria-hidden="true" />
                    <span className="session-execution-file-path">{item.path}</span>
                    <StatusBadge status={item.status} />
                    <ChevronRight aria-hidden="true" />
                  </Button>
                </AppTooltip>
              </li>
            ))}
          </ul>
        ) : (
          <p className="session-execution-note">{t('execution.noRecordedFiles')}</p>
        )}
      </section>
      <section className="session-execution-recent">
        <h3>{t('execution.worktree')}</h3>
        <p className="session-execution-note">{t('execution.worktreeScope')}</p>
        {project && treeId ? (
          <Suspense fallback={<p role="status">{t('execution.loadingFiles')}</p>}>
            <WorktreeDiffList key={treeId} projectId={project.id} treeId={treeId} />
          </Suspense>
        ) : (
          <p className="session-execution-note">
            {t(gitEnabled ? 'execution.worktreeUnavailable' : 'execution.gitDisabled')}
          </p>
        )}
      </section>
    </>
  );
}
