/**
 * @file 将单项目会话布局与工作台路由、工具偏好联动。
 * @implementation 路由定位已有标签，分栏动作只导航到可用会话，按项目持久化并保留未完成加载的引用。
 * @updated 2027-01-01T16:46:00+08:00
 */
import { useEffect, useMemo, useState } from 'react';
import type { Bootstrap } from '@/api/types';
import type { Project } from '@shared/types';
import type { useWorkspacePanel } from '@/app/panels/use-workspace-panel';
import {
  loadGrid,
  reduceGrid,
  saveGrid,
  selectGrid,
  type GridLayout,
  type GridAction,
  type GridContext,
} from './model';
import { useGridGit } from './tools/use-grid-git';

function routeGrid(layout: GridLayout, ctx: GridContext, id: string) {
  const current = reduceGrid(layout, { type: 'reconcile' }, ctx);
  if (selectGrid(current, ctx).focusedSessionId === id) return current;
  const root = current.root;
  if (root.kind === 'pane' && root.tabs.length <= 1 && ctx.sessionAccess(id) === 'available')
    return { ...current, root: { ...root, tabs: [id], active: id } };
  return reduceGrid(current, { type: 'open', paneId: current.focus, sessionId: id }, ctx);
}

export function useSessionGrid({
  draftProjectId,
  bootstrap,
  project,
  sessionId,
  openSession,
  openDraft,
  panel,
  gitEnabled,
  width,
}: {
  draftProjectId?: string;
  bootstrap?: Bootstrap;
  project?: Project;
  sessionId?: string;
  openSession: (id: string) => void;
  openDraft: (id: string) => Promise<void>;
  panel: ReturnType<typeof useWorkspacePanel>;
  gitEnabled: boolean;
  width: number;
}) {
  const sessions = useMemo(
    () => new Map(bootstrap?.sessions.map((s) => [s.id, s])),
    [bootstrap?.sessions],
  );
  const projectId = project?.id;
  const ctx = useMemo<GridContext | undefined>(
    () =>
      projectId
        ? {
            projectId,
            initialSessionId: sessionId,
            sessionAccess(id) {
              const s = sessions.get(id);
              if (!s) return bootstrap ? 'missing' : 'pending';
              return s.projectId === projectId && s.status === 'active' ? 'available' : 'denied';
            },
            gitAccess: (target) => (target.projectId === projectId ? 'available' : 'denied'),
          }
        : undefined,
    [sessions, projectId, sessionId, bootstrap],
  );
  const [state, setState] = useState<{ layout: GridLayout; route?: string }>();
  const base = useMemo(
    () => ctx && (state?.layout.projectId === ctx.projectId ? state.layout : loadGrid(ctx)),
    [ctx, state],
  );
  const layout = useMemo(() => {
    if (!ctx || !base) return;
    if (sessionId && (state?.route !== sessionId || state.layout.projectId !== projectId))
      return routeGrid(base, ctx, sessionId);
    return reduceGrid(base, { type: 'reconcile' }, ctx);
  }, [base, ctx, projectId, sessionId, state]);
  useEffect(() => {
    if (!layout) return;
    if (state?.layout !== layout || state.route !== sessionId)
      setState({ layout, route: sessionId });
  }, [layout, sessionId, state]);
  useEffect(() => {
    if (layout) saveGrid(layout);
  }, [layout]);
  const insufficient = useGridGit(panel, project, layout, gitEnabled, width, (git) =>
    setState((old) => {
      const current = old?.layout.projectId === projectId ? old?.layout : layout;
      return current ? { layout: { ...current, git }, route: old?.route } : old;
    }),
  );
  if (!ctx || !layout || !bootstrap) return;
  if (sessionId ? ctx.sessionAccess(sessionId) !== 'available' : draftProjectId !== ctx.projectId)
    return;
  if (!sessionId && selectGrid(layout, ctx).focusedSessionId) return;
  function dispatch(action: GridAction) {
    if (!ctx || !layout) return;
    const next = reduceGrid(layout, action, ctx);
    if (next === layout) return;
    const selected = selectGrid(next, ctx);
    setState({ layout: next, route: sessionId });
    if (selected.focusedSessionId && selected.focusedSessionId !== sessionId)
      openSession(selected.focusedSessionId);
    else if (!selected.focusedSessionId && sessionId) void openDraft(ctx.projectId);
  }
  return { layout, dispatch, insufficient, ctx, sessions, bootstrap, sessionId };
}
