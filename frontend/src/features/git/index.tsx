/**
 * @file 提供独立于会话的 Git 工作区外壳。
 * @implementation 保留仓库切换和布局控件，仅将仓库相关内容按选择重挂载，并透传同仓无损子视图切换序号。
 * @updated 2026-12-03T21:19:00+08:00
 */
import { lazy, Suspense, useId, useLayoutEffect, useRef, useState } from 'react';
import { ChevronDown, GitBranch } from 'lucide-react';
import { PanelLayoutButtons } from '@components/panel-layout-buttons';
import { Button } from '@components/ui/button';
import { useUiTranslation } from '@/i18n';
import type { PanelLayoutActions } from '@/panel-sdk';
import type { Project } from '@shared/types';
const GitBoard = lazy(() => import('./board').then((m) => ({ default: m.GitBoard })));
import type { QuoteGitCode } from './code-selection';
const GitRepositoryDialog = lazy(() =>
  import('./repository-dialog').then((m) => ({ default: m.GitRepositoryDialog })),
);
import './git.css';

export default function GitWorkspace({
  project,
  projects,
  selectionId,
  initialTree,
  initialTab,
  tabRequestSeq,
  layout,
  busy,
  onBusy,
  onCreated,
  onQuoteCode,
  onSelect,
}: {
  project?: Project;
  projects: readonly Project[];
  selectionId: string;
  initialTree?: string;
  initialTab?: 'files' | 'history' | 'worktrees';
  tabRequestSeq?: number;
  layout: PanelLayoutActions;
  busy: boolean;
  onBusy: (busy: boolean) => void;
  onCreated: (id: string) => void;
  onQuoteCode?: QuoteGitCode;
  onSelect: (project: Project) => void;
}) {
  const { t } = useUiTranslation('git');
  const id = useId();
  const panel = useRef<HTMLElement>(null);
  const selector = useRef<HTMLButtonElement>(null);
  const [choosing, setChoosing] = useState(false);
  const { expanded, expandable, onRequestExpand, onRequestHide } = layout;

  useLayoutEffect(() => {
    const element = panel.current;
    if (element && !element.contains(document.activeElement))
      element.focus({ preventScroll: true });
  }, [expanded]);

  return (
    <section
      className="git-board"
      data-expanded={expanded || undefined}
      ref={panel}
      role={expanded ? 'dialog' : 'region'}
      aria-modal={expanded || undefined}
      aria-labelledby={id + '-title'}
      aria-describedby={id + '-description'}
      tabIndex={-1}
      onKeyDown={(event) => {
        if (
          event.key !== 'Escape' ||
          event.defaultPrevented ||
          !(event.target instanceof Node) ||
          !event.currentTarget.contains(event.target) ||
          busy ||
          choosing
        )
          return;
        event.preventDefault();
        if (expanded && expandable) onRequestExpand();
        else onRequestHide();
      }}
    >
      <header className="git-board-heading">
        <div className="git-board-title">
          <GitBranch aria-hidden="true" />
          <h2 id={id + '-title'}>{t('workspace.title')}</h2>
          <Button
            ref={selector}
            type="button"
            className="git-board-project min-w-0"
            variant="ghost"
            size="xs"
            title={project?.path}
            aria-label={
              project ? t('workspace.switchCurrent', { name: project.name }) : t('workspace.switch')
            }
            aria-haspopup="dialog"
            disabled={busy}
            onClick={() => setChoosing(true)}
          >
            <span className="truncate">{project?.name ?? t('workspace.switch')}</span>
            <ChevronDown data-icon="inline-end" aria-hidden="true" />
          </Button>
        </div>
        <div className="git-board-actions">
          <PanelLayoutButtons
            layout={layout}
            expandLabel={t('board.expand')}
            dockLabel={t('board.dock')}
            collapseLabel={t('board.collapse')}
            collapseDisabled={busy}
          />
        </div>
        <p className="sr-only" id={id + '-description'}>
          {project ? t('board.description', { project: project.name }) : t('workspace.empty')}
        </p>
      </header>
      {project ? (
        <Suspense fallback={null}>
          <GitBoard
            key={selectionId}
            projectId={project.id}
            initialTree={initialTree}
            initialTab={initialTab}
            tabRequestSeq={tabRequestSeq}
            busy={busy}
            onBusy={onBusy}
            onCreated={onCreated}
            onQuoteCode={onQuoteCode}
            chooseRepository={() => setChoosing(true)}
          />
        </Suspense>
      ) : (
        <div className="git-feedback">
          <p>{t('workspace.empty')}</p>
          <Button size="sm" variant="outline" onClick={() => setChoosing(true)}>
            {t('workspace.choose')}
          </Button>
        </div>
      )}
      {choosing ? (
        <Suspense fallback={null}>
          <GitRepositoryDialog
            open={choosing}
            onOpenChange={setChoosing}
            projects={projects}
            activeId={project?.id}
            onSelect={onSelect}
            restoreFocus={() => selector.current?.focus({ preventScroll: true })}
          />
        </Suspense>
      ) : null}
    </section>
  );
}

export { CreateDevelopmentSession, DevelopmentWorktreeForm } from './create-development-session';
export * from './code-selection';
export * from './repository-preference';
export * from './session-worktree';
