/**
 * @file 提供工作区路由解析、启动恢复、删会话回退与布局覆盖的纯状态流转。
 * @implementation 纯函数处理布局覆盖、设置分区与视图判定；启动时依次验证保存路径、服务端和本地会话，再回退到默认会话。
 * @updated 2027-01-01T19:40:00+08:00
 */
import {
  allBuiltinPluginManifests,
  findPluginManifest,
  isPluginEnabled,
  resolveEnabledWorkspaceFallbackPath,
  toRuntimePluginManifest,
  type InstalledExternalPlugin,
  type PluginPreferences,
} from '@shared/plugins';
import type { Project, Session } from '@shared/types';
import { initialWorkspaceLayout, type WorkspaceLayout } from '@shared/workspace/workspace-layout';
import { isWorkspaceLocation, workspaceSessionId } from '@shared/workspace/workspace-location';
import { sessionSwitchItems } from '../session/switcher-model';
import type { Tab, View } from '../store';
import type { SettingsSection } from '../types';

export const collectionPaths = {
  runs: '/runs',
  artifacts: '/artifacts',
  extensions: '/extensions',
  agents: '/agents',
  schedules: '/schedules',
} as const;

export const settingsPaths = {
  models: '/settings/models',
  engines: '/settings/engines',
  voice: '/settings/voice',
  'task-planning': '/settings/task-planning',
  layout: '/settings/layout',
  shortcuts: '/settings/shortcuts',
  plugins: '/settings/plugins',
  notifications: '/settings/notifications',
  channels: '/settings/channels',
  diagnostics: '/settings/diagnostics',
} as const;

export function currentView(pathname: string): View {
  if (pathname.startsWith('/settings/')) return 'settings';
  return (
    (Object.keys(collectionPaths) as (keyof typeof collectionPaths)[]).find(
      (view) => collectionPaths[view] === pathname,
    ) ?? 'chat'
  );
}

export function sessionTab(contentPath: string, sessionId?: string): Tab {
  if (contentPath.includes('/trace')) return 'trace';
  if (sessionId && contentPath.endsWith('/artifacts')) return 'artifacts';
  return 'conversation';
}

export function settingsSection(pathname: string): SettingsSection {
  if (pathname === settingsPaths.engines) return 'engines';
  if (pathname === settingsPaths.voice) return 'voice';
  if (pathname === settingsPaths['task-planning']) return 'task-planning';
  if (pathname === settingsPaths.layout) return 'layout';
  if (pathname === settingsPaths.shortcuts) return 'shortcuts';
  if (pathname === settingsPaths.plugins) return 'plugins';
  if (pathname === settingsPaths.notifications) return 'notifications';
  if (pathname === settingsPaths.channels) return 'channels';
  if (pathname === settingsPaths.diagnostics) return 'diagnostics';
  return 'models';
}

export type InitialWorkspaceRoute =
  | { kind: 'replace-raw'; path: string }
  | { kind: 'session'; sessionId: string; openProjects: boolean }
  | { kind: 'sessions'; openProjects: boolean };

export function resolveInitialWorkspaceRoute(
  ready: {
    workspaceLocation?: string | null;
    workspaceLastSession?: string | null;
    sessions: readonly (Pick<Session, 'id' | 'status'> & { projectId?: string | null })[];
    projects: readonly unknown[];
    pluginPreferences?: PluginPreferences;
    installedPlugins?: readonly InstalledExternalPlugin[];
  },
  rememberedSessionId?: string | null,
): InitialWorkspaceRoute {
  const saved = ready.workspaceLocation;
  const savedId = saved ? workspaceSessionId(saved) : undefined;
  const savedSession = savedId ? ready.sessions.find(({ id }) => id === savedId) : undefined;
  if (saved && isWorkspaceLocation(saved) && (!savedId || Boolean(savedSession))) {
    const externalManifests = (ready.installedPlugins ?? []).map(toRuntimePluginManifest);
    const manifests = [...allBuiltinPluginManifests, ...externalManifests];
    const fallback = resolveEnabledWorkspaceFallbackPath(
      saved,
      (pluginId) => {
        const manifest = findPluginManifest(pluginId, externalManifests);
        if (!manifest) return false;
        return isPluginEnabled(manifest, ready.pluginPreferences, savedSession?.projectId);
      },
      manifests,
    );
    if (!fallback) {
      return { kind: 'replace-raw', path: saved };
    }
    if (fallback.startsWith('/sessions/') && savedSession) {
      return { kind: 'replace-raw', path: fallback };
    }
  }
  const restored =
    ready.sessions.find(({ id }) => id === ready.workspaceLastSession) ??
    ready.sessions.find(({ id }) => id === rememberedSessionId) ??
    ready.sessions.find(({ status }) => status === 'active') ??
    ready.sessions[0];
  const openProjects = ready.projects.length === 0;
  if (restored) {
    return { kind: 'session', sessionId: restored.id, openProjects };
  }
  return { kind: 'sessions', openProjects };
}

export function selectSessionAfterDelete(
  sessions: readonly Pick<Session, 'id' | 'projectId' | 'status'>[],
  deleted: Pick<Session, 'id' | 'projectId'>,
): string | undefined {
  const remaining = sessions.filter(({ id }) => id !== deleted.id);
  const next =
    remaining.find((item) => item.projectId === deleted.projectId && item.status === 'active') ??
    remaining[0];
  return next?.id;
}

export interface PendingLayoutOverride {
  requestId: number;
  layout: WorkspaceLayout;
}

export function applyLayoutOverride(
  current: PendingLayoutOverride | undefined,
  layout: WorkspaceLayout,
): PendingLayoutOverride {
  return { requestId: (current?.requestId ?? 0) + 1, layout };
}

export function releaseLayoutOverride(
  current: PendingLayoutOverride | undefined,
  requestId: number,
): PendingLayoutOverride | undefined {
  return current?.requestId === requestId ? undefined : current;
}

export function resolveWorkspaceLayout(
  override: PendingLayoutOverride | undefined,
  serverLayout: WorkspaceLayout | undefined,
): WorkspaceLayout {
  return override?.layout ?? serverLayout ?? initialWorkspaceLayout;
}

export function composerSession(
  bootstrap: { sessions: readonly Session[]; projects: readonly Project[] } | undefined,
  sessionId?: string,
  lastId?: string | null,
) {
  if (!bootstrap) return;
  const { sessions, projects } = bootstrap;
  if (sessionId) return sessions.find(({ id }) => id === sessionId);
  return (
    sessions.find(({ id, status }) => id === lastId && status === 'active') ??
    sessionSwitchItems(sessions, projects, '').find(({ session }) => session.status === 'active')
      ?.session
  );
}
