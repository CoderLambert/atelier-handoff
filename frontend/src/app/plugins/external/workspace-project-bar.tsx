/**
 * @file 为工作区级外部插件提供宿主层项目切换条，在不扩大沙箱权限的前提下支持跨项目查看。
 * @implementation 复用共享 Radix Select 与 Button 原语；当所选项目与工作台当前活跃项目不同时，显示克制的 AI 同步作用域提示与一键跟随按钮。
 * @updated 2026-12-29T09:10:00-08:00
 */
import { FolderGit2, Info, RotateCcw } from 'lucide-react';
import type { Project } from '@shared/types';
import { Button } from '@components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@components/ui/select';
import { useUiTranslation } from '@/i18n';

export interface WorkspacePluginProjectBarProps {
  readonly pluginName: string;
  readonly projects: readonly Project[];
  readonly selectedProjectId: string | null;
  readonly activeProjectId?: string;
  readonly onSelectProject: (projectId: string) => void;
  readonly onFollowActiveProject: () => void;
}

export function resolveWorkspacePluginProjectId(
  projects: readonly Project[],
  activeProjectId: string | undefined,
  overrideProjectId: string | null,
): string | null {
  if (overrideProjectId && projects.some((project) => project.id === overrideProjectId)) {
    return overrideProjectId;
  }
  if (activeProjectId) {
    return activeProjectId;
  }
  return projects[0]?.id ?? null;
}

export function WorkspacePluginProjectBar({
  pluginName,
  projects,
  selectedProjectId,
  activeProjectId,
  onSelectProject,
  onFollowActiveProject,
}: WorkspacePluginProjectBarProps) {
  const { t } = useUiTranslation('plugins');
  const activeProject = activeProjectId
    ? projects.find((project) => project.id === activeProjectId)
    : undefined;
  const hasMismatch = Boolean(
    activeProjectId && selectedProjectId && selectedProjectId !== activeProjectId,
  );

  return (
    <div
      data-workspace-plugin-project-bar="true"
      className="border-border bg-card/70 flex h-10 shrink-0 items-center justify-between gap-3 border-b px-3.5"
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="text-foreground truncate text-xs font-medium">{pluginName}</span>
        <span className="bg-border h-3.5 w-px shrink-0" aria-hidden="true" />
        <div className="flex min-w-0 items-center gap-1.5">
          <FolderGit2 className="text-muted-foreground size-3.5 shrink-0" aria-hidden="true" />
          <Select value={selectedProjectId ?? undefined} onValueChange={onSelectProject}>
            <SelectTrigger
              size="sm"
              aria-label={t('external.projectSwitcherLabel')}
              className="h-7 max-w-60 min-w-36 border-border/80 bg-background/80 px-2.5 text-xs"
            >
              <SelectValue placeholder={t('external.projectPlaceholder')} />
            </SelectTrigger>
            <SelectContent position="popper" align="start">
              {projects.map((project) => (
                <SelectItem key={project.id} value={project.id}>
                  <span className="truncate">{project.name}</span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {hasMismatch ? (
        <div
          data-sync-mismatch="true"
          className="text-muted-foreground flex min-w-0 items-center gap-2 text-xs"
        >
          <Info className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="truncate">
            {t('external.projectSyncMismatch', {
              project: activeProject?.name ?? activeProjectId ?? '',
            })}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-follow-active-project="true"
            onClick={onFollowActiveProject}
            className="h-6 shrink-0 gap-1 px-2 text-xs"
          >
            <RotateCcw className="size-3" aria-hidden="true" />
            <span>{t('external.projectFollowActive')}</span>
          </Button>
        </div>
      ) : null}
    </div>
  );
}
