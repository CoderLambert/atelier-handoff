/**
 * @file 解析会话工具面板与背景内容路由。
 * @implementation Browser 与 Terminal 共用同会话返回白名单，兼容旧 Browser 历史记录。
 * @updated 2026-11-26T01:00:00+08:00
 */
import { isWorkspaceLocation, workspaceSessionId } from '@shared/workspace/workspace-location';
export type RoutePanel = 'browser' | 'terminal' | 'side-chat';
export function panelLocation(
  pathname: string,
  sessionId: string | undefined,
  state: {
    workspacePanelReturn?: string;
    workspaceBrowserReturn?: string;
  },
) {
  const routePanel: RoutePanel | undefined = pathname.endsWith('/browser')
    ? 'browser'
    : pathname.endsWith('/terminal')
      ? 'terminal'
      : pathname.endsWith('/side-chat')
        ? 'side-chat'
        : undefined;
  const candidate = state.workspacePanelReturn ?? state.workspaceBrowserReturn;
  const returnPath =
    candidate &&
    isWorkspaceLocation(candidate) &&
    workspaceSessionId(candidate) === sessionId &&
    !candidate.endsWith('/browser') &&
    !candidate.endsWith('/terminal') &&
    !candidate.endsWith('/side-chat')
      ? candidate
      : undefined;
  return {
    routePanel,
    contentPath: routePanel ? (returnPath ?? `/sessions/${sessionId}`) : pathname,
  };
}
