/**
 * @file 构建定时任务右栏面板的视图属性与请求类型。
 * @implementation 从 use-workspace-panel 拆出纯函数视图构造，保持宿主 hook 职责聚焦。
 * @updated 2026-12-27T02:40:00-06:00
 */
import type { Project, Session } from '@shared/types';
import type { PanelInstance, PanelViewProps, ProjectPanelTarget } from '@/panel-sdk';
import { BUILTIN_PANEL_IDS } from './registry';

export interface SchedulePanelRequest {
  instance: PanelInstance<typeof BUILTIN_PANEL_IDS.schedule, ProjectPanelTarget>;
  projectId: string;
  taskId?: string;
}

export function buildSchedulePanelView(
  schedule: SchedulePanelRequest,
  layoutActions: Pick<
    PanelViewProps,
    'expanded' | 'expandable' | 'onRequestHide' | 'onRequestExpand'
  >,
  projects: readonly Project[],
  sessions: readonly Session[],
  onOpenSession: (id: string) => void,
  onDeleted: () => void,
) {
  return {
    instance: schedule.instance,
    visible: true,
    ...layoutActions,
    panel: {
      projectId: schedule.projectId,
      initialTaskId: schedule.taskId,
      projects,
      sessions,
      onOpenSession,
      onDeleted,
    },
  };
}
