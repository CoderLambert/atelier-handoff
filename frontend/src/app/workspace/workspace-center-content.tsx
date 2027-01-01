/**
 * @file 渲染工作区中心区域的主视图切换（设置、代理、定时任务、扩展、运行/产物与会话区）。
 * @implementation 分屏复用唯一焦点内容，会话元信息随当前会话投射进顶栏操作区，工作树异常仍在正文前展示；其他页面保持原分派与懒加载。
 * @updated 2027-01-01T16:48:00+08:00
 */
import type { useSessionGrid } from './session-grid/use-session-grid';
import { SessionGridHost } from './session-grid/session-grid-host';
import { SettingsDraftProvider } from './settings-draft-provider';
import { SessionControlSlot } from '@components/session-controls/session-control-slot';
import { lazy, Suspense, type ReactNode } from 'react';
import type { WorkspaceLayout } from '@shared/workspace/workspace-layout';
import type { Project, Run, Session } from '@shared/types';
import type { Snapshot } from '@/api/types';
import type { StartSkill } from '@features/extensions';
import { useUiTranslation } from '@/i18n';
import type { View } from '../store';
import type { SettingsSection } from '../types';
import { WorkspaceSessionHeader } from './session-header';
import { SessionChangesTrigger, WorkspaceErrorBanner } from './workspace-empty-fallback';

const ExtensionsPage = lazy(() => import('@features/extensions'));
const AgentsPage = lazy(() => import('@features/agents'));
const SchedulesPage = lazy(() => import('@features/schedules'));

const RunTrace = lazy(() =>
  import('@features/inspector').then(({ RunTrace }) => ({ default: RunTrace })),
);
const Collections = lazy(() =>
  import('@features/inspector').then(({ Collections }) => ({ default: Collections })),
);
const Settings = lazy(() =>
  import('@features/inspector').then(({ SettingsPage }) => ({ default: SettingsPage })),
);

export const workspaceSectionNames = {
  runs: 'section.runs',
  artifacts: 'section.artifacts',
  extensions: 'section.extensions',
  agents: 'section.agents',
  schedules: 'section.schedules',
  settings: 'section.settings',
} as const;

export interface WorkspaceCenterContentProps {
  grid?: ReturnType<typeof useSessionGrid>;
  readyError: unknown;
  isReadyError: boolean;
  onRetryReady: () => void;
  loading: ReactNode;
  view: View;
  section: SettingsSection;
  onSectionChange: (section: SettingsSection) => void;
  onOpenView: (view: View) => void;
  layout: WorkspaceLayout;
  layoutPending: boolean;
  layoutError?: string;
  onApplyLayout: (layout: WorkspaceLayout) => void;
  projects: Project[];
  sessions: Session[];
  project?: Project;
  sessionId?: string;
  snapshot?: Snapshot;
  draftActive: boolean;
  tab: 'conversation' | 'trace' | 'artifacts';
  sessionContentId: string;
  selectedRunId?: string;
  pendingPermissions: number;
  changesLabel: string;
  schedulesEnabled: boolean;
  gitEnabled: boolean;
  isWorkbenchAgentDocked: boolean;
  upgradePending: boolean;
  onUpgradeAgent: (targetSessionId: string, revisionId: string) => void;
  onOpenSession: (id: string, runId?: string) => void;
  onStartSkill: StartSkill;
  onShowWorktree?: () => void;
  onRefreshWorktree: () => Promise<void>;
  onOpenOriginMessage: (sessionId: string, messageId: string) => void;
  onOpenDetails: () => void;
  onOpenTrace: (runId: string) => void;
  renderAgentConversation: () => ReactNode;
}

