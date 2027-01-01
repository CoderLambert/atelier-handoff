/**
 * @file 组合原生会话和跨引擎委派仓储。
 * @implementation 复用 Store 的唯一连接，按显式操作对外提供绑定与收件箱。
 * @updated 2027-01-01T02:32:42+08:00
 */
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { bindingRepository } from './binding.js';
import { delegationRepository } from './delegation.js';

export function createInteropRepository(db: BetterSQLite3Database) {
  const { currentBinding, ...bindings } = bindingRepository(db);
  return { ...bindings, ...delegationRepository(db, currentBinding) };
}
