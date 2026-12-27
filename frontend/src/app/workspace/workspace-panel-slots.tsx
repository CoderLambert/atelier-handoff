/**
 * @file 构造工作区右栏的内置浏览器与终端面板插槽。
 * @implementation 通过 PanelHost 绑定清单定义，保持 Electron 桌面端浏览器折叠态与终端工作区目标约束不变。
 * @updated 2026-12-27T02:40:00-06:00
 */
import type { Project } from '@shared/types';
import type { Snapshot } from '@/api/types';
import type { PanelLayoutActions } from '@/panel-sdk';
import type { TerminalLaunchIntent } from '@features/terminal';
import { PanelHost } from '../panels/panel-host';
import { BUILTIN_PANEL_IDS, panels } from '../panels/registry';

export function buildWorkspacePanelSlots({
  previewProject,
  browserEnabled,
  browserActive,
  rightCollapsed,
  desktop,
  sessionId,
  project,
  terminalEnabled,
  terminalActive,
  expectedWorkspaceId,
  terminalCanCreate,
  snapshot,
  terminalLaunch,
  panelActions,
}: {
  previewProject?: string;
  browserEnabled: boolean;
  browserActive: boolean;
  rightCollapsed: boolean;
  desktop: boolean;
  sessionId?: string;
  project?: Project;
  terminalEnabled: boolean;
  terminalActive: boolean;
  expectedWorkspaceId?: string | null;
  terminalCanCreate: boolean;
  snapshot?: Snapshot;
  terminalLaunch?: TerminalLaunchIntent;
  panelActions: PanelLayoutActions;
}) {
  const browserPanel =
    previewProject && browserEnabled ? (
      <PanelHost
        definition={panels.browser}
        view={{
          instance: {
            instanceId: `browser:${previewProject}`,
            panelId: BUILTIN_PANEL_IDS.browser,
            target: { scope: 'project', projectId: previewProject },
          },
          visible: browserActive,
          collapsed: rightCollapsed,
          ...panelActions,
          desktop,
        }}
      />
    ) : null;

  const terminalPanel =
    sessionId && project && terminalEnabled ? (
      <PanelHost
        definition={panels.terminal}
        view={{
          instance: {
            instanceId: `terminal:${sessionId}`,
            panelId: BUILTIN_PANEL_IDS.terminal,
            target: { scope: 'session', projectId: project.id, sessionId },
          },
          visible: terminalActive,
          autoCreateWhenEmpty: true,
          ...panelActions,
          expectedWorkspaceId: expectedWorkspaceId ?? null,
          canCreate: terminalCanCreate,
          archived: snapshot?.session.status === 'archived',
          launch: terminalLaunch,
        }}
      />
    ) : null;

  return { browserPanel, terminalPanel };
}
