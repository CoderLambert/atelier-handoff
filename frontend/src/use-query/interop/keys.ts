/**
 * @file 定义引擎探测和协作记录的查询键。
 * @implementation 按工作区和当前会话隔离缓存，项目根与已绑定会话分开探测。
 * @updated 2027-01-01T09:44:43+08:00
 */
export const interopKeys = {
  engines: (projectId: string, sessionId?: string) =>
    ['interop', 'engines', projectId, sessionId] as const,
  collaboration: (projectId: string, sessionId: string) =>
    ['interop', 'collaboration', projectId, sessionId] as const,
};
