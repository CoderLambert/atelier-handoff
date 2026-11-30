/**
 * @file 执行项目会话引用表迁移。
 * @implementation 从固定发行资源读取 v23 SQL，由 Store 在事务内创建 project_session_refs 并幂等回填有效项目会话引用。
 * @updated 2026-11-30T13:15:00+08:00
 */
import { readFileSync } from 'node:fs';

export function applyProjectSessionRefs(executeSql: (source: string) => unknown): void {
  executeSql(readFileSync(new URL('./0023-project-session-refs.sql', import.meta.url), 'utf8'));
}
