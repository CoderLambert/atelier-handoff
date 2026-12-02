/**
 * @file 聚合会话与从消息派生的分支，支持置顶会话拆分以及按项目、任务处理状态与平铺模式构建侧栏会话树。
 * @implementation 使用来源 ID 组织会话层级，支持置顶区去重拆分、多维筛选与会话真实任务状态分桶。
 * @updated 2026-12-02T05:05:00-06:00
 */
import type { Project, RunStatus, Session } from '@shared/types';

export interface SessionNode {
  session: Session;
  children: SessionNode[];
  latestActivity: string;
  priorVersion: boolean;
}

export interface SessionFilterCriteria {
  readonly running?: boolean;
  readonly unread?: boolean;
  readonly scheduled?: boolean;
  readonly archivedOnly?: boolean;
  readonly activeSessionIds?: ReadonlySet<string>;
  readonly runStatusBySession?: ReadonlyMap<string, RunStatus>;
  readonly unseenOutcomes?: Readonly<Record<string, RunStatus | undefined>>;
  readonly selectedSessionId?: string;
}

export type SessionStatusBucket = RunStatus | 'idle' | 'archived';

const STATUS_BUCKET_ORDER: readonly SessionStatusBucket[] = [
  'awaiting_permission',
  'running',
  'queued',
  'stopping',
  'failed',
  'interrupted',
  'stopped',
  'completed',
  'idle',
  'archived',
];

function hasStructuredFilter(criteria?: SessionFilterCriteria): boolean {
  if (!criteria) return false;
  return Boolean(
    criteria.running || criteria.unread || criteria.scheduled || criteria.archivedOnly,
  );
}

function matchesStructuredFilter(session: Session, criteria?: SessionFilterCriteria): boolean {
  if (!criteria) return true;
  if (criteria.archivedOnly && session.status !== 'archived') return false;
  if (criteria.running && !criteria.activeSessionIds?.has(session.id)) return false;
  if (criteria.unread) {
    const hasUnseen =
      criteria.selectedSessionId !== session.id && Boolean(criteria.unseenOutcomes?.[session.id]);
    if (!hasUnseen) return false;
  }
  if (criteria.scheduled && session.origin !== 'schedule') return false;
  return true;
}

export function classifySessionStatusBucket(
  session: Session,
  {
    activeSessionIds,
    runStatusBySession,
    unseenOutcomes,
  }: {
    activeSessionIds?: ReadonlySet<string>;
    runStatusBySession?: ReadonlyMap<string, RunStatus>;
    unseenOutcomes?: Readonly<Record<string, RunStatus | undefined>>;
  },
): SessionStatusBucket {
  if (session.status === 'archived') return 'archived';
  const latestRunStatus = runStatusBySession?.get(session.id);
  if (latestRunStatus) return latestRunStatus;
  if (activeSessionIds?.has(session.id)) return 'running';
  const unseen = unseenOutcomes?.[session.id];
  if (unseen) return unseen;
  return 'idle';
}

export function buildSessionTree(
  sessions: readonly Session[],
  query: string,
  criteria?: SessionFilterCriteria,
): SessionNode[] {
  const byId = new Map(sessions.map((session) => [session.id, session]));
  function sourceOf(session: Session): Session | undefined {
    const source = session.fork && byId.get(session.fork.sourceSessionId);
    return source && source.id !== session.id && source.projectId === session.projectId
      ? source
      : undefined;
  }
  const latestRewindBySource = new Map<string, Session>();
  for (const session of byId.values()) {
    if (session.fork?.kind !== 'rewind') continue;
    const source = sourceOf(session);
    if (!source) continue;
    const previous = latestRewindBySource.get(source.id);
    if (
      !previous ||
      session.createdAt > previous.createdAt ||
      (session.createdAt === previous.createdAt && session.id > previous.id)
    )
      latestRewindBySource.set(source.id, session);
  }

  function parentOf(session: Session): Session | undefined {
    const replacement = latestRewindBySource.get(session.id);
    if (replacement) return replacement;
    // The newest version takes its predecessor's place. Other branches keep their origin.
    let version = session;
    const seen = new Set([session.id]);
    let source = sourceOf(version);
    while (source && latestRewindBySource.get(source.id)?.id === version.id) {
      if (seen.has(source.id)) return undefined;
      seen.add(source.id);
      version = source;
      source = sourceOf(version);
    }
    return source;
  }

  const rootSessions: Session[] = [];
  const childrenById = new Map<string, Session[]>();
  for (const session of byId.values()) {
    const parent = parentOf(session);
    if (!parent || parent.id === session.id) {
      rootSessions.push(session);
      continue;
    }
    const children = childrenById.get(parent.id);
    if (children) children.push(session);
    else childrenById.set(parent.id, [session]);
  }
  const visited = new Set<string>();
  const filter = query.trim().toLowerCase();
  const useStructuredFilter = hasStructuredFilter(criteria);
  const recentFirst = (a: SessionNode, b: SessionNode) =>
    b.latestActivity.localeCompare(a.latestActivity) || a.session.id.localeCompare(b.session.id);

  function visit(session: Session): SessionNode | undefined {
    if (visited.has(session.id)) return undefined;
    visited.add(session.id);
    const children = (childrenById.get(session.id) ?? []).flatMap((child) => visit(child) ?? []);
    const textMatch = !filter || session.title.toLowerCase().includes(filter);
    const criteriaMatch = !useStructuredFilter || matchesStructuredFilter(session, criteria);
    if (!(textMatch && criteriaMatch) && !children.length) return;
    children.sort(recentFirst);
    const latestChildActivity = children[0]?.latestActivity ?? '';
    return {
      session,
      children,
      priorVersion: latestRewindBySource.has(session.id),
      latestActivity:
        session.updatedAt > latestChildActivity ? session.updatedAt : latestChildActivity,
    };
  }

  const tree = rootSessions.flatMap((session) => visit(session) ?? []);
  // A malformed cycle has no natural root. Keep its sessions reachable once each.
  for (const session of byId.values()) {
    const node = visit(session);
    if (node) tree.push(node);
  }
  return tree.sort(recentFirst);
}

