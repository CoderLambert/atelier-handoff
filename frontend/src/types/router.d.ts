/**
 * @file 前端路由状态扩展类型声明。
 * @implementation 集中扩展 TanStack Router 的 HistoryState。
 * @updated 2027-01-01T03:15:15+08:00
 */
declare module '@tanstack/react-router' {
  interface HistoryState {
    workspaceBrowserReturn?: string;
    workspacePanelReturn?: string;
    workspaceSettingsOrigin?: { sessionId: string; projectId: string };
  }
}

export {};
