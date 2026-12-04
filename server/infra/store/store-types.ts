/**
 * @file 定义 Store 最小结构化契约接口，供运行恢复与实时规划用例引用。
 * @implementation 基于 WorkbenchRepositories 与共享记录表定义只读/写入签名，打破 server/store.ts 与 runs 域的循环依赖。
 * @updated 2026-12-04T08:55:00Z
 */
import type { RunEvent, Table, Tables } from '#shared/types.js';
import type { WorkbenchRepositories } from '#server/db/connection.js';

export interface StoreContract {
  readonly repos: WorkbenchRepositories;
  readonly gitWorktrees: WorkbenchRepositories['gitWorktrees'];
  readonly sideChats: WorkbenchRepositories['sideChats'];
  transaction<T>(work: () => T): T;
  get<K extends Table>(table: K, id: string): Tables[K];
  update<K extends Table>(table: K, id: string, changes: Partial<Tables[K]>): Tables[K];
  event(
    runId: string,
    sessionId: string,
    type: string,
    payload?: Record<string, unknown>,
  ): RunEvent;
}