function collectSubtreeIds(node: SessionNode, out: Set<string>): void {
  out.add(node.session.id);
  for (const child of node.children) collectSubtreeIds(child, out);
}

function countTreeSessions(nodes: readonly SessionNode[]): number {
  let count = 0;
  for (const node of nodes) {
    count += 1 + countTreeSessions(node.children);
  }
  return count;
}

/**
 * Partition explicitly pinned root sessions (preserving their pinned order and nested branches)
 * away from the remaining sessions so each conversation appears once in the sidebar.
 */
export function partitionPinnedSessions(
  sessions: readonly Session[],
  projects: readonly Project[],
  pinnedSessionIds: readonly string[],
  query: string,
  criteria?: SessionFilterCriteria,
): {
  pinnedNodes: SessionNode[];
  remainingSessions: Session[];
} {
  if (!pinnedSessionIds.length || !sessions.length) {
    return { pinnedNodes: [], remainingSessions: [...sessions] };
  }
  const pinnedRank = new Map(pinnedSessionIds.map((id, index) => [id, index]));
  // Determine which full subtrees belong to pinned roots (unfiltered) so they are never duplicated below.
  const fullTree = buildSessionTree(sessions, '');
  const claimedIds = new Set<string>();
  for (const node of fullTree) {
    if (pinnedRank.has(node.session.id)) {
      collectSubtreeIds(node, claimedIds);
    }
  }
  if (!claimedIds.size) {
    return { pinnedNodes: [], remainingSessions: [...sessions] };
  }
  const pinnedSourceSessions = sessions.filter((session) => claimedIds.has(session.id));
  const filteredPinnedTree = buildFlatSessionTree(pinnedSourceSessions, projects, query, criteria);
  const pinnedNodes = filteredPinnedTree
    .filter((node) => pinnedRank.has(node.session.id))
    .sort((a, b) => (pinnedRank.get(a.session.id) ?? 0) - (pinnedRank.get(b.session.id) ?? 0));
  const remainingSessions = sessions.filter((session) => !claimedIds.has(session.id));
  return { pinnedNodes, remainingSessions };
}

export interface ProjectSessionGroup {
  projectId: string;
  project?: Project;
  nodes: SessionNode[];
  sessionCount: number;
  archivedCount: number;
  latestActivity: string;
}

/** Search a project name to show its full history; session matches keep their source chain. */
export function buildProjectSessionGroups(
  sessions: readonly Session[],
  projects: readonly Project[],
  query: string,
  criteria?: SessionFilterCriteria,
): ProjectSessionGroup[] {
  const byProject = new Map<string, Session[]>();
  const projectsById = new Map(projects.map((project) => [project.id, project]));
  for (const project of projectsById.values()) byProject.set(project.id, []);
  for (const session of sessions) {
    if (session.projectId === null) continue;
    const group = byProject.get(session.projectId);
    if (group) group.push(session);
    else byProject.set(session.projectId, [session]);
  }
  const filter = query.trim().toLowerCase();
  const activeFilter = hasStructuredFilter(criteria);
  return [...byProject]
    .flatMap(([projectId, entries]) => {
      const project = projectsById.get(projectId);
      const matchesProject =
        Boolean(filter) && Boolean(project?.name.toLowerCase().includes(filter));
      const nodes = buildSessionTree(entries, matchesProject ? '' : filter, criteria);
      if ((filter && !matchesProject && !nodes.length) || (activeFilter && !nodes.length)) {
        return [];
      }
      return [
        {
          projectId,
          project,
          nodes,
          sessionCount: activeFilter ? countTreeSessions(nodes) : entries.length,
          archivedCount: entries.filter((session) => session.status === 'archived').length,
          latestActivity: nodes[0]?.latestActivity ?? project?.createdAt ?? '',
        },
      ];
    })
    .sort(
      (a, b) =>
        b.latestActivity.localeCompare(a.latestActivity) || a.projectId.localeCompare(b.projectId),
    );
}

