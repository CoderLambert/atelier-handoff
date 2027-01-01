/**
 * @file 定义项目桌面浏览器授权与云端轮次查询键。
 * @implementation 按项目隔离浏览器授权、云端任务快照及操作。
 * @updated 2027-01-01T12:00:00+08:00
 */
export const browserKeys = {
  desktopAccess: (projectId: string | undefined) => ['desktop-browser', projectId] as const,
  updateDesktopAccess: ['desktop-browser', 'update'] as const,
  launchCloudSessions: ['desktop-browser', 'cloud-sessions', 'launch'] as const,
  cloudTurns: (projectId: string) => ['desktop-browser', 'cloud-turns', projectId] as const,
};
