/**
 * @file 渲染项目工单看板顶部栏（品牌标识、项目选择器、可清除搜索、待介入筛选与操作区）。
 * @implementation 从主看板入口拆分出独立顶栏组件，严格复用共享 Select/Input/Button 与 --ui-* 令牌。
 * @updated 2026-12-29T22:40:00-08:00
 */
import type { RefObject } from 'react';
import { KanbanSquare, Plus, Search, X } from 'lucide-react';
import type { Project } from '@shared/types';
import { Button } from '@components/ui/button';
import { Input } from '@components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@components/ui/select';
import { cn } from '@components/ui/utils';
import { useUiTranslation } from '@/i18n';
import { AppTooltip } from '@components/ui/tooltip';

export interface TicketsTopbarProps {
  projects: readonly Project[];
  activeProject: Project | undefined;
  projectFilter: string;
  onProjectFilterChange: (value: string) => void;
  search: string;
  onSearchChange: (value: string) => void;
  searchInputRef: RefObject<HTMLInputElement | null>;
  attentionCount: number;
  onlyAttention: boolean;
  onToggleOnlyAttention: () => void;
  runningCount: number;
  canceledCount: number;
  onOpenCanceled: () => void;
  onOpenCreate: () => void;
}

export function TicketsTopbar({
  projects,
  activeProject,
  projectFilter,
  onProjectFilterChange,
  search,
  onSearchChange,
  searchInputRef,
  attentionCount,
  onlyAttention,
  onToggleOnlyAttention,
  runningCount,
  canceledCount,
  onOpenCanceled,
  onOpenCreate,
}: TicketsTopbarProps) {
  const { t } = useUiTranslation('tickets');

  return (
    <header className="tickets-topbar">
      <div className="tickets-topbar-group">
        <div className="tickets-brand">
          <span className="tickets-brand-icon" aria-hidden="true">
            <KanbanSquare size={15} />
          </span>
          <h1 className="tickets-topbar-title">{t('board.title')}</h1>
        </div>
        <span className="tickets-topbar-divider" aria-hidden="true" />
        <Select value={projectFilter} onValueChange={onProjectFilterChange}>
          <SelectTrigger size="sm" aria-label={t('board.allProjects')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t('board.allProjects')}</SelectItem>
            {activeProject ? (
              <SelectItem key={activeProject.id} value={activeProject.id}>
                {t('board.currentProject', { name: activeProject.name })}
              </SelectItem>
            ) : null}
            {projects
              .filter((project) => project.id !== activeProject?.id)
              .map((project) => (
                <SelectItem key={project.id} value={project.id}>
                  {project.name}
                </SelectItem>
              ))}
          </SelectContent>
        </Select>
        <div className="tickets-search-wrap">
          <Search className="tickets-search-icon" size={14} aria-hidden="true" />
          <Input
            ref={searchInputRef}
            className="tickets-search"
            type="search"
            value={search}
            placeholder={t('board.searchPlaceholder')}
            onChange={(event) => onSearchChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && search) {
                event.stopPropagation();
                event.nativeEvent.stopImmediatePropagation();
                onSearchChange('');
              }
            }}
          />
          {search ? (
            <AppTooltip content={t('board.clearSearch')}>
              <button
                type="button"
                className="tickets-search-clear"
                aria-label={t('board.clearSearch')}
                onClick={() => {
                  onSearchChange('');
                  searchInputRef.current?.focus();
                }}
              >
                <X size={13} aria-hidden="true" />
              </button>
            </AppTooltip>
          ) : null}
        </div>
        {attentionCount > 0 ? (
          <button
            type="button"
            className={cn('tickets-attention-toggle tabular-nums', onlyAttention && 'is-active')}
            aria-pressed={onlyAttention}
            onClick={onToggleOnlyAttention}
          >
            {t('board.onlyAttention', { count: attentionCount })}
          </button>
        ) : null}
      </div>

      <div className="tickets-topbar-group">
        <span className={cn('tickets-pill-chip tabular-nums', runningCount > 0 && 'is-live')}>
          <span
            className={cn('tickets-pill-dot', runningCount > 0 && 'is-live')}
            aria-hidden="true"
          />
          {t('board.runningCount', { count: runningCount })}
        </span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="tickets-canceled-btn tabular-nums"
          onClick={onOpenCanceled}
        >
          {t('board.canceled', { count: canceledCount })}
        </Button>
        <span className="tickets-topbar-divider" aria-hidden="true" />
        <Button type="button" size="sm" disabled={projects.length === 0} onClick={onOpenCreate}>
          <Plus size={15} aria-hidden="true" />
          {t('board.newTicket')}
        </Button>
      </div>
    </header>
  );
}