export interface StandaloneSessionGroup {
  nodes: SessionNode[];
  sessionCount: number;
  archivedCount: number;
}

/** Strictly collect only projectless sessions (projectId === null); never absorb orphan or assistant sessions. */
export function buildStandaloneSessionGroup(
  sessions: readonly Session[],
  query: string,
  criteria?: SessionFilterCriteria,
): StandaloneSessionGroup {
  const entries = sessions.filter((session) => session.projectId === null);
  const nodes = buildSessionTree(entries, query, criteria);
  const activeFilter = hasStructuredFilter(criteria);
  return {
    nodes,
    sessionCount: activeFilter ? countTreeSessions(nodes) : entries.length,
    archivedCount: entries.filter((session) => session.status === 'archived').length,
  };
}

export interface StatusSessionGroup {
  statusKey: SessionStatusBucket;
  nodes: SessionNode[];
  sessionCount: number;
  latestActivity: string;
}

/** Group all matching sessions by their canonical task processing status (RunStatus / idle / archived). */
export function buildStatusSessionGroups(
  sessions: readonly Session[],
  projects: readonly Project[],
  query: string,
  criteria?: SessionFilterCriteria,
): StatusSessionGroup[] {
  const filter = query.trim().toLowerCase();
  const projectNameById = new Map(projects.map((p) => [p.id, p.name.toLowerCase()]));
  const buckets = new Map<SessionStatusBucket, Session[]>();
  for (const key of STATUS_BUCKET_ORDER) buckets.set(key, []);

  for (const session of sessions) {
    const bucket = classifySessionStatusBucket(session, {
      activeSessionIds: criteria?.activeSessionIds,
      runStatusBySession: criteria?.runStatusBySession,
      unseenOutcomes: criteria?.unseenOutcomes,
    });
    buckets.get(bucket)?.push(session);
  }

  return STATUS_BUCKET_ORDER.flatMap((statusKey) => {
    const entries = buckets.get(statusKey) ?? [];
    if (!entries.length) return [];
    // Allow matching either session title or its project name in status view.
    const matchedEntries = filter
      ? entries.filter((session) => {
          if (session.title.toLowerCase().includes(filter)) return true;
          const projName = session.projectId ? projectNameById.get(session.projectId) : undefined;
          return Boolean(projName?.includes(filter));
        })
      : entries;
    const nodes = buildSessionTree(matchedEntries, '', criteria);
    if (!nodes.length) return [];
    return [
      {
        statusKey,
        nodes,
        sessionCount: countTreeSessions(nodes),
        latestActivity: nodes[0]?.latestActivity ?? '',
      },
    ];
  });
}

/** Build a single flat session tree across all projects and standalone sessions. */
export function buildFlatSessionTree(
  sessions: readonly Session[],
  projects: readonly Project[],
  query: string,
  criteria?: SessionFilterCriteria,
): SessionNode[] {
  const filter = query.trim().toLowerCase();
  if (!filter) return buildSessionTree(sessions, '', criteria);
  const projectNameById = new Map(projects.map((p) => [p.id, p.name.toLowerCase()]));
  const matchingProjectIds = new Set(
    [...projectNameById.entries()].filter(([, name]) => name.includes(filter)).map(([id]) => id),
  );
  if (!matchingProjectIds.size) return buildSessionTree(sessions, query, criteria);
  const matchedByProject = sessions.filter(
    (session) => session.projectId !== null && matchingProjectIds.has(session.projectId),
  );
  const otherSessions = sessions.filter(
    (session) => session.projectId === null || !matchingProjectIds.has(session.projectId),
  );
  const combined = [
    ...buildSessionTree(matchedByProject, '', criteria),
    ...buildSessionTree(otherSessions, query, criteria),
  ];
  return combined.sort(
    (a, b) =>
      b.latestActivity.localeCompare(a.latestActivity) || a.session.id.localeCompare(b.session.id),
  );
}

export function findSessionPath(nodes: SessionNode[], id: string | undefined): string[] {
  if (!id) return [];
  for (const { session, children } of nodes) {
    if (session.id === id) return [id];
    const path = findSessionPath(children, id);
    if (path.length) return [session.id, ...path];
  }
  return [];
}
