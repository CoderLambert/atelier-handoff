/**
 * @file 提供项目选择与目录绑定对话框。
 * @implementation 展示已有项目，调用项目选择 hook 处理路径、选择与绑定。
 * @updated 2026-12-29T22:40:00-08:00
 */
import { FolderOpen, GitBranch } from 'lucide-react';
import { useProjectSelection } from '@features/projects';
import { Button } from '@components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@components/ui/dialog';
import type { Project } from '@shared/types';
import { translateError, useUiTranslation } from '@/i18n';
import { Input } from '@components/ui/input';
import { AppTooltip } from '@components/ui/tooltip';

export function ProjectsDialog({
  open,
  onOpenChange,
  projects,
  onChoose,
  onGit,
  isGitEnabledForProject,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projects: Project[];
  onChoose: (id: string) => Promise<void>;
  onGit?: (project: Project) => void;
  isGitEnabledForProject?: (projectId: string) => boolean;
}) {
  const { t } = useUiTranslation('navigation');
  const { t: git } = useUiTranslation('git');
  const { path, setPath, busy, picking, error, close, pickDirectory, openProject } =
    useProjectSelection(onChoose, onOpenChange);
  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('projects.title')}</DialogTitle>
          <DialogDescription>{t('projects.description')}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-2">
          {projects.map((project) => (
            <div key={project.id} className="flex min-w-0 items-center gap-2">
              <AppTooltip content={project.path}>
                <Button
                  variant="secondary"
                  className="min-w-0 flex-1 justify-start"
                  disabled={busy || !project.available}
                  onClick={() => void openProject(project.id)}
                >
                  <span className="truncate">
                    {project.name} · {project.path}
                    {project.available ? '' : t('projects.unavailable')}
                  </span>
                </Button>
              </AppTooltip>
              {onGit && (!isGitEnabledForProject || isGitEnabledForProject(project.id)) ? (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy || !project.available}
                  onClick={() => onGit(project)}
                >
                  <GitBranch data-icon="inline-start" aria-hidden="true" />
                  {git('title')}
                </Button>
              ) : null}
            </div>
          ))}
        </div>
        <form
          className="mt-4 grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void openProject();
          }}
        >
          <label htmlFor="project-path">{t('projects.localDirectory')}</label>
          <Input
            id="project-path"
            className="field"
            placeholder={t('projects.pathPlaceholder')}
            value={path}
            onChange={(event) => setPath(event.target.value)}
          />
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {translateError(error, t('projects.openFailed'))}
            </p>
          ) : null}
          <div className="dialog-actions">
            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={() => void pickDirectory()}
            >
              <FolderOpen size={16} />
              {picking ? t('projects.waitingForPicker') : t('projects.chooseDirectory')}
            </Button>
            <Button type="submit" disabled={!path.trim() || busy}>
              {t('projects.bind')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
