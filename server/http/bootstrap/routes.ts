/**
 * @file 提供桌面工作台的初始快照和令牌。
 * @implementation 复用项目可用性及网关状态服务，通过窄端口读取隐藏会话集合、待处理工单数与插件快照，返回当前事件游标和有限的最近记录。声明会话时间线读取能力。
 * @updated 2027-01-01T21:45:00+08:00
 */
import { channelAssistantProjectId } from '#shared/channels/channels.js';
import {
  defaultPluginPreferences,
  type InstalledExternalPlugin,
  type PluginPreferences,
} from '#shared/plugins/index.js';
import { workspaceSessionId } from '#shared/workspace/workspace-location.js';
import type { GatewayService } from '#server/modules/gateway/index.js';
import type { ProjectService } from '#server/modules/projects/index.js';
import type { TerminalManager } from '#server/modules/terminal/index.js';
import { publicSession } from '#server/modules/sessions/index.js';
import type { Store } from '#server/store.js';
import { json } from '../response.js';
import type { RouteHandler } from '../types.js';

export interface BootstrapPluginSnapshot {
  readonly readPreferences: () => PluginPreferences;
  readonly listInstalled: () => InstalledExternalPlugin[];
}

export function createBootstrapRoutes({
  store,
  projects,
  gateway,
  csrfToken,
  sideChatEnabled = false,
  terminals,
  getHiddenSessionIds,
  countTicketsNeedingAttention,
  plugins,
}: {
  store: Pick<Store, 'cursor' | 'list' | 'workspaceLayout' | 'projectSessionRefs'>;
  projects: Pick<ProjectService, 'list'>;
  gateway: Pick<GatewayService, 'configInfo'>;
  csrfToken: string;
  sideChatEnabled?: boolean;
  terminals?: Pick<TerminalManager, 'capabilities'>;
  getHiddenSessionIds: () => Set<string>;
  countTicketsNeedingAttention: () => number;
  plugins?: BootstrapPluginSnapshot;
}): RouteHandler {
  return async ({ res, url, method }) => {
    if (url.pathname !== '/api/bootstrap' || method !== 'GET') return false;
    const projectList = await projects.list();
    const info = await gateway.configInfo();
    const hidden = getHiddenSessionIds();
    const sessions = store.list('sessions');
    for (const session of sessions) if (session.draft.codexOrigin?.pane) hidden.add(session.id);
    const referenced = new Set(store.projectSessionRefs.listAllSessionIds());
    const location = store.workspaceLayout.readLocation();
    const locationSession = location && workspaceSessionId(location);
    const lastSession = store.workspaceLayout.readLastSession();
    return json(res, {
      sessionTranscriptVersion: 1,
      csrfToken,
      cursor: store.cursor(),
      projects: projectList,
      workspaceLocation: locationSession && hidden.has(locationSession) ? undefined : location,
      workspaceLastSession: lastSession && hidden.has(lastSession) ? undefined : lastSession,
      sessions: sessions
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
      ticketsNeedsAttentionCount: countTicketsNeedingAttention(),
      capabilities: { ...info.capabilities, sideChat: sideChatEnabled },
      pluginPreferences: plugins?.readPreferences() ?? defaultPluginPreferences,
      installedPlugins: plugins?.listInstalled() ?? [],
      ...(terminals ? { terminalCapabilities: terminals.capabilities() } : {}),
    });
  };
}
