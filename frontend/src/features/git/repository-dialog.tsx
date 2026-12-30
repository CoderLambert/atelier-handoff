/**
 * @file 显示已绑定的 Git 项目和添加本地仓库的入口。
 * @implementation 用可访问对话框容纳项目列表、目录表单和错误反馈。
 * @updated 2026-12-04T06:00:00-06:00
 */
import './git.css';
import { useId } from 'react';
import { Check, FolderOpen } from 'lucide-react';
import { Button } from '@components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@components/ui/dialog';
import { Field, FieldError, FieldLabel } from '@components/ui/field';
import { Input } from '@components/ui/input';
import { useUiTranslation } from '@/i18n';
import type { Project } from '@shared/types';
import { useGitRepositoryPicker } from './hooks/use-git-repository-picker';
import { AppTooltip } from '@components/ui/tooltip';

interface RepositoryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projects: readonly Project[];
  activeId?: string;
  onSelect: (project: Project) => void;
  restoreFocus: () => void;
}

export function GitRepositoryDialog({ open, ...props }: RepositoryDialogProps) {
  return open ? <RepositoryPicker {...props} /> : null;
}

function RepositoryPicker({
  onOpenChange,
  projects,
  activeId,
  onSelect,
  restoreFocus,
}: Omit<RepositoryDialogProps, 'open'>) {
  const { t } = useUiTranslation('git');
  const id = useId();
  function choose(project: Project) {
    onSelect(project);
    onOpenChange(false);
  }
  const picker = useGitRepositoryPicker(choose);
  // The bootstrap branch is empty for ordinary folders, including non-Git sessions.
  const repositories = projects.filter((project) => project.available && project.branch);

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!picker.binding) onOpenChange(open);
      }}
    >
      <DialogContent
        showCloseButton={!picker.binding}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          restoreFocus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t('workspace.choose')}</DialogTitle>
          <DialogDescription>{t('workspace.description')}</DialogDescription>
        </DialogHeader>
        {repositories.length > 0 && (
          <div className="flex min-h-0 flex-col gap-2">
            <h3 className="text-sm font-medium" id={id + '-bound'}>
              {t('workspace.bound')}
            </h3>
            <ul
              aria-labelledby={id + '-bound'}
              className="m-0 flex max-h-[min(28vh,15rem)] list-none flex-col gap-1 overflow-auto p-1"
            >
              {repositories.map((project) => (
                <li key={project.id}>
                  <AppTooltip content={project.path} side="top">
                    <Button
                      type="button"
                      variant={activeId === project.id ? 'secondary' : 'ghost'}
                      aria-current={activeId === project.id || undefined}
                      className="h-auto min-h-9 w-full min-w-0 justify-start py-1.5 text-left"

                      disabled={picker.busy}
                      onClick={() => choose(project)}
                    >
                      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className="truncate">{project.name}</span>
                        <span className="truncate text-xs text-muted-foreground">
                          {project.path}
                        </span>
                      </span>
                      {activeId === project.id && <Check aria-hidden="true" />}
                    </Button>
                  </AppTooltip>
                </li>
              ))}
            </ul>
          </div>
        )}
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            void picker.add();
          }}
        >
          <Field data-invalid={Boolean(picker.error) || undefined}>
            <FieldLabel htmlFor={id}>{t('workspace.path')}</FieldLabel>
            <Input
              id={id}
              value={picker.path}
              maxLength={2000}
              disabled={picker.busy}
              aria-invalid={Boolean(picker.error) || undefined}
              aria-describedby={picker.error ? id + '-error' : undefined}
              onChange={(event) => picker.changePath(event.target.value)}
            />
            {picker.error && <FieldError id={id + '-error'}>{picker.error}</FieldError>}
          </Field>
          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              disabled={picker.busy}
              onClick={() => void picker.browse()}
            >
              <FolderOpen data-icon="inline-start" aria-hidden="true" />
              {t(picker.picking ? 'workspace.picking' : 'workspace.browse')}
            </Button>
            <Button type="submit" disabled={!picker.path.trim() || picker.busy}>
              {t(picker.binding ? 'workspace.adding' : 'workspace.add')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
