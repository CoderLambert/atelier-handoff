/**
 * @file 派生工作区当前活动项目、会话草稿、运行状态与插件解析上下文。
 * @implementation 集中 bootstrap、session snapshot 与 activeProjectId 解析逻辑，避免 workspace.tsx 堆叠状态派生代码。按能力选择窗口读取或兼容快照。
 * @updated 2027-01-01T13:42:28+08:00
 */
import { syncPluginThemes } from '@/theme/plugin-themes';
import { useCallback, useEffect, type RefObject } from 'react';
import type { Bootstrap } from '@/api/types';
import { standaloneDraftKey } from '../drafts';
import { useWorkbenchPlugins } from '../plugins';
import { useWorkspaceTranscript } from '@/use-query/sessions/use-workspace-transcript';
import { resolveWorkspaceActiveProjectId } from './use-plugin-fallback-guard';
import { HOST_PLUGIN_IDS } from '../panels/registry';

const activeRunStatuses = new Set(['queued', 'running', 'awaiting_permission', 'stopping']);

export function useWorkspaceContext({
  bootstrap,
  sessionId,
  draftProjectId,
  contextProjectId,
  trace,
  view,
  openBrowserRef,
  browserDisabledMessage,
}: {
  bootstrap?: Bootstrap;
  sessionId?: string;
  draftProjectId?: string;
  contextProjectId?: string;
  trace?: string;
  view: string;
  openBrowserRef: RefObject<(() => void) | undefined>;
  browserDisabledMessage: string;
}) {
  const standaloneDraft = draftProjectId === standaloneDraftKey;
  const draftProject = standaloneDraft
    ? undefined
    : bootstrap?.projects.find(({ id }) => id === draftProjectId);

  const session = useWorkspaceTranscript(bootstrap, sessionId, contextProjectId);
  const snapshot = session.data;
  const selectedRun =
    snapshot?.runs.find((run) => run.id === trace) ??
    snapshot?.runs.find((run) => activeRunStatuses.has(run.status)) ??
    snapshot?.runs.at(-1);
  const sessionProjectId = bootstrap?.sessions.find((item) => item.id === sessionId)?.projectId;
  const activeProjectId = resolveWorkspaceActiveProjectId({
    snapshotProjectId: snapshot?.project?.id,
    draftProjectId: draftProject?.id,
    sessionProjectId,
    contextProjectId,
    fallbackProjectId: bootstrap?.projects[0]?.id,
  });
  const project =
    snapshot?.project ??
    draftProject ??
    bootstrap?.projects.find((item) => item.id === activeProjectId) ??
    bootstrap?.projects[0];
  const previewProject = view === 'chat' ? project?.id : undefined;
  const desktop = Boolean(window.atelierDesktop);
  const nativeExecution = bootstrap?.capabilities.nativeExecution === true;
  const workbenchPlugins = useWorkbenchPlugins({
    bootstrap,
    activeProjectId,
  });
  const { plugins } = workbenchPlugins;
  const catalogReady = Boolean(bootstrap);
  useEffect(() => {
    if (!catalogReady) return;
    syncPluginThemes(
      plugins.flatMap(({ enabled, installed }) =>
        enabled && installed
          ? (installed.manifest.contributes.orcaThemes ?? []).map((theme) => ({
              key: installed.id + '/' + theme.id,
              plugin: installed.manifest.name,
              theme,
            }))
          : [],
      ),
    );
  }, [catalogReady, plugins]);
  const { isPluginEnabled } = workbenchPlugins;
  const isStreamingRun = snapshot?.runs.some((r) => activeRunStatuses.has(r.status)) ?? false;

  const snapshotProjectId = snapshot?.project?.id;
  const handleOpenDesktopLink = useCallback(
    async (url: string, destination: 'internal' | 'external') => {
      const bridge = window.atelierDesktop;
      if (!bridge || !snapshotProjectId) throw new Error(browserDisabledMessage);
      const openInternally = destination === 'internal' && isPluginEnabled(HOST_PLUGIN_IDS.browser);
      if (openInternally) openBrowserRef.current?.();
      await bridge.command(snapshotProjectId, openInternally ? 'open-tab' : 'open-external', url);
    },
    [browserDisabledMessage, isPluginEnabled, openBrowserRef, snapshotProjectId],
  );

  return {
    standaloneDraft,
    draftProject,
    session,
    snapshot,
    selectedRun,
    activeProjectId,
    project,
    previewProject,
    desktop,
    nativeExecution,
    workbenchPlugins,
    isPluginEnabled,
    isStreamingRun,
    handleOpenDesktopLink,
  };
}
