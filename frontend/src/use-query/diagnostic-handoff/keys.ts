/**
 * @file 隔离单次诊断预览与复查缓存。
 * @implementation 事件、项目、会话与路径共同限定目标，不用旧预览自动替换新选择。
 * @updated 2027-01-01T03:22:00+08:00
 */
export const handoffKeys = {
  targets: (event: string, project: string, session?: string) =>
    ['diagnostic-targets', event, project, session] as const,
  file: (event: string, project: string, path: string, verify: boolean) =>
    ['diagnostic-file', event, project, path, verify] as const,
};