export function WorkspaceCenterContent({
  grid,
  readyError,
  isReadyError,
  onRetryReady,
  loading,
  view,
  section,
  onSectionChange,
  onOpenView,
  layout,
  layoutPending,
  layoutError,
  onApplyLayout,
  projects,
  sessions,
  project,
  sessionId,
  snapshot,
  draftActive,
  tab,
  sessionContentId,
  selectedRunId,
  pendingPermissions,
  changesLabel,
  schedulesEnabled,
  gitEnabled,
  isWorkbenchAgentDocked,
  upgradePending,
  onUpgradeAgent,
  onOpenSession,
  onStartSkill,
  onShowWorktree,
  onRefreshWorktree,
  onOpenOriginMessage,
  onOpenDetails,
  onOpenTrace,
  renderAgentConversation,
}: WorkspaceCenterContentProps) {
  const { t } = useUiTranslation('workbench');
  return (
    <div className="react-center">
      {isReadyError ? <WorkspaceErrorBanner error={readyError} onRetry={onRetryReady} /> : null}
      <Suspense fallback={loading}>
        {view === 'settings' && (
          <SettingsDraftProvider>
            <Settings
              section={section}
              onSectionChange={onSectionChange}
              onBack={() => onOpenView('chat')}
              layout={{
                layout,
                pending: layoutPending,
                error: layoutError,
                onApply: onApplyLayout,
              }}
            />
          </SettingsDraftProvider>
        )}
        {view === 'agents' ? (
          <div className="react-collections">
            <AgentsPage
              projects={projects}
              projectId={project?.id}
              onOpenSession={(id) => onOpenSession(id)}
            />
          </div>
        ) : null}
        {view === 'schedules' && schedulesEnabled && (
          <div className="react-collections">
            <SchedulesPage
              projects={projects}
              sessions={sessions}
              projectId={project?.id}
              onOpenSession={onOpenSession}
            />
          </div>
        )}
        {view === 'extensions' ? (
          <div className="react-collections">
            <ExtensionsPage
              projects={projects}
              projectId={project?.id}
              onStartSkill={onStartSkill}
            />
          </div>
        ) : null}
        {view === 'runs' || view === 'artifacts' ? (
          <div className="react-collections">
            <Collections
              view={view}
              projects={projects}
              onOpenRun={(run) => onOpenSession(run.sessionId, run.id)}
            />
          </div>
        ) : null}
        {view === 'chat' ? (
          <section
            className="conversation-screen"
            aria-label={t('session.workspace')}
            data-has-session={Boolean(sessionId || draftActive)}
          >
            {sessionId && snapshot ? (
              <SessionControlSlot
                name={
                  snapshot.workspace && snapshot.workspace.state !== 'ready' ? 'inline' : 'plugins'
                }
              >
                <WorkspaceSessionHeader
                  snapshot={snapshot}
                  sessions={sessions}
                  upgradePending={upgradePending}
                  onUpgradeAgent={onUpgradeAgent}
                  onOpenAgents={() => onOpenView('agents')}
                  onShowWorktree={gitEnabled && snapshot.project ? onShowWorktree : undefined}
                  onRefreshWorktree={onRefreshWorktree}
                  onOpenOriginMessage={onOpenOriginMessage}
                />
              </SessionControlSlot>
            ) : null}
            <div
              className="react-conversation-body"
              id={sessionId ? `${sessionContentId}-panel` : undefined}
              role={sessionId ? 'tabpanel' : undefined}
              aria-labelledby={sessionId ? `${sessionContentId}-${tab}` : undefined}
            >
              {sessionId ? (
                <SessionControlSlot name={tab === 'trace' ? 'inline' : 'plugins'}>
                  <SessionChangesTrigger
                    pendingPermissions={pendingPermissions}
                    changesLabel={changesLabel}
                    onOpenDetails={onOpenDetails}
                  />
                </SessionControlSlot>
              ) : null}
              <Suspense fallback={loading}>
                {!isWorkbenchAgentDocked && ((snapshot && tab === 'conversation') || !snapshot) ? (
                  grid ? (
                    <SessionGridHost
                      key={grid.layout.projectId}
                      grid={grid}
                      loading={loading}
                      snapshot={snapshot}
                    >
                      {renderAgentConversation()}
                    </SessionGridHost>
                  ) : (
                    renderAgentConversation()
                  )
                ) : null}
                {snapshot && tab === 'trace' ? (
                  <div className="react-scroll-view">
                    <RunTrace snapshot={snapshot} runId={selectedRunId} onSelect={onOpenTrace} />
                  </div>
                ) : null}
                {snapshot && tab === 'artifacts' ? (
                  <div className="react-scroll-view">
                    <Collections
                      view="artifacts"
                      projects={snapshot.project ? [snapshot.project] : []}
                      sessionId={snapshot.session.id}
                      onOpenRun={(run: Run) => onOpenSession(run.sessionId, run.id)}
                    />
                  </div>
                ) : null}
              </Suspense>
            </div>
          </section>
        ) : null}
      </Suspense>
    </div>
  );
}
