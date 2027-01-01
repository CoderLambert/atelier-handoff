/**
 * @file 提供独立于会话的 Git 工作区外壳。
 * @implementation 保留切仓与布局控件，将锁定的工作树和显式重选传给惰性加载的主体。
 * @updated 2027-01-01T16:50:00+08:00
 */
import {
  Component,
  lazy,
  Suspense,
  useEffect,
  useId,
  useLayoutEffect,
  createElement,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { ChevronDown, GitFork } from 'lucide-react';
import { PanelLayoutButtons } from '@components/panel-layout-buttons';
import { Button } from '@components/ui/button';
import { useUiTranslation } from '@/i18n';
import type { PanelLayoutActions } from '@/panel-sdk';
import type { Project } from '@shared/types';
import type { QuoteGitCode } from './code-selection';
import './styles/workspace-shell.css';
import { AppTooltip } from '@components/ui/tooltip';

class GitLazyBoundary extends Component<
  { children: ReactNode; fallback: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

function MountedSignal({
  onMounted,
  children,
}: {
  onMounted: (mounted: boolean) => void;
  children: ReactNode;
}) {
  useEffect(() => {
    onMounted(true);
    return () => onMounted(false);
  }, [onMounted]);
  return <>{children}</>;
}

export default function GitWorkspace({
  project,
  activeProject,
  projects,
  selectionId,
  initialTree,
  lockTree,
  onTreeSelection,
  initialTab,
  tabRequestSeq,
  fileRequest,
  commitRequest,
  layout,
  busy,
  onBusy,
  onCreated,
  onQuoteCode,
  onSelect,
}: {
  project?: Project;
  activeProject?: Project;
  projects: readonly Project[];
  selectionId: string;
  initialTree?: string;
  lockTree?: boolean;
  onTreeSelection?: (tree: string) => void;
  initialTab?: 'files' | 'history' | 'worktrees';
  tabRequestSeq?: number;
  fileRequest?: {
    readonly path: string;
    readonly ref?: string;
    readonly line?: number;
    readonly column?: number;
    readonly seq: number;
  };
  commitRequest?: {
    readonly oid: string;
    readonly seq: number;
  };
  layout: PanelLayoutActions;
  busy: boolean;
  onBusy: (busy: boolean) => void;
  onCreated: (id: string) => void;
  onQuoteCode?: QuoteGitCode;
  onSelect: (project: Project) => void;
}) {
  const { t } = useUiTranslation('git');
  const { t: tPanel } = useUiTranslation('terminal');
  const id = useId();
  const panel = useRef<HTMLElement>(null);
  const selector = useRef<HTMLButtonElement>(null);
  const [toolbarHost, setToolbarHost] = useState<HTMLDivElement | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [dialogMounted, setDialogMounted] = useState(false);
  const [boardAttempt, setBoardAttempt] = useState(0);
  const [dialogAttempt, setDialogAttempt] = useState(0);
  const [boardComponent, setBoardComponent] = useState(() =>
    lazy(() => import('./board').then((m) => ({ default: m.GitBoard }))),
  );
  const [dialogComponent, setDialogComponent] = useState(() =>
    lazy(() => import('./repository-dialog').then((m) => ({ default: m.GitRepositoryDialog }))),
  );
  const { expanded, expandable, onRequestExpand, onRequestHide } = layout;

  useLayoutEffect(() => {
    const element = panel.current;
    if (element && !element.contains(document.activeElement))
      element.focus({ preventScroll: true });
  }, [expanded]);

  const boardFallback = (
    <div className="px-4 py-3" role="alert">
      <p>{tPanel('panelFailed')}</p>
      <Button
        size="sm"
        variant="outline"
        onClick={() => {
          setBoardComponent(() =>
            lazy(() => import('./board').then((m) => ({ default: m.GitBoard }))),
          );
          setBoardAttempt((value) => value + 1);
        }}
      >
        {t('board.retry')}
      </Button>
      <Button size="sm" variant="ghost" onClick={onRequestHide}>
        {tPanel('hideRightTool')}
      </Button>
    </div>
  );

  const dialogFallback = (
    <div className="px-4 py-3" role="alert">
      <p>{tPanel('panelFailed')}</p>
      <Button
        size="sm"
        variant="outline"
        onClick={() => {
          setDialogComponent(() =>
            lazy(() =>
              import('./repository-dialog').then((m) => ({ default: m.GitRepositoryDialog })),
            ),
          );
          setDialogAttempt((value) => value + 1);
        }}
      >
        {t('board.retry')}
      </Button>
      <Button
        size="sm"
        variant="ghost"
        onClick={() => {
          setChoosing(false);
          selector.current?.focus({ preventScroll: true });
        }}
      >
        {t('board.close')}
      </Button>
    </div>
  );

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
          busy
        )
          return;
        if (choosing) {
          if (!dialogMounted) {
            event.preventDefault();
            setChoosing(false);
            selector.current?.focus({ preventScroll: true });
          }
          return;
        }
        event.preventDefault();
        if (expanded && expandable) onRequestExpand();
        else onRequestHide();
      }}
    >
      <header className="git-board-heading">
        <div className="git-board-title flex min-w-0 items-center">
          <h2 className="sr-only" id={id + '-title'}>
            {t('workspace.title')}
          </h2>
          <AppTooltip content={project?.path} side="top">
            <Button
              ref={selector}
              type="button"
              className="git-board-project min-w-0 px-1 font-semibold text-ui"
              variant="ghost"
              size="sm"
              aria-label={
                project
                  ? t('workspace.switchCurrent', { name: project.name })
                  : t('workspace.switch')
              }
              aria-haspopup="dialog"
              disabled={busy}
              onClick={() => setChoosing(true)}
            >
              <GitFork data-icon="inline-start" className="text-primary" aria-hidden="true" />
              <span className="truncate">{project?.name ?? t('workspace.switch')}</span>
              <ChevronDown data-icon="inline-end" aria-hidden="true" />
            </Button>
          </AppTooltip>
        </div>
        <div className="min-w-0 flex-1" ref={setToolbarHost} />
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
      {project && activeProject && project.id !== activeProject.id ? (
        <div className="git-cross-project-banner" role="status">
          <span className="truncate">
            {t('workspace.crossProjectNotice', { current: activeProject.name })}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={busy}
            onClick={() => onSelect(activeProject)}
          >
            {t('workspace.returnToCurrentProject')}
          </Button>
        </div>
      ) : null}
      {project ? (
        <GitLazyBoundary key={`${selectionId}:${boardAttempt}`} fallback={boardFallback}>
          <Suspense
            fallback={
              <p className="empty-text px-5 py-4" role="status">
                {tPanel('panelLoading')}
              </p>
            }
          >
            {createElement(boardComponent, {
              key: selectionId,
              toolbarHost,
              projectId: project.id,
              initialTree,
              lockTree,
              onTreeSelection,
              initialTab,
              tabRequestSeq,
              fileRequest,
              commitRequest,
              busy,
              onBusy,
              onCreated,
              onQuoteCode,
              chooseRepository: () => setChoosing(true),
            })}
          </Suspense>
        </GitLazyBoundary>
      ) : (
        <div className="git-feedback">
          <p>{t('workspace.empty')}</p>
          <Button size="sm" variant="outline" onClick={() => setChoosing(true)}>
            {t('workspace.choose')}
          </Button>
        </div>
      )}
      {choosing ? (
        <GitLazyBoundary key={`dialog:${dialogAttempt}`} fallback={dialogFallback}>
          <Suspense fallback={null}>
            <MountedSignal onMounted={setDialogMounted}>
              {createElement(dialogComponent, {
                open: choosing,
                onOpenChange: setChoosing,
                projects,
                activeId: project?.id,
                onSelect,
                restoreFocus: () => selector.current?.focus({ preventScroll: true }),
              })}
            </MountedSignal>
          </Suspense>
        </GitLazyBoundary>
      ) : null}
    </section>
  );
}

export { CreateDevelopmentSession, DevelopmentWorktreeForm } from './create-development-session';
export { readGitCodeSelection, type QuoteGitCode } from './code-selection';
export { readGitRepositoryPreference, rememberGitRepository } from './repository-preference';
export { SessionWorktree } from './session-worktree';

export const WorktreeDiffList = lazy(() => import('./files/worktree-diff-list'));
