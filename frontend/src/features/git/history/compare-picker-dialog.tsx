/**
 * @file 提供选择对比基线与目标引用的分支/标签对比弹窗。
 * @implementation 复用 Dialog、OptionsSelect 与 Button 原语（零原生 select），默认选中 main/origin/main 与当前分支，支持本地/远端分支及标签互相对比与一键交换 Base 与 Head。
 * @updated 2026-12-29T20:52:00-08:00
 */
import { useEffect, useMemo, useState } from 'react';
import { ArrowLeftRight, GitCompareArrows } from 'lucide-react';
import { OptionsSelect } from '@components/options-select';
import { Button } from '@components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@components/ui/dialog';
import { useUiTranslation } from '@/i18n';
import type { GitBranch, GitTag } from '@shared/git/git-workbench';
import { AppTooltip } from '@components/ui/tooltip';

export interface ComparePickerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  branches: readonly GitBranch[];
  tags?: readonly GitTag[];
  currentBranch?: string | null;
  initialBaseRef?: string;
  initialHeadRef?: string;
  onConfirm: (pair: { baseRef: string; headRef: string }) => void;
}

export function buildCompareRefOptions(
  branches: readonly GitBranch[],
  tags: readonly GitTag[],
  currentBranch: string | null | undefined,
  labels: { remote: string; tag: string },
): Array<{ value: string; label: string }> {
  const seen = new Set<string>();
  const items: Array<{ value: string; label: string }> = [];
  const add = (value: string, label: string) => {
    if (!value || seen.has(value)) return;
    seen.add(value);
    items.push({ value, label });
  };
  if (currentBranch) {
    add(currentBranch, currentBranch);
  } else {
    add('HEAD', 'HEAD');
  }
  for (const branch of branches) {
    add(branch.name, branch.kind === 'remote' ? `${branch.name} (${labels.remote})` : branch.name);
  }
  for (const tag of tags) {
    add(tag.name, `${tag.name} (${labels.tag})`);
  }
  return items;
}

function resolveDefaultBaseRef(
  branches: readonly GitBranch[],
  currentBranch?: string | null,
): string {
  const preferred = ['main', 'origin/main', 'master', 'origin/master'];
  for (const name of preferred) {
    if (branches.some((item) => item.name === name)) return name;
  }
  const otherLocal = branches.find((item) => item.kind === 'local' && item.name !== currentBranch);
  return otherLocal?.name ?? branches[0]?.name ?? 'HEAD';
}

function resolveDefaultHeadRef(
  branches: readonly GitBranch[],
  currentBranch?: string | null,
  baseRef?: string,
): string {
  if (currentBranch && currentBranch !== baseRef) return currentBranch;
  const localMatch = branches.find((item) => item.kind === 'local' && item.name !== baseRef);
  return localMatch?.name ?? currentBranch ?? 'HEAD';
}

export function ComparePickerDialog({
  open,
  onOpenChange,
  branches,
  tags = [],
  currentBranch,
  initialBaseRef,
  initialHeadRef,
  onConfirm,
}: ComparePickerDialogProps) {
  const { t } = useUiTranslation('git');

  const options = useMemo(
    () =>
      buildCompareRefOptions(branches, tags, currentBranch, {
        remote: t('branch.remote'),
        tag: t('tags.title'),
      }),
    [branches, tags, currentBranch, t],
  );

  const [baseRef, setBaseRef] = useState<string>(
    () => initialBaseRef ?? resolveDefaultBaseRef(branches, currentBranch),
  );
  const [headRef, setHeadRef] = useState<string>(() => {
    const resolvedBase = initialBaseRef ?? resolveDefaultBaseRef(branches, currentBranch);
    return initialHeadRef ?? resolveDefaultHeadRef(branches, currentBranch, resolvedBase);
  });

  useEffect(() => {
    if (!open) return;
    const nextBase = initialBaseRef ?? resolveDefaultBaseRef(branches, currentBranch);
    const nextHead = initialHeadRef ?? resolveDefaultHeadRef(branches, currentBranch, nextBase);
    setBaseRef(nextBase);
    setHeadRef(nextHead);
  }, [open, branches, currentBranch, initialBaseRef, initialHeadRef]);

  const isSameRef = Boolean(baseRef && headRef && baseRef === headRef);

  const handleSwap = () => {
    setBaseRef(headRef);
    setHeadRef(baseRef);
  };

  const handleSubmit = () => {
    if (!baseRef || !headRef || isSameRef) return;
    onConfirm({ baseRef, headRef });
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <GitCompareArrows className="size-4 text-muted-foreground" aria-hidden="true" />
            <span>{t('compare.title')}</span>
          </DialogTitle>
          <DialogDescription>{t('compare.description')}</DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-3 py-2">
          <div className="git-compare-picker-grid">
            <div className="flex min-w-0 flex-col gap-1.5">
              <span className="text-xs font-medium text-muted-foreground">
                {t('compare.baseRef')}
              </span>
              <OptionsSelect
                size="sm"
                aria-label={t('compare.baseRef')}
                value={baseRef}
                options={options}
                onValueChange={setBaseRef}
              />
            </div>

            <AppTooltip content={t('compare.swapRefs')} side="top">
              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                className="self-end"
                aria-label={t('compare.swapRefs')}

                onClick={handleSwap}
              >
                <ArrowLeftRight className="size-3.5" aria-hidden="true" />
              </Button>
            </AppTooltip>

            <div className="flex min-w-0 flex-col gap-1.5">
              <span className="text-xs font-medium text-muted-foreground">
                {t('compare.headRef')}
              </span>
              <OptionsSelect
                size="sm"
                aria-label={t('compare.headRef')}
                value={headRef}
                options={options}
                onValueChange={setHeadRef}
              />
            </div>
          </div>

          {isSameRef && (
            <p className="m-0 text-xs text-muted-foreground">{t('compare.sameRefHint')}</p>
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
            disabled={!baseRef || !headRef || isSameRef}
            onClick={handleSubmit}
          >
            {t('compare.submit')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
