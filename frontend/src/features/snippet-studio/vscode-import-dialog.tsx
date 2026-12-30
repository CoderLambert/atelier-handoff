/**
 * @file 提供 VS Code .code-snippets（JSONC）粘贴导入弹窗。
 * @implementation 复用 Dialog、SegmentedRadioGroup、Input、Textarea 与 useImportVscodeSnippetPack，支持导入至用户层或当前项目层。
 * @updated 2026-12-30T16:36:00+08:00
 */
import { useState } from 'react';
import type { WritableSnippetLayer } from '@shared/editor-extensions';
import { Button } from '@components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@components/ui/dialog';
import { Input } from '@components/ui/input';
import { SegmentedRadioGroup } from '@components/ui/segmented-radio-group';
import { Textarea } from '@components/ui/textarea';
import { hostToastStore } from '@components/ui/toast-store';
import { translateError, useUiTranslation } from '@/i18n';
import { useImportVscodeSnippetPack } from '@/use-query/snippets';

export interface VscodeImportDialogProps {
  readonly open: boolean;
  readonly projectId: string | null;
  readonly onOpenChange: (open: boolean) => void;
  readonly onImported: (scope: WritableSnippetLayer, packId: string) => void;
}

export function VscodeImportDialog({
  open,
  projectId,
  onOpenChange,
  onImported,
}: VscodeImportDialogProps) {
  const { t } = useUiTranslation('workbench');
  const importMutation = useImportVscodeSnippetPack();
  const [scope, setScope] = useState<WritableSnippetLayer>(projectId ? 'project' : 'user');
  const [packId, setPackId] = useState('imported-snippets');
  const [packName, setPackName] = useState<string>(() => t('snippetStudio.import.defaultPackName'));
  const [languagesText, setLanguagesText] = useState('typescript, typescriptreact');
  const [jsonc, setJsonc] = useState('');

  const effectiveScope: WritableSnippetLayer = projectId ? scope : 'user';
  const scopeOptions = projectId
    ? ([
        { value: 'project', label: t('snippetStudio.layer.project') },
        { value: 'user', label: t('snippetStudio.layer.user') },
      ] as const)
    : ([{ value: 'user', label: t('snippetStudio.layer.user') }] as const);

  const handleSubmit = async () => {
    const languages = languagesText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (!packId.trim() || !packName.trim() || languages.length === 0 || !jsonc.trim()) return;
    try {
      const saved = await importMutation.mutateAsync({
        scope: effectiveScope,
        ...(effectiveScope === 'project' && projectId ? { projectId } : {}),
        packId: packId.trim(),
        packName: packName.trim(),
        languages,
        jsonc,
      });
      hostToastStore.show({
        message: t('snippetStudio.toast.imported'),
        tone: 'success',
      });
      onImported(effectiveScope, saved.pack.id);
      onOpenChange(false);
    } catch (error) {
      hostToastStore.show({
        message: translateError(error, t('snippetStudio.toast.importFailed')),
        tone: 'error',
      });
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{t('snippetStudio.import.title')}</DialogTitle>
          <DialogDescription>{t('snippetStudio.import.description')}</DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium">{t('snippetStudio.field.scope')}</span>
            <SegmentedRadioGroup
              ariaLabel={t('snippetStudio.field.scope')}
              value={effectiveScope}
              options={scopeOptions}
              onChange={setScope}
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <label className="flex flex-col gap-1 text-xs">
              <span className="font-medium">{t('snippetStudio.field.packId')}</span>
              <Input
                value={packId}
                onChange={(e) => setPackId(e.target.value)}
                className="h-8 font-mono text-xs"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs">
              <span className="font-medium">{t('snippetStudio.field.packName')}</span>
              <Input
                value={packName}
                onChange={(e) => setPackName(e.target.value)}
                className="h-8 text-xs"
              />
            </label>
          </div>

          <label className="flex flex-col gap-1 text-xs">
            <span className="font-medium">{t('snippetStudio.field.languages')}</span>
            <Input
              value={languagesText}
              onChange={(e) => setLanguagesText(e.target.value)}
              className="h-8 font-mono text-xs"
            />
          </label>

          <label className="flex flex-col gap-1 text-xs">
            <span className="font-medium">{t('snippetStudio.import.jsoncLabel')}</span>
            <Textarea
              value={jsonc}
              onChange={(e) => setJsonc(e.target.value)}
              rows={8}
              className="font-mono text-xs"
              placeholder={t('snippetStudio.importVscode.placeholder')}
            />
          </label>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
            {t('snippetStudio.cancel')}
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={importMutation.isPending || !jsonc.trim()}
            onClick={() => {
              void handleSubmit();
            }}
          >
            {t('snippetStudio.import.submit')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
