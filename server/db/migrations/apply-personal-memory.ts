/**
 * @file 执行本机个人偏好及项目开关的 SQLite v36 迁移。
 * @implementation 读取发行包内的固定 SQL，由 Store 统一管理事务和版本检查。
 * @updated 2027-01-01T01:21:00+08:00
 */
import { readFileSync } from 'node:fs';

export function applyPersonalMemory(executeSql: (source: string) => unknown): void {
  executeSql(readFileSync(new URL('./0036-personal-memory.sql', import.meta.url), 'utf8'));
}
