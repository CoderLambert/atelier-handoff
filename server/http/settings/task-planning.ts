/**
 * @file 提供任务规划设置的读取和局部更新。
 * @implementation 按共享契约校验请求，经注入的事务与设置端口合并当前设置，单项恢复继承时删除对应模型覆盖。
 * @updated 2026-12-29T04:56:00-08:00
 */
import { AppError } from '#shared/errors.js';
import { taskPlanningPatchSchema, type TaskPlanningSettings } from '#shared/run/task-planning.js';
import { body } from '../body.js';
import { json } from '../response.js';
import type { RouteHandler } from '../types.js';

export interface TaskPlanningPreferencesPort {
  read(): TaskPlanningSettings;
  save(next: TaskPlanningSettings): TaskPlanningSettings;
}

export function createTaskPlanningRoutes(
  {
    preferences,
    transaction,
  }: {
    preferences: TaskPlanningPreferencesPort;
    transaction: <T>(fn: () => T) => T;
  },
  isShuttingDown: () => boolean,
): RouteHandler {
  return async ({ req, res, url, method }) => {
    if (url.pathname !== '/api/settings/task-planning') return false;
    if (method === 'GET') return json(res, preferences.read());
    if (method !== 'PATCH') return false;
    const patch = taskPlanningPatchSchema.parse(await body(req));
    if (isShuttingDown()) throw new AppError('SHUTTING_DOWN', '服务正在关闭。', 503);
    const saved = transaction(() => {
      const current = preferences.read();
      const { modelOverride } = patch;
      if (modelOverride) {
        const { model, mode } = modelOverride;
        current.modelOverrides = current.modelOverrides.filter((entry) => entry.model !== model);
        if (mode !== null) current.modelOverrides.push({ model, mode });
      }
      if (patch.mode !== undefined) current.mode = patch.mode;
      if (patch.prompt !== undefined) current.prompt = patch.prompt;
      if (patch.taskGraph !== undefined) {
        if (patch.taskGraph) current.taskGraph = true;
        else delete current.taskGraph;
      }
      return preferences.save(current);
    });
    return json(res, saved);
  };
}
