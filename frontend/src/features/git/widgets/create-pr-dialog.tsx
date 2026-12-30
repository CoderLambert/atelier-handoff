/**
 * @file 提供通过本机 gh CLI 创建 GitHub PR 的弹窗表单。
 * @implementation 复用 Dialog、Button 与 OptionsSelect 原语，Draft 使用无障碍 switch 按钮（零原生 select/checkbox），提交调用 useGitPrCreate。
 * @updated 2026-12-29T21:15:00-06:00
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { GitPullRequest } from 'lucide-react';
import { OptionsSelect } from '@components/options-select';
import { Button } from '@components/ui/button';
import { Input } from '@components/ui/input';
import { Switch } from '@components/ui/switch';
import { Textarea } from '@components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@components/ui/dialog';
import { useUiTranslation } from '@/i18n';
import { useGitPrCreate } from '@/use-query/git/use-git-pr-create';
import type { GitBranch, GitPrCreateResponse } from '@shared/git/git-workbench';

export interface CreatePrDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  worktreeId: string;
  branches: readonly GitBranch[];
  currentBranch?: string | null;
  onCreated?: (pr: GitPrCreateResponse) => void;
}

function resolveDefaultBaseRef(
  branches: readonly GitBranch[],
  currentBranch?: string | null,
): string {
  const preferred = ['main', 'master'];
  for (const name of preferred) {
    if (branches.some((item) => item.kind === 'local' && item.name === name)) return name;
  }
  const otherLocal = branches.find((item) => item.kind === 'local' && item.name !== currentBranch);
  return otherLocal?.name ?? 'main';
}

export function CreatePrDialog({
  open,
  onOpenChange,
  projectId,
  worktreeId,
  branches,
  currentBranch,
  onCreated,
}: CreatePrDialogProps) {
  const { t } = useUiTranslation('git');
  const createPr = useGitPrCreate(projectId, worktreeId);
  const resetCreatePr = createPr.reset;

  const baseOptions = useMemo(() => {
    const seen = new Set<string>();
    const items: Array<{ value: string; label: string }> = [];
    for (const branch of branches) {
      if (branch.kind !== 'local' || !branch.name || seen.has(branch.name)) continue;
      seen.add(branch.name);
      items.push({ value: branch.name, label: branch.name });
    }
    if (items.length === 0) {
      const fallback = resolveDefaultBaseRef(branches, currentBranch);
      items.push({ value: fallback, label: fallback });
    }
    return items;
  }, [branches, currentBranch]);

  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [baseRef, setBaseRef] = useState(() => resolveDefaultBaseRef(branches, currentBranch));
  const [draft, setDraft] = useState(false);

  const wasOpenRef = useRef(false);
  useEffect(() => {
    const opening = open && !wasOpenRef.current;
    wasOpenRef.current = open;
    if (!opening) return;
    setBaseRef(resolveDefaultBaseRef(branches, currentBranch));
    resetCreatePr();
  }, [open, branches, currentBranch, resetCreatePr]);

  const trimmedTitle = title.trim();
  const canSubmit = Boolean(trimmedTitle) && !createPr.isPending;

  const handleSubmit = () => {
    if (!canSubmit) return;
    createPr.mutate(
      {
        title: trimmedTitle,
        body,
        baseRef,
        ...(currentBranch ? { headRef: currentBranch } : {}),
        draft,
      },
      {
        onSuccess: (created) => {
          setTitle('');
          setBody('');
          setDraft(false);
          onCreated?.(created);
          onOpenChange(false);
        },
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <GitPullRequest className="size-4 text-muted-foreground" aria-hidden="true" />
            <span>{t('pr.dialog.title')}</span>
          </DialogTitle>
          <DialogDescription>{t('pr.dialog.description')}</DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-3 py-2">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="git-pr-title" className="text-xs font-medium text-muted-foreground">
              {t('pr.dialog.fieldTitle')}
            </label>
            <Input
              id="git-pr-title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder={t('pr.dialog.titlePlaceholder')}
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-muted-foreground">
              {t('pr.dialog.fieldBase')}
            </span>
            <OptionsSelect
              size="sm"
              aria-label={t('pr.dialog.fieldBase')}
              value={baseRef}
              options={baseOptions}
              onValueChange={setBaseRef}
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="git-pr-body" className="text-xs font-medium text-muted-foreground">
              {t('pr.dialog.fieldBody')}
            </label>
            <Textarea
              id="git-pr-body"
              rows={4}
              value={body}
              onChange={(event) => setBody(event.target.value)}
              placeholder={t('pr.dialog.bodyPlaceholder')}
            />
          </div>

          <div className="flex items-center justify-between gap-2 pt-1">
            <span className="text-xs font-medium text-foreground">{t('pr.dialog.fieldDraft')}</span>
            <Switch
              checked={draft}
              onCheckedChange={setDraft}
              aria-label={t('pr.dialog.fieldDraft')}
            />
          </div>

          {createPr.isError && (
            <p className="m-0 text-xs text-destructive">
              {createPr.error instanceof Error ? createPr.error.message : t('pr.dialog.error')}
            </p>
          )}
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
            {t('commit.cancel')}
          </Button>
          <Button
            type="button"
            variant="default"
            size="sm"
            disabled={!canSubmit}
            onClick={handleSubmit}
          >
            {createPr.isPending ? t('pr.dialog.submitting') : t('pr.dialog.submit')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
