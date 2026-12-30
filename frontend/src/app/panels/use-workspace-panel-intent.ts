/**
 * @file 监听工作区待处理 UI 动作并分发至对应面板或视图。
 * @implementation 通过 panel manifest 查询插件 ID 与项目约束，使用 useEffectEvent 避免重复订阅导致动作丢失。
 * @updated 2026-12-27T02:40:00-06:00
 */
import { useEffect, useEffectEvent } from 'react';
import type { GitPanelTab, WorkbenchPanelId } from '@shared/actions';
import type { Project } from '@shared/types';
import { openSnippetStudio } from '../editor-extensions/snippet-studio-store';
import { buildPanelIntentPayload } from '../quick-actions/panel-action-runtime';
import { actions, useAppDispatch, useWorkspace, type View } from '../store';
import type { GitPanelFileTarget } from './git-board-request';
import { BUILTIN_PANEL_IDS, getPanelPluginId, HOST_PLUGIN_IDS } from './registry';

export function useWorkspacePanelIntent({
  sessionId,
  projects,
  currentProject,
  openView,
  pluginEnabled,
  openPanel,
}: {
  sessionId?: string;
  projects: readonly Project[];
  currentProject?: Project;
  openView?: (view: View) => void;
  pluginEnabled: (pluginId: string, projectId?: string | null) => boolean;
  openPanel: (
    panelId: WorkbenchPanelId,
    options?: {
      tab?: GitPanelTab;
      fileTarget?: GitPanelFileTarget;
      commitOid?: string;
      fallbackProject?: Project;
      projects?: readonly Project[];
      forceProject?: Project;
      skipAutoLaunch?: boolean;
    },
  ) => { projectId?: string };
}) {
  const dispatch = useAppDispatch();
  const pendingUiAction = useWorkspace((state) => state.workspace.uiAction);

  const handlePendingUiAction = useEffectEvent((pending: NonNullable<typeof pendingUiAction>) => {
    dispatch(actions.acknowledgeUiAction(pending.requestId));
    if (pending.sessionId !== sessionId) return;
    const { target } = pending;
    if (target.kind === 'snippet-studio') {
      openSnippetStudio({
        projectId: pending.projectId ?? currentProject?.id ?? null,
        initialLanguage: target.language,
        initialPackId: target.packId,
      });
      return;
    }
    if (target.kind === 'view') {
      if (
        target.view === 'schedules' &&
        !pluginEnabled(HOST_PLUGIN_IDS.schedules, pending.projectId ?? currentProject?.id)
      ) {
        return;
      }
      openView?.(target.view);
      return;
    }
    const panelPluginId = getPanelPluginId(target.panelId);
    const forcedProject = pending.projectId
      ? projects.find((item) => item.id === pending.projectId)
      : currentProject;
    const targetProjectId = pending.projectId ?? forcedProject?.id ?? currentProject?.id;
    if (!pluginEnabled(panelPluginId, targetProjectId)) return;
    const opened = openPanel(target.panelId, {
      tab: target.tab,
      fallbackProject: currentProject,
      projects,
      forceProject: forcedProject,
      skipAutoLaunch: Boolean(target.panelAction),
    });
    const resolvedProjectId = opened.projectId ?? forcedProject?.id ?? currentProject?.id;
    const canDispatchIntent =
      target.panelId !== BUILTIN_PANEL_IDS.schedule || Boolean(resolvedProjectId);
    const intentPayload = canDispatchIntent
      ? buildPanelIntentPayload(target.panelId, target.panelAction, {
          projectId: resolvedProjectId,
          sessionId,
        })
      : undefined;
    if (intentPayload) {
      dispatch(actions.requestPanelIntent(intentPayload));
    }
  });

  useEffect(() => {
    if (!pendingUiAction) return;
    handlePendingUiAction(pendingUiAction);
  }, [pendingUiAction]);
}
