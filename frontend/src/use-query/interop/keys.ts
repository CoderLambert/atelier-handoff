/**
 * @file 定义引擎探测和协作记录的查询键。
 * @implementation 区分本机状态和按项目、会话隔离的引擎能力缓存，项目根与已绑定会话分开探测。
 * @updated 2027-01-01T21:32:00+08:00
 */
import type { LocalAction } from '@shared/sessions/interop/local';
import type { InteropEngine } from '@shared/sessions/interop/http';

const local = ['interop', 'local'] as const;
const scopes = ['interop', 'engines'] as const;
export const interopKeys = {
  local,
  localEngine: (engine?: LocalAction['engine']) => (engine ? ([...local, engine] as const) : local),
  scopes,
  engineScope: (engine?: InteropEngine['engine']) =>
    engine ? ([...scopes, engine] as const) : scopes,
  engines: (projectId: string, sessionId: string | undefined, engine: InteropEngine['engine']) =>
    [...scopes, engine, projectId, sessionId] as const,
  collaboration: (projectId: string, sessionId: string) =>
    ['interop', 'collaboration', projectId, sessionId] as const,
};
