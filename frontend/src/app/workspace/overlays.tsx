/**
 * @file 组合工作台的弹窗、抽屉、会话切换器与提示条。
 * @implementation 集中渲染工作区抽屉、弹窗和项目任务通知，为片段工作台传递项目上下文。
 * @updated 2027-01-02T00:58:00+08:00
 */
import { lazy, Suspense, type ComponentProps, type MutableRefObject, type ReactNode } from 'react';
import type { Project, Session } from '@shared/types';
import type { Snapshot } from '@/api/types';
import { Button } from '@components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@components/ui/dialog';
import { translateError, useUiTranslation } from '@/i18n';
import { useSnippetStudioState } from '../editor-extensions/snippet-studio-store';
import { newSessionDraftId, standaloneDraftKey, updateDraft } from '../drafts';
import { ProjectsDialog } from '../projects';
import {
  SessionManagementController,
  type SessionActionRequest,
} from '../session/management-controller';
import { Sidebar } from '../sidebar/sidebar';
import { WorkspaceSessionSwitcher } from './session-switcher';
import { CloudTurnNotices } from '../browser/cloud-turns/notices';

const SessionChanges = lazy(() =>
  import('@features/inspector').then(({ SessionChanges }) => ({ default: SessionChanges })),
);
const SnippetStudioDialog = lazy(() =>
  import('@features/snippet-studio').then(({ SnippetStudioDialog }) => ({
    default: SnippetStudioDialog,
  })),
);

export interface WorkspaceOverlaysProps {
  cloudTurnProjectId?: string;
  switcherOpen: boolean;
  onSwitcherOpenChange: (open: boolean) => void;
  projectsOpen: boolean;
  onProjectsOpenChange: (open: boolean) => void;
  drawer?: 'navigation' | 'details';
  drawerTrigger: MutableRefObject<HTMLElement | null>;
  onCloseDrawer: () => void;
  sessions: readonly Session[];
  projects: readonly Project[];
  currentSessionId?: string;
  bootstrapLoading: boolean;
  bootstrapFailed: boolean;
  onRetryBootstrap: () => void;
  onSelectShortcutSession: (id: string) => void;
  sideProps: ComponentProps<typeof Sidebar>;
  snapshot?: Snapshot;
  sessionError: unknown;
  sessionFailed: boolean;
  onRetrySession: () => void;
  loading: ReactNode;
  onOpenProjectDraft: (id: string) => Promise<void>;
  onOpenGit?: (project: Project) => void;
  isGitEnabledForProject?: (projectId: string) => boolean;
  sessionAction?: SessionActionRequest;
  onOpenSession: (id?: string) => void;
  onCloseSessionAction: () => void;
  getDeletionFallbackFocus: () => HTMLElement | null;
}

export function WorkspaceOverlays({
  cloudTurnProjectId,
  switcherOpen,
  onSwitcherOpenChange,
  projectsOpen,
  onProjectsOpenChange,
  drawer,
  drawerTrigger,
  onCloseDrawer,
  sessions,
  projects,
  currentSessionId,
  bootstrapLoading,
  bootstrapFailed,
  onRetryBootstrap,
  onSelectShortcutSession,
  sideProps,
  snapshot,
  sessionError,
  sessionFailed,
  onRetrySession,
  loading,
  onOpenProjectDraft,
  onOpenGit,
  isGitEnabledForProject,
  sessionAction,
  onOpenSession,
  onCloseSessionAction,
  getDeletionFallbackFocus,
}: WorkspaceOverlaysProps) {
  const { t } = useUiTranslation('workbench');
  const { open: snippetStudioOpen } = useSnippetStudioState();

  return (
    <>
      {cloudTurnProjectId ? (
        <CloudTurnNotices key={cloudTurnProjectId} projectId={cloudTurnProjectId} />
      ) : null}
      <WorkspaceSessionSwitcher
        open={switcherOpen}
        onOpenChange={onSwitcherOpenChange}
        sessions={[...sessions]}
        projects={[...projects]}
        current={currentSessionId}
        loading={bootstrapLoading}
        failed={bootstrapFailed}
        onRetry={onRetryBootstrap}
        onSelect={onSelectShortcutSession}
      />
      <Dialog
        open={Boolean(drawer)}
        onOpenChange={(open) => {
          if (!open) onCloseDrawer();
        }}
      >
        <DialogContent
          className={drawer === 'details' ? 'workspace-changes-dialog' : 'react-drawer'}
          onCloseAutoFocus={(event) => {
            const trigger = drawerTrigger.current;
            if (trigger?.isConnected) {
              event.preventDefault();
              trigger.focus({ preventScroll: true });
            }
          }}
        >
          <DialogHeader className={drawer === 'details' ? undefined : 'sr-only'}>
            <DialogTitle>
              {drawer === 'details' ? t('changes.title') : t('drawer.navigation')}
            </DialogTitle>
            <DialogDescription>
              {drawer === 'details' ? t('changes.description') : t('navigation.home')}
            </DialogDescription>
          </DialogHeader>
          {drawer === 'navigation' ? <Sidebar {...sideProps} /> : null}
          {drawer === 'details' ? (
            sessionFailed ? (
              <div role="alert">
                <p>{translateError(sessionError, t('session.loadFailed'))}</p>
                <Button variant="secondary" onClick={onRetrySession}>
                  {t('retry')}
                </Button>
              </div>
            ) : (
              <Suspense fallback={loading}>
                <SessionChanges snapshot={snapshot} />
              </Suspense>
            )
          ) : null}
        </DialogContent>
      </Dialog>
      {projectsOpen ? (
        <ProjectsDialog
          open
          onOpenChange={onProjectsOpenChange}
          projects={[...projects]}
          onChoose={onOpenProjectDraft}
          isGitEnabledForProject={isGitEnabledForProject}
          onGit={
            onOpenGit
              ? (project) => {
                  onOpenGit(project);
                  onProjectsOpenChange(false);
                }
              : undefined
          }
        />
      ) : null}
      <SessionManagementController
        request={sessionAction}
        onOpenSession={onOpenSession}
        onClose={onCloseSessionAction}
        getDeletionFallbackFocus={getDeletionFallbackFocus}
      />
      {snippetStudioOpen ? (
        <Suspense fallback={null}>
          <SnippetStudioDialog
            activeProjectId={snapshot?.project?.id ?? sideProps.project?.id ?? null}
            onAskAi={(prompt) => {
              const projectId = snapshot?.project?.id ?? null;
              const draftId =
                currentSessionId ??
                (projectId ? `new:${newSessionDraftId(projectId)}` : standaloneDraftKey);
              updateDraft(draftId, (draft) => ({
                ...draft,
                advisorId: 'snippet-architect',
                text: prompt,
                ...(projectId ? { mode: 'edit' as const } : {}),
              }));
            }}
          />
        </Suspense>
      ) : null}
    </>
  );
}
