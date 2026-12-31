/**
 * @file 管理可选记忆服务的运行时生命周期。
 * @implementation 用同一 Store 创建项目学习、任务复盘与 Skill 使用监听，关停时统一解除订阅并取消学习。
 * @updated 2027-01-01T02:20:00+08:00
 */
import type { Store } from '#server/store.js';
import { bindMemoryLearning } from './learning/runtime.js';
import { bindSkillUsage } from './curator/usage.js';
import { createExperienceService } from './experience/service.js';
export function bindRunMemory(
  store: Store,
  gateway: Parameters<typeof bindMemoryLearning>[1],
  verify: Parameters<typeof createExperienceService>[1],
) {
  const learning = bindMemoryLearning(store, gateway);
  const experience = createExperienceService(store, verify);
  const stopUsage = bindSkillUsage(store);
  return {
    learning,
    experience,
    close() {
      stopUsage();
      experience.close();
      learning.shutdown();
    },
  };
}
