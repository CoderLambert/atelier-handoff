/**
 * @file 宿主个人偏好与项目规则复核路由。
 * @implementation 组合历史回忆、知识整理、Skill 提炼、个人偏好、项目学习、任务经验与规则复核，保存前复核作用域。
 * @updated 2027-01-01T02:25:00+08:00
 */
import { historyQuerySchema, historySourceSchema } from '#shared/memory/history.js';
import { curatorActionSchema } from '#shared/memory/curator.js';
import { skillEvolutionActionSchema } from '#shared/memory/skill-evolution.js';
import { learningActionSchema } from '#shared/memory/learning.js';
import { experienceActionSchema } from '#shared/memory/experience.js';
import type { ExperienceService, MemoryLearning } from '#server/modules/memory/index.js';
import { z } from 'zod';
import { AppError } from '#shared/errors.js';
import { savePersonalMemorySchema } from '#shared/memory/personal.js';
import {
  createSkillEvolution,
  createCurator,
  createHistoryRecall,
  createPersonalMemoryService,
  createProjectPreview,
} from '#server/modules/memory/index.js';
import { withClientDisconnect } from '../disconnect.js';
import { body } from '../body.js';
import { json } from '../response.js';
import { createReviewRoutes } from './review-routes.js';
import type { RouteHandler } from '../types.js';

export function createMemoryRoutes(
  deps: Parameters<typeof createProjectPreview>[0] &
    Parameters<typeof createReviewRoutes>[0] &
    Parameters<typeof createSkillEvolution>[0] & {
      store: Parameters<typeof createPersonalMemoryService>[0] & {
        repos: Pick<import('#server/store.js').Store['repos'], 'memoryLearning'>;
      };
      memory: { learning: MemoryLearning; experience: ExperienceService };
      isShuttingDown: () => boolean;
    },
  resolveProjectRoot: (id: string) => string | null,
): RouteHandler {
  const service = createPersonalMemoryService(deps.store);
  const preview = createProjectPreview(deps);
  const history = createHistoryRecall(deps.store);
  const curator = createCurator(deps);
  const evolution = createSkillEvolution(deps);
  const reviews = createReviewRoutes(deps);
  return async (context) => {
    const { req, res, parts, method } = context;
    const projectId = parts[2];
    if (
      parts[0] !== 'api' ||
      parts[1] !== 'projects' ||
      !projectId ||
      (parts[3] !== 'personal-memory' &&
        parts[3] !== 'memory-review' &&
        parts[3] !== 'memory-learning' &&
        parts[3] !== 'memory-experience' &&
        parts[3] !== 'memory-history' &&
        parts[3] !== 'memory-curator' &&
        parts[3] !== 'memory-skills')
    )
      return false;
    const check = () => {
      if (deps.isShuttingDown()) throw new AppError('SHUTTING_DOWN', '运行时正在关闭。', 503);
      if (!resolveProjectRoot(projectId)) throw new AppError('NOT_FOUND', '项目不存在。', 404);
    };
    check();
    if (parts[3] === 'memory-history') {
      if (
        method !== 'POST' ||
        (parts.length !== 4 && !(parts.length === 5 && parts[4] === 'source'))
      )
        return false;
      const data = await body(req, 4096);
      check();
      return json(
        res,
        parts.length === 4
          ? history.search(projectId, historyQuerySchema.parse(data))
          : history.verify(projectId, historySourceSchema.parse(data)),
      );
    }
    if (parts[3] === 'memory-curator') {
      if (parts.length !== 4 || (method !== 'GET' && method !== 'PUT')) return false;
      const action =
        method === 'PUT' ? curatorActionSchema.parse(await body(req, 4096)) : undefined;
      check();
      return withClientDisconnect(res, async (signal) => {
        const report = action
          ? await curator.apply(projectId, action, signal)
          : await curator.read(projectId, signal);
        check();
        return json(res, report);
      });
    }
    if (parts[3] === 'memory-skills') {
      if (parts.length !== 4) return false;
      const locale = z.enum(['zh', 'en']).parse(context.url.searchParams.get('locale'));
      if (method === 'GET') return json(res, await evolution.read(projectId, locale));
      if (method !== 'PUT') return false;
      const action = skillEvolutionActionSchema.parse(await body(req, 16 * 1024));
      check();
      return json(res, await evolution.apply(projectId, locale, action));
    }
    if (parts[3] === 'memory-experience') {
      if (parts.length !== 4) return false;
      if (method === 'GET') return json(res, await deps.memory.experience.read(projectId));
      if (method !== 'PUT') return false;
      const action = experienceActionSchema.parse(await body(req, 4096));
      check();
      return json(res, await deps.memory.experience.apply(projectId, action));
    }
    if (parts[3] === 'memory-learning') {
      if (parts.length !== 4) return false;
      if (method === 'GET') return json(res, deps.memory.learning.read(projectId));
      if (method !== 'PUT') return false;
      const action = learningActionSchema.parse(await body(req, 4096));
      check();
      return json(res, deps.memory.learning.apply(projectId, action));
    }
    if (parts[3] === 'memory-review') return reviews(context);
    if (parts.length === 4 && method === 'GET') return json(res, service.read(projectId));
    if (parts.length === 4 && method === 'PUT') {
      const input = savePersonalMemorySchema.parse(await body(req));
      check();
      return json(res, service.save(projectId, input));
    }
    if (parts.length === 5 && parts[4] === 'preview' && method === 'POST') {
      z.strictObject({}).parse(await body(req));
      check();
      return withClientDisconnect(res, async (signal) => {
        const result = await preview(projectId, signal);
        signal.throwIfAborted();
        check();
        const local = deps.store.repos.memoryLearning.read(projectId)?.choices ?? [];
        return json(
          res,
          local.length
            ? { available: true, choices: [...new Set([...local, ...result.choices])] }
            : result,
        );
      });
    }
    return false;
  };
}
