/**
 * @file 将项目学习绑定到当前运行时和网关。
 * @implementation 仅在项目有效且个人默认项可用时读取个人选项，写操作通过 Store 同步事务完成。
 * @updated 2027-01-01T01:48:00+08:00
 */
import type { Store } from '#server/store.js';
import { reviewModel } from '../review-model.js';
import { createMemoryLearning } from './service.js';

export function bindMemoryLearning(store: Store, gateway: Parameters<typeof reviewModel>[0]) {
  return createMemoryLearning(
    store.repos.memoryLearning,
    (id) => {
      const profile = store.repos.personalMemory.read(id);
      return profile?.enabled ? profile.choices : [];
    },
    () => reviewModel(gateway),
    Date.now,
    8000,
    (fn) => store.transaction(fn),
  );
}
