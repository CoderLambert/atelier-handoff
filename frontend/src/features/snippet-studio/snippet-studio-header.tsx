/**
 * @file 代码片段工作台顶部标题栏，展示当前激活片段包面包屑、来源层徽章与主操作按钮（导出、删除、保存）。
 * @implementation 显式使用 flex 与 mb-0 覆盖 .react-dialog-header 默认 grid 与下边距，所有按钮禁止换行以防窄屏折行。
 * @updated 2026-12-30T19:40:00+08:00
 */
import { Braces, Download, Save, Sparkles, Trash2 } from 'lucide-react';
import type { SnippetPackSourceLayer } from '@shared/editor-extensions';
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import { DialogDescription, DialogHeader, DialogTitle } from '@components/ui/dialog';
import { AppTooltip } from '@components/ui/tooltip';
import { useUiTranslation } from '@/i18n';

interface SnippetStudioHeaderProps {
  packName?: string;
  activeLayerBadge: SnippetPackSourceLayer | null;
  canExport: boolean;
  canDelete: boolean;
  canSave: boolean;
  isDeleting: boolean;
  isSaving: boolean;
  onAskAi?: () => void;
  onExportVscode: () => void;
  onDeletePack: () => void;
  onSave: () => void;
}

export function SnippetStudioHeader({
  packName,
  activeLayerBadge,
  canExport,
  canDelete,
  canSave,
  isDeleting,
  isSaving,
  onAskAi,
  onExportVscode,
  onDeletePack,
  onSave,
}: SnippetStudioHeaderProps) {
  const { t } = useUiTranslation('workbench');

  return (
    <DialogHeader className="mb-0 flex shrink-0 flex-row items-center justify-between gap-4 border-b border-border bg-card px-4 py-2.5 pr-12">
      <div className="flex min-w-0 items-center gap-2.5">
        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-border bg-muted/40 text-foreground">
          <Braces className="h-3.5 w-3.5" aria-hidden="true" />
        </div>
        <div className="flex min-w-0 flex-col">
          <div className="flex min-w-0 items-center gap-2">
            <DialogTitle className="shrink-0 whitespace-nowrap text-sm font-semibold leading-none">
              {t('snippetStudio.title')}
            </DialogTitle>
            {packName ? (
              <>
                <span className="text-xs text-muted-foreground/60" aria-hidden="true">
                  /
                </span>
                <span className="truncate text-xs font-medium text-foreground">{packName}</span>
                {activeLayerBadge ? (
                  <Badge
                    variant="outline"
                    className="shrink-0 whitespace-nowrap px-1.5 py-0 text-xs font-normal"
                  >
                    {t(`snippetStudio.layer.${activeLayerBadge}`)}
                  </Badge>
                ) : null}
              </>
            ) : null}
          </div>
          <DialogDescription className="sr-only">
            {t('snippetStudio.description')}
          </DialogDescription>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        {onAskAi ? (
          <AppTooltip content={t('snippetStudio.askAiTooltip')}>
            <Button
              type="button"
              size="xs"
              variant="outline"
              className="whitespace-nowrap"
              onClick={onAskAi}
            >
              <Sparkles className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
              {t('snippetStudio.askAi')}
            </Button>
          </AppTooltip>
        ) : null}
        {canExport ? (
          <AppTooltip content={t('snippetStudio.exportVscode')}>
            <Button
              type="button"
              size="xs"
              variant="outline"
              className="whitespace-nowrap"
              onClick={onExportVscode}
            >
              <Download className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
              {t('snippetStudio.exportVscode')}
            </Button>
          </AppTooltip>
        ) : null}
        {canDelete ? (
          <Button
            type="button"
            size="xs"
            variant="ghost"
            className="whitespace-nowrap text-muted-foreground hover:text-destructive"
            disabled={isDeleting}
            onClick={onDeletePack}
          >
            <Trash2 className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
            {t('snippetStudio.deletePack')}
          </Button>
        ) : null}
        {canSave ? (
          <Button
            type="button"
            size="xs"
            className="whitespace-nowrap"
            disabled={isSaving}
            onClick={onSave}
          >
            <Save className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
            {isSaving ? t('snippetStudio.saving') : t('snippetStudio.save')}
          </Button>
        ) : null}
      </div>
    </DialogHeader>
  );
}
