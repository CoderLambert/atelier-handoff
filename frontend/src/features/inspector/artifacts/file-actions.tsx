/**
 * @file 展示交付物的保存副本与定位操作。
 * @implementation 消息卡片和预览工具栏复用同一组按钮，Web 保留同源下载链接。
 * @updated 2026-12-29T22:40:00-08:00
 */
import { useUiTranslation } from '@/i18n';
import { Download, FolderOpen } from 'lucide-react';
import type { Artifact } from '@shared/types';
import { Button } from '@components/ui/button';
import type { ArtifactFileActionsState } from '@/use-query/artifacts/use-artifact-file-actions';
import { AppTooltip } from '@components/ui/tooltip';

export function ArtifactFileActions({
  artifact,
  actions,
}: {
  artifact: Artifact;
  actions: ArtifactFileActionsState;
}) {
  const { t } = useUiTranslation('inspector');
  return (
    <div
      className="flex shrink-0 flex-wrap items-center gap-1"
      aria-label={t('artifact.fileActions')}
    >
      {actions.desktop ? (
        <>
          <AppTooltip content={actions.pending ? t('artifact.processing') : t('artifact.saveCopy')}>
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              disabled={actions.pending}
              aria-label={t('artifact.saveName', { name: artifact.name })}
              onClick={() => void actions.save()}
            >
              <Download data-icon="inline-start" aria-hidden="true" />
            </Button>
          </AppTooltip>
          {actions.saved ? (
            <AppTooltip content={t('artifact.revealSaved')}>
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                disabled={actions.pending}
                aria-label={t('artifact.revealName', { name: artifact.name })}
                onClick={() => void actions.reveal()}
              >
                <FolderOpen data-icon="inline-start" aria-hidden="true" />
              </Button>
            </AppTooltip>
          ) : null}
        </>
      ) : (
        <AppTooltip content={t('artifact.downloadFile')}>
          <Button
            asChild
            size="icon-sm"
            variant="ghost"
            aria-label={t('artifact.downloadName', { name: artifact.name })}
          >
            <a
              href={`/api/artifacts/${encodeURIComponent(artifact.id)}/download`}
              download={artifact.name}
            >
              <Download data-icon="inline-start" aria-hidden="true" />
            </a>
          </Button>
        </AppTooltip>
      )}
    </div>
  );
}
