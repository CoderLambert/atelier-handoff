/**
 * @file 注册会话读取、生命周期、消息与附件路由。
 * @implementation 校验会话就绪和归属后仅投影绑定的引擎种类，原生线程和配置留在服务端。
 * @updated 2027-01-01T21:45:00+08:00
 */
import { z } from 'zod';
import { channelAssistantProjectId } from '#shared/channels/channels.js';
import { gitRestoreRequest } from '#shared/git/git-workbench.js';
import { AppError, type Session } from '#shared/types.js';
import type { DevelopmentWorktrees } from '#server/modules/git/index.js';
import {
  type createGetSessionSnapshot,
  type SessionLifecycle,
  publicSession,
  sessionForkRequest,
  type SessionForks,
} from '#server/modules/sessions/index.js';
import {
  listHiddenSessionIds,
  resolveConsumerRunScope,
  type WorkspaceRunScope,
} from '#server/modules/runs/index.js';
import type { Store } from '#server/store.js';
import { body } from '../body.js';
import { json, page } from '../response.js';
import type { RouteHandler, RouteRequest } from '../types.js';
import { sessionCreateInput, sessionUpdateInput } from './inputs.js';

export function createSessionRoutes({
  store,
  lifecycle,
  snapshot,
  forks,
  worktrees,
  messages,
  commands,
  attachments,
}: {
  store: Pick<
    Store,
    'get' | 'list' | 'sideChats' | 'projectSessionRefs' | 'repos' | 'gitWorktrees'
  >;
  lifecycle: SessionLifecycle;
  snapshot: ReturnType<typeof createGetSessionSnapshot>;
  forks: Pick<SessionForks, 'restoreLegacyAnchors'>;
  worktrees: Pick<DevelopmentWorktrees, 'sessionWorkspace'>;
  messages(request: RouteRequest, session: Session): Promise<boolean>;
  commands?(request: RouteRequest, session: Session): Promise<boolean>;
  attachments(request: RouteRequest, sessionId: string): Promise<boolean>;
}): RouteHandler {
  return async (request) => {
    const { req, res, url, parts, method } = request;
    if (parts[0] !== 'api' || parts[1] !== 'sessions') return false;
    if (parts.length === 2 && method === 'GET') {
      const hidden = listHiddenSessionIds(store);
      const query = (url.searchParams.get('query') || '').toLowerCase();
      const projectId = url.searchParams.get('projectId');
      const projectRefs =
        projectId && projectId !== channelAssistantProjectId
          ? new Set(store.projectSessionRefs.listSessionIdsByProject(projectId))
          : undefined;
      const referenced = projectId
        ? undefined
        : new Set(store.projectSessionRefs.listAllSessionIds());
      return json(
        res,
        page(
          store
            .list('sessions')
            .filter(
              (s) =>
                !s.creatingFork &&
                !s.draft.codexOrigin?.pane &&
                !hidden.has(s.id) &&
                (!query || s.title.toLowerCase().includes(query)) &&
                (projectId
                  ? projectRefs
                    ? projectRefs.has(s.id)
                    : s.projectId === projectId
                  : referenced?.has(s.id) === true ||
                    s.projectId === null ||
                    s.projectId === channelAssistantProjectId) &&
                (url.searchParams.get('includeArchived') === 'true' || s.status === 'active'),
            )
            .map(publicSession)
            .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
          url,
        ),
      );
    }
    if (parts.length === 2 && method === 'POST')
      return json(
        res,
        { session: await lifecycle.create(sessionCreateInput.parse(await body(req))) },
        201,
      );
    const id = parts[2];
    if (id === undefined) throw new AppError('NOT_FOUND', '记录不存在或已删除。', 404);
    if (parts.length === 4 && parts[3] === 'fork' && method === 'POST')
      return json(
        res,
        { session: await lifecycle.fork(id, sessionForkRequest.parse(await body(req))) },
        201,
      );
    const session = store.get('sessions', id);
    if (session.creatingFork)
      throw new AppError('FORK_NOT_READY', '分支仍在创建，请稍后重试。', 409, true);
    if (parts.length === 3 && method === 'GET') {
      const requestedProject = z
        .string()
        .min(1)
        .nullable()
        .parse(url.searchParams.get('projectId'));
      let scope: WorkspaceRunScope | undefined;
      try {
        const resolved = resolveConsumerRunScope(store, id, requestedProject ?? undefined);
        if (resolved.kind === 'workspace') scope = resolved;
      } catch (error) {
        if (requestedProject || !(error instanceof AppError) || error.code !== 'RUN_SCOPE_MISMATCH')
          throw error;
        // History remains readable when there is no unique current workspace.
      }
      const initial = snapshot(id);
      const project = scope && store.get('projects', scope.projectId);
      const restored =
        scope && project ? await forks.restoreLegacyAnchors({ ...initial, project, scope }) : false;
      const records = restored ? snapshot(id) : initial;
      const workspace = scope
        ? await worktrees.sessionWorkspace(records.session, scope)
        : undefined;
      store.get('sessions', id);
      const engine = store.repos.interop.binding(id)?.engine;
      return json(res, {
        ...records,
        ...(engine && { session: { ...records.session, engine } }),
        project: project ?? null,
        ...(workspace ? { workspace } : {}),
        ...(!scope || store.sideChats.get(id) ? { canFork: false } : {}),
      });
    }
    const hidden = store.sideChats.get(id)?.promoted === false;
    if (parts.length === 4 && parts[3] === 'upgrade-agent' && method === 'POST') {
      if (hidden)
        throw new AppError('SIDE_CHAT_AGENT_UNAVAILABLE', '未转正的侧聊不能绑定代理。', 409);
      const { revisionId } = z.object({ revisionId: z.string().uuid() }).parse(await body(req));
      return json(res, { session: lifecycle.upgradeAgent(id, revisionId) });
    }
    if (
      parts.length === 5 &&
      parts[3] === 'worktree' &&
      parts[4] === 'restore' &&
      method === 'POST'
    )
      return json(res, await lifecycle.restore(session, gitRestoreRequest.parse(await body(req))));
    if (parts.length === 3 && method === 'PATCH')
      return json(res, await lifecycle.update(id, sessionUpdateInput.parse(await body(req))));
    if (parts[3] === 'messages' || parts[3] === 'message-queue') return messages(request, session);
    if (parts[3] === 'commands' && commands && !hidden) return commands(request, session);
    if (parts[3] === 'attachments') return attachments(request, id);
    return false;
  };
}
