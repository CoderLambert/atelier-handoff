/**
 * @file 定义侧边栏会话列表组件的属性接口。
 * @implementation 剥离 SidebarSessionListProps 完整接口定义，保持 session-list.tsx 聚焦渲染与交互编排。
 * @updated 2026-12-03T23:35:00-06:00
 */
import type { Project, Run, RunStatus, Session } from '@shared/types';
import type { DropPosition, SidebarPreferences } from '@/features/sidebar/sidebar-preferences';
import type { SessionAction } from './session-menu';
import type { ActiveSessionDrag } from './session-row';

export interface SidebarSessionListProps {
  readonly prefs: SidebarPreferences;
  readonly project?: Project;
  readonly knownProjects: readonly Project[];
  readonly sessions?: readonly Session[];
  readonly sessionsFailed: boolean;
  readonly selected: string | undefined;
  readonly filter: string;
  readonly treeId: string;
  readonly numberFormat: Intl.NumberFormat;
  readonly bySession: ReadonlyMap<string, Run>;
  readonly activeSessionIds: ReadonlySet<string>;
  readonly unseenOutcomes: Readonly<Record<string, RunStatus | undefined>>;
  readonly expandedLists: ReadonlySet<string>;
  readonly closedBranches: ReadonlyMap<string, string | undefined>;
  readonly closedProjects: ReadonlyMap<string, string | undefined>;
  readonly runStatus: Readonly<Partial<Record<RunStatus | 'idle', string>>>;
  readonly menuBoundary: HTMLElement | null;
  readonly now: Date;
  readonly activeProjectDragId: string | null;
  readonly activeSessionDrag: ActiveSessionDrag | null;
  readonly dragClearSeq: number;
  readonly onRetrySessions: () => void;
  readonly onProjects: () => void;
  readonly onNew: () => void;
  readonly onNewProject?: (id: string) => void;
  readonly onNewStandalone?: () => void;
  readonly onSession: (id: string) => void;
  readonly onSessionAction?: (type: SessionAction, session: Session) => void;
  readonly onToggleBranch: (sessionId: string, expanded: boolean) => void;
  readonly onToggleProject: (projectId: string, expanded: boolean) => void;
  readonly onToggleListExpanded: (groupId: string) => void;
  readonly onProjectDragStart: (projectId: string) => void;
  readonly onSessionDragStart: (drag: ActiveSessionDrag) => void;
  readonly onDragEndAll: () => void;
  readonly onReorderProject: (
    visibleProjectIds: readonly string[],
    draggedId: string,
    targetId: string,
    position: DropPosition,
  ) => void;
  readonly onReorderPinned: (
    visiblePinnedIds: readonly string[],
    draggedId: string,
    targetId: string,
    position: DropPosition,
  ) => void;
  readonly onMovePinned: (
    visiblePinnedIds: readonly string[],
    sessionId: string,
    direction: 'up' | 'down',
  ) => void;
  readonly onReorderSession: (
    groupId: string,
    visibleRootIds: readonly string[],
    draggedId: string,
    targetId: string,
    position: DropPosition,
  ) => void;
  readonly onPinSession: (groupId: string, sessionId: string) => void;
  readonly onUnpinSession: (groupId: string, sessionId: string) => void;
  readonly onMoveSession: (
    groupId: string,
    visibleRootIds: readonly string[],
    sessionId: string,
    direction: 'up' | 'down',
  ) => void;
  readonly onResetGroupOrder: (groupId: string) => void;
}
