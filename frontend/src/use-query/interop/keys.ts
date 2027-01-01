/**
 * @file 定义引擎探测和协作记录的查询键。
 * @implementation 区分本机状态和按项目、会话隔离的引擎能力缓存，项目根与已绑定会话分开探测。
 * @updated 2027-01-01T13:39:00+08:00
 */
const scopes = ['interop', 'engines'] as const;
export const interopKeys = {
  local: ['interop', 'local'] as const,
  scopes,
  engines: (projectId: string, sessionId?: string) => [...scopes, projectId, sessionId] as const,
  collaboration: (projectId: string, sessionId: string) =>
    ['interop', 'collaboration', projectId, sessionId] as const,
};
