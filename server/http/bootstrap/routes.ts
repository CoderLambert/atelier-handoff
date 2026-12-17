/**
 * @file 提供桌面工作台的初始快照和令牌。
 * @implementation 复用项目可用性及网关状态服务，返回当前事件游标和有限的最近记录。
 * @updated 2026-12-07T07:09:00-06:00
 */
import { channelAssistantProjectId } from '#shared/channels/channels.js';
import { defaultPluginPreferences } from '#shared/plugins/index.js';
import { workspaceSessionId } from '#shared/workspace/workspace-location.js';
import type { GatewayService } from '#server/modules/gateway/index.js';
import type { ProjectService } from '#server/modules/projects/index.js';
import type { TerminalManager } from '#server/modules/terminal/index.js';
import { listHiddenSessionIds } from '#server/infra/store/scope-providers.js';
import { publicSession } from '#server/modules/sessions/index.js';
import type { Store } from '#server/store.js';
import { json } from '../response.js';
import type { RouteHandler } from '../types.js';

export function createBootstrapRoutes({
  store,
  projects,
  gateway,
  csrfToken,
  sideChatEnabled = false,
  terminals,
}: {
  store: Pick<
    Store,
    'cursor' | 'list' | 'workspaceLayout' | 'sideChats' | 'projectSessionRefs' | 'repos'
  >;
  projects: Pick<ProjectService, 'list'>;
  gateway: Pick<GatewayService, 'configInfo'>;
  csrfToken: string;
  sideChatEnabled?: boolean;
  terminals?: Pick<TerminalManager, 'capabilities'>;
}): RouteHandler {
  return async ({ res, url, method }) => {
    if (url.pathname !== '/api/bootstrap' || method !== 'GET') return false;
    const projectList = await projects.list();
    const info = await gateway.configInfo();
    const hidden = listHiddenSessionIds(store);
    const referenced = new Set(store.projectSessionRefs.listAllSessionIds());
    const location = store.workspaceLayout.readLocation();
    const locationSession = location && workspaceSessionId(location);
    const lastSession = store.workspaceLayout.readLastSession();
    return json(res, {
      csrfToken,
      cursor: store.cursor(),
      projects: projectList,
      workspaceLocation: locationSession && hidden.has(locationSession) ? undefined : location,
      workspaceLastSession: lastSession && hidden.has(lastSession) ? undefined : lastSession,
      sessions: store
        .list('sessions')
        .filter(
          (session) =>
            !session.creatingFork &&
            !hidden.has(session.id) &&
            (referenced.has(session.id) ||
              session.projectId === null ||
              session.projectId === channelAssistantProjectId),
        )
        .map(publicSession)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
      runs: store
        .list('runs')
        .filter((run) => !hidden.has(run.sessionId))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, 100),
      artifacts: store
        .list('artifacts')
        .filter((item) => !hidden.has(item.sessionId))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, 100),
      ...info,
      ticketsNeedsAttentionCount: store.repos.tickets.countNeedsAttention(),
      capabilities: { ...info.capabilities, sideChat: sideChatEnabled },
      pluginPreferences: store.repos.plugins?.readPreferences() ?? defaultPluginPreferences,
      installedPlugins: store.repos.plugins?.listInstalled() ?? [],
      ...(terminals ? { terminalCapabilities: terminals.capabilities() } : {}),
    });
  };
}
